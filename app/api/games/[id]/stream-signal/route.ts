import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { pollSignals, postSignal, type SignalKind } from "@/lib/streamSignalStore";

export const dynamic = "force-dynamic";

const VALID_KINDS = new Set<SignalKind>(["presence", "offer", "answer", "ice", "leave"]);
const VALID_PEER = /^(dir|cam)-[a-zA-Z0-9_-]{3,48}$/;

async function ensureLiveGame(gameId: number): Promise<NextResponse | null> {
  if (!Number.isSafeInteger(gameId) || gameId <= 0) {
    return NextResponse.json({ error: "Invalid game id" }, { status: 400 });
  }
  const { data, error } = await db()
    .from("games")
    .select("status")
    .eq("id", gameId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  if (!data) return NextResponse.json({ error: "Game not found" }, { status: 404 });
  if (data.status !== "live") {
    return NextResponse.json({ error: "Game is finished" }, { status: 409 });
  }
  return null;
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const gameId = Number((await params).id);
  const denied = await ensureLiveGame(gameId);
  if (denied) return denied;

  const url = new URL(req.url);
  const peerId = url.searchParams.get("peerId") ?? "";
  const sinceId = Math.max(0, Number(url.searchParams.get("sinceId") ?? "0") || 0);

  if (!VALID_PEER.test(peerId)) {
    return NextResponse.json({ error: "Invalid peerId" }, { status: 400 });
  }

  const res = await pollSignals({ gameId, peerId, sinceId });
  return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const gameId = Number((await params).id);
  const denied = await ensureLiveGame(gameId);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const peerId = typeof body.peerId === "string" ? body.peerId : "";
  const targetPeerId =
    typeof body.targetPeerId === "string" && VALID_PEER.test(body.targetPeerId)
      ? body.targetPeerId
      : null;
  const kind = typeof body.kind === "string" ? (body.kind as SignalKind) : null;
  const label =
    typeof body.label === "string" ? body.label.trim().slice(0, 32) : null;
  const payload = body.payload ?? null;

  if (!VALID_PEER.test(peerId) || !kind || !VALID_KINDS.has(kind)) {
    return NextResponse.json({ error: "Invalid signal payload" }, { status: 400 });
  }

  if ((kind === "offer" || kind === "answer" || kind === "ice") && !targetPeerId) {
    return NextResponse.json({ error: "Missing targetPeerId" }, { status: 400 });
  }

  const out = await postSignal({
    gameId,
    peerId,
    targetPeerId,
    kind,
    label,
    payload,
  });

  return NextResponse.json({ ok: true, ...out }, { headers: { "Cache-Control": "no-store" } });
}
