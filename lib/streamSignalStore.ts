import "server-only";
import { db } from "./supabase";

export type SignalKind = "presence" | "offer" | "answer" | "ice" | "leave";

export type CameraSignal = {
  id: number;
  gameId: number;
  peerId: string;
  targetPeerId: string | null;
  kind: SignalKind;
  label: string | null;
  payload: unknown;
  createdAtMs: number;
};

export type ActiveCameraPeer = {
  peerId: string;
  label: string;
  lastSeenMs: number;
};

const PRESENCE_TTL_MS = 22_000;
const SIGNAL_TTL_MS = 60_000;

type MemStore = {
  nextId: number;
  rows: CameraSignal[];
};

const g = globalThis as unknown as { __plCamSignals?: MemStore };
function memStore(): MemStore {
  if (!g.__plCamSignals) {
    g.__plCamSignals = { nextId: 1, rows: [] };
  }
  return g.__plCamSignals;
}

function pruneMem(now: number) {
  const s = memStore();
  s.rows = s.rows.filter((r) => now - r.createdAtMs < SIGNAL_TTL_MS);
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    (err.message ?? "").includes("camera_signals")
  );
}

function deriveActiveCameras(rows: CameraSignal[], now: number): ActiveCameraPeer[] {
  const byPeer = new Map<string, ActiveCameraPeer>();
  const left = new Set<string>();
  for (const r of rows) {
    if (r.kind === "leave") {
      left.add(r.peerId);
      byPeer.delete(r.peerId);
      continue;
    }
    if (r.kind === "presence" && r.peerId.startsWith("cam-")) {
      if (now - r.createdAtMs <= PRESENCE_TTL_MS) {
        left.delete(r.peerId);
        byPeer.set(r.peerId, {
          peerId: r.peerId,
          label: r.label?.trim() || "Phone Camera",
          lastSeenMs: r.createdAtMs,
        });
      }
    }
  }
  for (const p of left) byPeer.delete(p);
  return [...byPeer.values()].sort((a, b) => a.peerId.localeCompare(b.peerId));
}

export async function postSignal(input: {
  gameId: number;
  peerId: string;
  targetPeerId?: string | null;
  kind: SignalKind;
  label?: string | null;
  payload?: unknown;
}): Promise<{ id: number; storage: "db" | "memory" }> {
  const now = Date.now();
  const { gameId, peerId, targetPeerId = null, kind, label = null, payload = null } = input;

  try {
    // Opportunistically clean stale signals older than 60s
    const cutoff = new Date(now - SIGNAL_TTL_MS).toISOString();
    await db()
      .from("camera_signals")
      .delete()
      .eq("game_id", gameId)
      .lt("created_at", cutoff);

    // Keep only latest presence per peer so the table stays tiny
    if (kind === "presence" || kind === "leave") {
      await db()
        .from("camera_signals")
        .delete()
        .eq("game_id", gameId)
        .eq("peer_id", peerId)
        .eq("kind", "presence");
    }

    const { data, error } = await db()
      .from("camera_signals")
      .insert({
        game_id: gameId,
        peer_id: peerId,
        target_peer_id: targetPeerId,
        kind,
        label,
        payload,
      })
      .select("id")
      .single();

    if (!error && data) {
      return { id: Number(data.id), storage: "db" };
    }
    if (!isMissingTableError(error)) {
      throw new Error(error?.message ?? "signal write failed");
    }
  } catch (err) {
    // Fall through to in-memory store when table is missing
    if (
      err instanceof Error &&
      !err.message.includes("camera_signals") &&
      !err.message.includes("PGRST205")
    ) {
      // Still fall back safely so local/dev camera streaming never breaks
    }
  }

  pruneMem(now);
  const store = memStore();
  if (kind === "presence" || kind === "leave") {
    store.rows = store.rows.filter(
      (r) => !(r.gameId === gameId && r.peerId === peerId && r.kind === "presence"),
    );
  }
  const id = store.nextId++;
  store.rows.push({
    id,
    gameId,
    peerId,
    targetPeerId,
    kind,
    label,
    payload,
    createdAtMs: now,
  });
  return { id, storage: "memory" };
}

export async function pollSignals(input: {
  gameId: number;
  peerId: string;
  sinceId: number;
}): Promise<{
  cameras: ActiveCameraPeer[];
  signals: CameraSignal[];
  maxId: number;
  storage: "db" | "memory";
}> {
  const now = Date.now();
  const { gameId, peerId, sinceId } = input;

  try {
    const cutoff = new Date(now - SIGNAL_TTL_MS).toISOString();
    const { data, error } = await db()
      .from("camera_signals")
      .select("id, game_id, peer_id, target_peer_id, kind, label, payload, created_at")
      .eq("game_id", gameId)
      .gte("created_at", cutoff)
      .order("id", { ascending: true })
      .limit(200);

    if (!error && data) {
      const mapped: CameraSignal[] = data.map((r) => ({
        id: Number(r.id),
        gameId: Number(r.game_id),
        peerId: String(r.peer_id),
        targetPeerId: r.target_peer_id ? String(r.target_peer_id) : null,
        kind: r.kind as SignalKind,
        label: r.label ? String(r.label) : null,
        payload: r.payload ?? null,
        createdAtMs: new Date(String(r.created_at)).getTime(),
      }));
      const cameras = deriveActiveCameras(mapped, now);
      const signals = mapped.filter(
        (r) =>
          r.id > sinceId &&
          r.targetPeerId === peerId &&
          (r.kind === "offer" || r.kind === "answer" || r.kind === "ice" || r.kind === "leave"),
      );
      const maxId = mapped.reduce((m, r) => Math.max(m, r.id), sinceId);
      return { cameras, signals, maxId, storage: "db" };
    }
    if (!isMissingTableError(error)) {
      throw new Error(error?.message ?? "signal poll failed");
    }
  } catch {
    // Fall back to in-memory store
  }

  pruneMem(now);
  const rows = memStore().rows.filter((r) => r.gameId === gameId);
  const cameras = deriveActiveCameras(rows, now);
  const signals = rows.filter(
    (r) =>
      r.id > sinceId &&
      r.targetPeerId === peerId &&
      (r.kind === "offer" || r.kind === "answer" || r.kind === "ice" || r.kind === "leave"),
  );
  const maxId = rows.reduce((m, r) => Math.max(m, r.id), sinceId);
  return { cameras, signals, maxId, storage: "memory" };
}
