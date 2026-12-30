"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  checkPassword,
  endAdminSession,
  getAccess,
  startAdminSession,
} from "./access";
import { cleanAttributesInput, parseRole3v3 } from "./attributes";
import { readMe } from "./identity";
import { db, fetchAll } from "./supabase";
import { cleanNicknames } from "./nicknames";
import { isShotZone } from "./shotZones";
import { CLOCK_TYPES, editGroupId, EVENT_TYPES, type EventType } from "./stats";
import { leagueTimeZone } from "./format";
import {
  buildPlays,
  cleanTotals,
  pointsOf,
  STAT_KEYS,
  zonedTimeToMs,
  type Totals,
} from "./import";
import { deleteGameSummary, invalidateGamesCache } from "./queries";
import { isPlayable, linkGame } from "./tournaments";
import { getTournament, syncTournamentGame, updateTournament } from "./tournamentStore";

export type ActionResult = { ok: true } | { ok: false; error: string };

const fail = (error: string): ActionResult => ({ ok: false, error });
const GENERIC = "Something went wrong. Try again.";
const NEEDS_NICKNAMES_UPDATE =
  "Nicknames need a one-time database update. Run the newest SQL file in supabase/migrations (see the README).";
const NEEDS_CLOCK_UPDATE =
  "The game clock and timeouts need a one-time database update. Run the newest SQL file in supabase/migrations (see the README).";
const NEEDS_ATTRIBUTES_UPDATE =
  "Player physicals & attributes need a one-time database update. Run supabase/migrations/20261227000000_player_attributes.sql in Supabase.";
const NEEDS_FOUL_UPDATE =
  "Technical fouls need a one-time database update. Run the newest SQL file in supabase/migrations (see the README).";
const NEEDS_PASS_UPDATE =
  "Pass tracking needs a one-time database update. Run the newest SQL file in supabase/migrations (see the README).";

// ---- Permission guards (server-side; the UI only mirrors these) -----------

/**
 * Scoring actions: open to everyone during the window, or on an active live game, otherwise admin only.
 * This allows an admin to start late/off-hours games that court scorekeepers can then score to completion.
 */
async function needPlay(gameId?: number): Promise<ActionResult | null> {
  const a = await getAccess();
  if (a.canPlay) return null;
  if (gameId && isId(gameId)) {
    try {
      const { data: g } = await db()
        .from("games")
        .select("status")
        .eq("id", gameId)
        .maybeSingle();
      if (g && g.status === "live") return null;
    } catch {
      // Fall through to deny
    }
  }
  return fail(
    `Editing is closed. Scoring opens ${a.windowLabel}, or sign in as admin.`,
  );
}

/** Roster management, reopening and deleting: admin only, any time. */
async function needAdmin(): Promise<ActionResult | null> {
  return (await getAccess()).isAdmin ? null : fail("Admin password required.");
}

const isId = (n: unknown): n is number =>
  Number.isSafeInteger(n) && (n as number) > 0;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---- Admin sign in / out ---------------------------------------------------

export type LoginState = { error?: string } | undefined;

export async function adminLogin(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const access = await getAccess();
  if (!access.adminConfigured)
    return { error: "Admin sign-in isn't set up (ADMIN_PASSWORD is missing)." };

  const ok = checkPassword(String(formData.get("password") ?? ""));
  if (!ok) {
    // Slow down guessing.
    await new Promise((r) => setTimeout(r, 900));
    return { error: "Wrong password." };
  }
  await startAdminSession();
  revalidatePath("/", "layout");
  const returnTo = formData.get("returnTo");
  if (
    typeof returnTo === "string" &&
    returnTo.startsWith("/") &&
    !returnTo.startsWith("//")
  ) {
    redirect(returnTo);
  }
  redirect("/");
}

export async function adminLogout(): Promise<void> {
  await endAdminSession();
  revalidatePath("/", "layout");
  redirect("/");
}

// ---- Players ---------------------------------------------------------------

/** Adds a player (or restores an archived one with the same name). Open during the window. */
export async function addPlayer(rawName: string): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;

  const name = String(rawName ?? "")
    .trim()
    .slice(0, 40);
  if (!name) return fail("Name can't be empty.");

  const { error } = await db().from("players").insert({ name });
  if (error) {
    // Unique violation: the player exists (possibly archived), so bring them back.
    if (error.code !== "23505")
      return fail("Couldn't add the player. Try again.");
    const { error: e2 } = await db()
      .from("players")
      .update({ archived: false })
      .ilike("name", name);
    if (e2) return fail("Couldn't add the player. Try again.");
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Renames a player everywhere (games read names from the player record). Admin only. */
export async function renamePlayer(
  playerId: number,
  rawName: string,
): Promise<ActionResult> {
  const denied = await needAdmin();
  if (denied) return denied;
  if (!isId(playerId)) return fail(GENERIC);

  const name = String(rawName ?? "")
    .trim()
    .slice(0, 40);
  if (!name) return fail("Name can't be empty.");

  const { error } = await db()
    .from("players")
    .update({ name })
    .eq("id", playerId);
  if (error) {
    return fail(
      error.code === "23505"
        ? "Another player already has that name."
        : "Couldn't save the name. Try again.",
    );
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Replaces a player's nicknames. Open during the scoring window (like adding a player), or for the admin. */
export async function setNicknames(
  playerId: number,
  nicknames: string[],
): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  if (!isId(playerId)) return fail(GENERIC);

  const cleaned = cleanNicknames(nicknames);
  if (!cleaned.ok) return fail(cleaned.error);

  const { error } = await db()
    .from("players")
    .update({ nicknames: cleaned.list })
    .eq("id", playerId);
  if (error) {
    // 42703 / PGRST204: the nicknames column isn't there yet (migration not run).
    return fail(
      ["42703", "PGRST204"].includes(error.code ?? "")
        ? NEEDS_NICKNAMES_UPDATE
        : GENERIC,
    );
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Updates a player's jersey number (e.g. 0-99, 00). */
export async function updatePlayerJersey(
  playerId: number,
  jersey: string | null,
): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  if (!isId(playerId)) return fail(GENERIC);

  const trimmed = jersey ? jersey.trim().toUpperCase() : null;
  if (trimmed !== null && trimmed.length > 0) {
    if (!/^[A-Z0-9]{1,3}$/.test(trimmed)) {
      return fail("Jersey number must be 1 to 3 numbers or characters (e.g. 23, 00, 7).");
    }
  }

  const { error } = await db()
    .from("players")
    .update({ jersey: trimmed || null })
    .eq("id", playerId);
  if (error) {
    return fail("Couldn't save jersey number. Try again.");
  }

  invalidateGamesCache();
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Updates a player's height (cm), weight (kg), and optional wingspan (cm).
 * Allowed for the player who claimed this profile on their device, during the open scoring
 * window, or anytime for an admin. Passing `wingspanCm === undefined` preserves the stored value.
 */
export async function updatePlayerPhysicals(
  playerId: number,
  heightCm: number | null,
  weightKg: number | null,
  wingspanCm?: number | null,
): Promise<ActionResult> {
  if (!isId(playerId)) return fail(GENERIC);
  const [access, me] = await Promise.all([getAccess(), readMe()]);
  if (!access.isAdmin && !access.canPlay && me?.playerId !== playerId) {
    return fail("Claim your profile on /me or sign in as admin to update height and weight.");
  }

  let cleanHeight: number | null = null;
  if (heightCm !== null) {
    const h = Math.round(Number(heightCm));
    if (!Number.isFinite(h) || h < 120 || h > 240) {
      return fail("Height must be between 120 cm (3'11\") and 240 cm (7'10\").");
    }
    cleanHeight = h;
  }

  let cleanWeight: number | null = null;
  if (weightKg !== null) {
    const w = Math.round(Number(weightKg) * 10) / 10;
    if (!Number.isFinite(w) || w < 35 || w > 220) {
      return fail("Weight must be between 35 kg (77 lbs) and 220 kg (485 lbs).");
    }
    cleanWeight = w;
  }

  const updatePatch: {
    height_cm: number | null;
    weight_kg: number | null;
    wingspan_cm?: number | null;
  } = { height_cm: cleanHeight, weight_kg: cleanWeight };

  if (wingspanCm !== undefined) {
    let cleanWingspan: number | null = null;
    if (wingspanCm !== null) {
      const ws = Math.round(Number(wingspanCm));
      if (!Number.isFinite(ws) || ws < 120 || ws > 255) {
        return fail("Wingspan must be between 120 cm (3'11\") and 255 cm (8'4\").");
      }
      cleanWingspan = ws;
    }
    updatePatch.wingspan_cm = cleanWingspan;
  }

  const { error } = await db()
    .from("players")
    .update(updatePatch)
    .eq("id", playerId);
  if (error) {
    return fail(
      ["42703", "PGRST204"].includes(error.code ?? "")
        ? NEEDS_ATTRIBUTES_UPDATE
        : "Couldn't save physical measurements. Try again.",
    );
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Updates a player's 3v3 role override ('handler' | 'wing' | 'big' | 'versatile' | null for auto). Admin only. */
export async function updatePlayerRole3v3(
  playerId: number,
  rawRole: string | null,
): Promise<ActionResult> {
  const denied = await needAdmin();
  if (denied) return denied;
  if (!isId(playerId)) return fail(GENERIC);

  const cleanRole = rawRole ? parseRole3v3(rawRole) : null;
  if (rawRole && !cleanRole) {
    return fail("Role must be handler, wing, big, versatile, or auto.");
  }

  const { error } = await db()
    .from("players")
    .update({ role_3v3: cleanRole })
    .eq("id", playerId);
  if (error) {
    return fail(
      ["42703", "PGRST204"].includes(error.code ?? "")
        ? NEEDS_ATTRIBUTES_UPDATE
        : "Couldn't save 3v3 role. Try again.",
    );
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Updates a player's 1-10 scouting attribute overrides. Admin only. */
export async function updatePlayerAttributes(
  playerId: number,
  rawAttributes: Record<string, number | null> | null,
): Promise<ActionResult> {
  const denied = await needAdmin();
  if (denied) return denied;
  if (!isId(playerId)) return fail(GENERIC);

  const cleaned = cleanAttributesInput(rawAttributes);

  const { error } = await db()
    .from("players")
    .update({ attributes: cleaned })
    .eq("id", playerId);
  if (error) {
    return fail(
      ["42703", "PGRST204"].includes(error.code ?? "")
        ? NEEDS_ATTRIBUTES_UPDATE
        : "Couldn't save attributes. Try again.",
    );
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setPlayerArchived(
  playerId: number,
  archived: boolean,
): Promise<ActionResult> {
  const denied = await needAdmin();
  if (denied) return denied;
  if (!isId(playerId)) return fail(GENERIC);

  const { error } = await db()
    .from("players")
    .update({ archived: Boolean(archived) })
    .eq("id", playerId);
  if (error) return fail(GENERIC);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setPlayerInjured(
  playerId: number,
  injured: boolean,
): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  if (!isId(playerId)) return fail(GENERIC);

  const { error } = await db()
    .from("players")
    .update({ injured: Boolean(injured) })
    .eq("id", playerId);
  if (error) {
    return fail(
      ["42703", "PGRST204"].includes(error.code ?? "")
        ? "Injury status needs a database update. Run the newest SQL migration."
        : GENERIC,
    );
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---- Games -----------------------------------------------------------------

/** Starts a game. On success this redirects; it only returns when something is wrong. */
export async function createGame(input: {
  players: { id: number; team: "A" | "B"; starter: boolean }[];
  target: number;
  winBy: number;
  gameType?: "target" | "timed";
  quarterMinutes?: number;
  quarterCount?: number;
  adminPassword?: string;
  /** The tournament match this game decides. Its result is filled in when the game finishes. */
  match?: { tournamentId: string; matchId: string };
}): Promise<ActionResult> {
  if (input.adminPassword && checkPassword(input.adminPassword)) {
    await startAdminSession();
  }
  const denied = await needPlay();
  if (denied) return denied;

  const target = Math.min(
    100,
    Math.max(1, Math.floor(Number(input.target)) || 20),
  );
  const winBy = Math.min(5, Math.max(1, Math.floor(Number(input.winBy)) || 1));
  const gameType = input.gameType === "timed" ? "timed" : "target";
  const quarterMinutes = Math.min(
    60,
    Math.max(1, Math.floor(Number(input.quarterMinutes)) || 10),
  );
  const quarterCount = Math.min(
    8,
    Math.max(1, Math.floor(Number(input.quarterCount)) || 4),
  );

  const players = (input.players ?? []).map((p) => ({
    id: p.id,
    team: p.team === "B" ? "B" : "A",
    starter: Boolean(p.starter),
  }));
  if (players.length > 12 || !players.every((p) => isId(p.id)))
    return fail(GENERIC);
  if (new Set(players.map((p) => p.id)).size !== players.length)
    return fail("A player can only be on one team.");
  for (const team of ["A", "B"] as const) {
    if (!players.some((p) => p.team === team && p.starter))
      return fail("Each team needs at least one starter.");
  }

  // A tournament match can only be scored once at a time. If another phone just started it, join that game.
  let previousGameId: number | undefined;
  if (input.match) {
    const t = await getTournament(String(input.match.tournamentId));
    const m = t?.matches.find((x) => x.id === input.match!.matchId);
    if (!t || !m || !isPlayable(t, m)) return fail("This match can't be started any more.");
    previousGameId = m.gameId;
    if (previousGameId) {
      const { data: g } = await db()
        .from("games")
        .select("status")
        .eq("id", previousGameId)
        .maybeSingle();
      if (g?.status === "live") redirect(`/games/${previousGameId}`);
    }
  }

  let { data, error } = await db().rpc("create_game", {
    p_target: target,
    p_win_by: winBy,
    p_players: players,
    p_game_type: gameType,
    p_quarter_minutes: quarterMinutes,
    p_quarter_count: quarterCount,
  });

  if (
    error &&
    (error.message?.includes("function") ||
      error.code === "PGRST202" ||
      error.message?.includes("parameter"))
  ) {
    // Fall back to legacy 3-parameter create_game if database hasn't run the timed migration yet
    const fallback = await db().rpc("create_game", {
      p_target: target,
      p_win_by: winBy,
      p_players: players,
    });
    data = fallback.data;
    error = fallback.error;

    if (data && !error && gameType === "timed") {
      try {
        await db()
          .from("games")
          .update({
            game_type: gameType,
            quarter_minutes: quarterMinutes,
            quarter_count: quarterCount,
          })
          .eq("id", Number(data));
      } catch {
        /* ignore if column doesn't exist yet */
      }
    }
  }

  if (error) return fail("Couldn't start the game. Try again.");
  const gameId = Number(data);
  if (input.match) {
    const { tournamentId, matchId } = input.match;
    const linked = await updateTournament(tournamentId, (t) => {
      const m = t.matches.find((x) => x.id === matchId);
      return m && isPlayable(t, m) && m.gameId === previousGameId ? linkGame(t, matchId, gameId) : null;
    });
    if (!linked) {
      // Better no game than one whose result would never reach the tournament.
      await db().from("games").delete().eq("id", gameId);
      return fail("This match just changed on another phone. Go back to the tournament and try again.");
    }
  }
  revalidatePath("/", "layout");
  redirect(`/games/${gameId}`);
}

/** Records one scorekeeper action (one or more linked events) as a group. */
export async function recordGroup(
  gameId: number,
  grp: string,
  at: number,
  events: {
    playerId: number;
    type: EventType;
    team?: "A" | "B";
    /** Only on a ZONE event: where the shot was taken from. */
    zone?: string;
  }[],
): Promise<ActionResult> {
  const denied = await needPlay(gameId);
  if (denied) return denied;
  if (
    !isId(gameId) ||
    !UUID.test(grp) ||
    !Array.isArray(events) ||
    events.length === 0 ||
    events.length > 8
  ) {
    return fail(GENERIC);
  }

  const when = new Date(Number.isFinite(at) ? at : Date.now()).toISOString();
  const isClock = (t: string) => (CLOCK_TYPES as readonly string[]).includes(t);
  for (const e of events) {
    if (!EVENT_TYPES.includes(e.type)) return fail(GENERIC);
    if (e.team !== undefined && e.team !== "A" && e.team !== "B")
      return fail(GENERIC);
    if (e.zone !== undefined && !isShotZone(e.zone)) return fail(GENERIC);
    // A shot location only makes sense on a ZONE event, and it belongs to a player, not a team.
    if (e.type === "ZONE" && (!isShotZone(e.zone) || e.team))
      return fail(GENERIC);
    if (isClock(e.type)) {
      // Pause, resume and team timeouts name no player (0); a timeout must say who called it.
      if (e.playerId !== 0 && !isId(e.playerId)) return fail(GENERIC);
      if (e.type === "TIMEOUT" && !e.playerId && !e.team) return fail(GENERIC);
      // Possession is set for a team, never a player.
      if (e.type === "POSS" && (e.playerId !== 0 || !e.team)) return fail(GENERIC);
    } else if (!isId(e.playerId)) {
      return fail(GENERIC);
    }
  }
  const hasClock = events.some((e) => isClock(e.type));
  const hasTech = events.some((e) => e.type === "TECH");
  const hasPass = events.some((e) => e.type === "PASS");
  // Out of bounds, shot locations and passes each need their own migration. Until one is run,
  // save the play without that detail rather than losing the whole shot. Shot locations are tried
  // first, then out-of-bounds, then pass markers.
  const without = (type: EventType) => {
    const rest = events.filter((e) => e.type !== type);
    return rest.length > 0 && rest.length < events.length
      ? () => recordGroup(gameId, grp, at, rest)
      : null;
  };
  const dropZone = without("ZONE");
  const dropOob = without("OOB");
  const dropPass = without("PASS");
  const missingOptional = ["23514", "23502", "42703"];

  // Fast path: one database function does every check and the insert in a single round trip.
  const rpc = await db().rpc("record_group", {
    p_game_id: gameId,
    p_grp: grp,
    p_at: when,
    p_events: events.map((e) => ({
      player_id: e.playerId || null,
      type: e.type,
      team: e.team ?? null,
      ...(e.type === "ZONE" && e.zone ? { zone: e.zone } : {}),
    })),
  });
  if (!rpc.error) {
    switch (rpc.data) {
      case "ok":
        return { ok: true };
      case "not_live":
        return fail("This game is finished.");
      case "bad_player":
        // The older function can't take a clock play with no player: the update hasn't been run.
        return fail(hasClock ? NEEDS_CLOCK_UPDATE : GENERIC);
      default:
        return fail(GENERIC);
    }
  }
  if (missingOptional.includes(rpc.error.code ?? "")) {
    if (dropZone) return dropZone();
    if (dropOob) return dropOob();
    if (dropPass) return dropPass();
  }
  // The table refused a clock play, technical foul, or pass (old CHECK constraints or missing columns): update not run yet.
  if (hasPass && ["23514", "23502", "42703"].includes(rpc.error.code ?? ""))
    return fail(NEEDS_PASS_UPDATE);
  if (hasTech && ["23514", "23502", "42703"].includes(rpc.error.code ?? ""))
    return fail(NEEDS_FOUL_UPDATE);
  if (hasClock && ["23514", "23502", "42703"].includes(rpc.error.code ?? ""))
    return fail(NEEDS_CLOCK_UPDATE);
  // PGRST202 / 42883: the function isn't installed yet (migration not run), so use the
  // slower path below and keep working.
  if (rpc.error.code !== "PGRST202" && rpc.error.code !== "42883")
    return fail(GENERIC);

  const game = await db()
    .from("games")
    .select("status")
    .eq("id", gameId)
    .maybeSingle();
  if (game.error) return fail(GENERIC);
  if (game.data?.status !== "live") return fail("This game is finished.");

  const roster = await db()
    .from("game_players")
    .select("player_id")
    .eq("game_id", gameId);
  if (roster.error) return fail(GENERIC);
  const inGame = new Set((roster.data ?? []).map((r) => Number(r.player_id)));
  if (!events.every((e) => !e.playerId || inGame.has(e.playerId)))
    return fail(GENERIC);

  // Idempotent like the function: a re-sent group is not recorded twice.
  const dup = await db()
    .from("events")
    .select("id")
    .eq("game_id", gameId)
    .eq("grp", grp)
    .limit(1);
  if (dup.error) return fail(GENERIC);
  if ((dup.data ?? []).length > 0) return { ok: true };

  const { error } = await db()
    .from("events")
    .insert(
      events.map((e) => ({
        game_id: gameId,
        player_id: e.playerId || null,
        type: e.type,
        grp,
        at: when,
        // only sent when set, so ordinary plays still save before the migration adds the column
        ...(e.team ? { team: e.team } : {}),
        ...(e.type === "ZONE" && e.zone ? { zone: e.zone } : {}),
      })),
    );
  if (missingOptional.includes(error?.code ?? "")) {
    if (dropZone) return dropZone();
    if (dropOob) return dropOob();
    if (dropPass) return dropPass();
  }
  if (error)
    return fail(
      hasPass && ["23514", "23502", "42703"].includes(error.code ?? "")
        ? NEEDS_PASS_UPDATE
        : hasTech && ["23514", "23502", "42703"].includes(error.code ?? "")
          ? NEEDS_FOUL_UPDATE
          : hasClock && ["23514", "23502", "42703"].includes(error.code ?? "")
            ? NEEDS_CLOCK_UPDATE
            : GENERIC,
    );
  return { ok: true };
}

export async function undoGroup(
  gameId: number,
  grp: string,
): Promise<ActionResult> {
  const denied = await needPlay(gameId);
  if (denied) return denied;
  if (!isId(gameId) || !UUID.test(grp)) return fail(GENERIC);

  const { error } = await db()
    .from("events")
    .delete()
    .eq("game_id", gameId)
    .eq("grp", grp);
  return error ? fail(GENERIC) : { ok: true };
}

async function setStatus(
  gameId: number,
  status: "live" | "final",
): Promise<ActionResult> {
  if (!isId(gameId)) return fail(GENERIC);
  const { error } = await db()
    .from("games")
    .update({ status })
    .eq("id", gameId);
  if (error) return fail(GENERIC);
  await deleteGameSummary(gameId);
  await syncTournamentGame(gameId);
  invalidateGamesCache();
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function finishGame(gameId: number): Promise<ActionResult> {
  return (await needPlay(gameId)) ?? setStatus(gameId, "final");
}

/** Updates a live target-score game's target (and optionally win-by margin), e.g. bumping from 20 to 30 or 40 mid-game. */
export async function updateGameTarget(
  gameId: number,
  target: number,
  winBy?: number,
): Promise<ActionResult> {
  const denied = await needPlay(gameId);
  if (denied) return denied;
  if (!isId(gameId)) return fail(GENERIC);

  const cleanTarget = Math.floor(Number(target));
  if (!(cleanTarget >= 1 && cleanTarget <= 100))
    return fail("Target score must be between 1 and 100.");

  const { data: game, error: gErr } = await db()
    .from("games")
    .select("status, game_type")
    .eq("id", gameId)
    .maybeSingle();
  if (gErr || !game) return fail(GENERIC);
  if (game.status !== "live")
    return fail("Target score can only be adjusted while the game is live.");
  if (game.game_type === "timed")
    return fail("Timed games do not use a target score.");

  const patch: { target: number; win_by?: number } = { target: cleanTarget };
  if (winBy !== undefined) {
    const cleanWinBy = Math.floor(Number(winBy));
    if (!(cleanWinBy >= 1 && cleanWinBy <= 5))
      return fail("Win-by margin must be between 1 and 5.");
    patch.win_by = cleanWinBy;
  }

  const { error } = await db().from("games").update(patch).eq("id", gameId);
  if (error) return fail("Couldn't update the target score. Try again.");
  revalidatePath(`/games/${gameId}`);
  return { ok: true };
}

export async function reopenGame(gameId: number): Promise<ActionResult> {
  return (await needAdmin()) ?? setStatus(gameId, "live");
}

/** Deletes a game and its stats (events and roster cascade). Redirects on success. */
export async function deleteGame(gameId: number): Promise<ActionResult> {
  const denied = await needAdmin();
  if (denied) return denied;
  if (!isId(gameId)) return fail(GENERIC);

  const { error } = await db().from("games").delete().eq("id", gameId);
  if (error) return fail(GENERIC);
  await deleteGameSummary(gameId);
  await syncTournamentGame(gameId);
  invalidateGamesCache();
  revalidatePath("/", "layout");
  redirect("/games");
}

// ---- Admin: import a past game, edit a finished box score ------------------

/**
 * Adds a finished game from per-player totals (for a game that was tracked somewhere else). The plays
 * are rebuilt from the totals: every number matches, the order and timing are made up. Admin only.
 * On success this redirects to the new game; it only returns when something is wrong.
 */
export async function importGame(input: {
  /** "YYYY-MM-DD" and "HH:MM" in the league's timezone. */
  date: string;
  time: string;
  minutes: number;
  target: number;
  winBy: number;
  players: { id: number; team: "A" | "B"; totals: Record<string, number> }[];
}): Promise<ActionResult> {
  const denied = await needAdmin();
  if (denied) return denied;

  const startMs = zonedTimeToMs(
    String(input?.date ?? ""),
    String(input?.time ?? ""),
    leagueTimeZone(),
  );
  if (startMs === null) return fail("Pick the date and start time of the game.");
  if (startMs > Date.now() + 24 * 3600_000)
    return fail("That date is in the future.");
  if (startMs < Date.UTC(2020, 0, 1)) return fail("That date looks wrong.");

  const minutes = Math.floor(Number(input.minutes));
  if (!(minutes >= 1 && minutes <= 120))
    return fail("Game length must be between 1 and 120 minutes.");
  const target = Math.min(
    100,
    Math.max(1, Math.floor(Number(input.target)) || 20),
  );
  const winBy = Math.min(5, Math.max(1, Math.floor(Number(input.winBy)) || 1));

  const raw = Array.isArray(input.players) ? input.players : [];
  if (raw.length < 2 || raw.length > 12)
    return fail("Add between 2 and 12 players.");
  const players: { id: number; team: "A" | "B"; totals: Totals }[] = [];
  for (const p of raw) {
    const totals = cleanTotals(p?.totals);
    if (!isId(p?.id) || (p.team !== "A" && p.team !== "B") || !totals)
      return fail(
        "Check the numbers: each stat must be a whole number from 0 to 99.",
      );
    players.push({ id: p.id, team: p.team, totals });
  }
  if (new Set(players.map((p) => p.id)).size !== players.length)
    return fail("A player can only be on one team.");
  for (const t of ["A", "B"] as const) {
    if (!players.some((p) => p.team === t))
      return fail("Each team needs at least one player.");
  }
  const score = { A: 0, B: 0 };
  for (const p of players) score[p.team] += pointsOf(p.totals);
  if (score.A === score.B)
    return fail("The score is tied. A finished game needs a winner.");

  const planned = buildPlays(players, minutes * 60);
  const grpOf = new Map<number, string>();
  for (const e of planned)
    if (!grpOf.has(e.play)) grpOf.set(e.play, randomUUID());

  const gameRow = {
    played_at: new Date(startMs).toISOString(),
    status: "final",
    target,
    win_by: winBy,
  };
  // Flag the game as having a made-up play order (clutch stats skip it). The column only exists once
  // the estimated_order migration is run, so fall back to a plain insert until then.
  let created = await db()
    .from("games")
    .insert({ ...gameRow, estimated_order: true })
    .select("id")
    .single();
  if (created.error && ["42703", "PGRST204"].includes(created.error.code ?? ""))
    created = await db().from("games").insert(gameRow).select("id").single();
  if (created.error || !created.data)
    return fail("Couldn't save the game. Try again.");
  const gameId = Number(created.data.id);

  // The game is made in steps, so remove it again if a later step fails rather than leave half a game.
  const undo = async () => {
    await db().from("games").delete().eq("id", gameId);
  };
  const roster = await db()
    .from("game_players")
    .insert(
      players.map((p) => ({
        game_id: gameId,
        player_id: p.id,
        team: p.team,
        starter: true,
      })),
    );
  if (roster.error) {
    await undo();
    return fail("Couldn't save the game. Check the players and try again.");
  }
  const rows = planned.map((e) => ({
    game_id: gameId,
    player_id: e.playerId,
    type: e.type,
    grp: grpOf.get(e.play)!,
    at: new Date(startMs + e.offsetSec * 1000).toISOString(),
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db()
      .from("events")
      .insert(rows.slice(i, i + 500));
    if (error) {
      await undo();
      return fail("Couldn't save the plays. Try again.");
    }
  }
  invalidateGamesCache();
  revalidatePath("/", "layout");
  redirect(`/games/${gameId}`);
}

/**
 * Sets a finished game's per-player totals directly. Compares each number with what the plays add up
 * to now: a higher number adds plays, a lower one removes that player's most recent plays of that kind.
 * Added plays are stamped at the end of the game and marked as edited, so added points only move
 * plus/minus for players who were on court all game. A basket moved between teammates keeps its
 * place in the game. Admin only.
 */
export async function adjustBoxScore(
  gameId: number,
  edits: { playerId: number; totals: Record<string, number> }[],
  rules?: { target?: number; winBy?: number },
): Promise<ActionResult> {
  const denied = await needAdmin();
  if (denied) return denied;
  if (!isId(gameId) || !Array.isArray(edits)) return fail(GENERIC);

  const game = await db()
    .from("games")
    .select("status, played_at, target, win_by, game_type")
    .eq("id", gameId)
    .maybeSingle();
  if (game.error || !game.data) return fail(GENERIC);
  if (game.data.status !== "final")
    return fail("Only a finished game can be edited this way.");

  const rulesPatch: { target?: number; win_by?: number } = {};
  if (game.data.game_type !== "timed" && rules) {
    if (rules.target !== undefined) {
      const cleanTarget = Math.floor(Number(rules.target));
      if (!(cleanTarget >= 1 && cleanTarget <= 100))
        return fail("Target score must be between 1 and 100.");
      if (cleanTarget !== Number(game.data.target)) {
        rulesPatch.target = cleanTarget;
      }
    }
    if (rules.winBy !== undefined) {
      const cleanWinBy = Math.floor(Number(rules.winBy));
      if (!(cleanWinBy >= 1 && cleanWinBy <= 5))
        return fail("Win-by margin must be between 1 and 5.");
      if (cleanWinBy !== Number(game.data.win_by)) {
        rulesPatch.win_by = cleanWinBy;
      }
    }
  }

  const roster = await db()
    .from("game_players")
    .select("player_id, team")
    .eq("game_id", gameId);
  if (roster.error) return fail(GENERIC);
  const teamOf = new Map(
    (roster.data ?? []).map((r) => [Number(r.player_id), String(r.team)]),
  );
  const inGame = new Set(teamOf.keys());

  const wanted = new Map<number, Totals>();
  for (const e of edits) {
    const totals = cleanTotals(e?.totals);
    if (!isId(e?.playerId) || !inGame.has(e.playerId) || !totals)
      return fail(
        "Check the numbers: each stat must be a whole number from 0 to 99.",
      );
    wanted.set(e.playerId, totals);
  }

  let existing: { id: number; player_id: number | null; type: string; grp: string; at: string }[];
  try {
    existing = await fetchAll<{
      id: number;
      player_id: number | null;
      type: string;
      grp: string;
      at: string;
    }>((from, to) =>
      db()
        .from("events")
        .select("id, player_id, type, grp, at", { count: "exact" })
        .eq("game_id", gameId)
        .order("id", { ascending: false })
        .range(from, to),
    );
  } catch {
    return fail(GENERIC);
  }

  // New plays go at the end of the game: after the last play, or the start time if there are none.
  const endAt = existing.length
    ? existing.reduce(
        (m, e) => Math.max(m, new Date(e.at as string).getTime()),
        0,
      )
    : new Date(game.data.played_at as string).getTime();

  const add: {
    game_id: number;
    player_id: number;
    type: string;
    grp: string;
    at: string;
  }[] = [];
  const remove: number[] = [];
  for (const [playerId, totals] of wanted) {
    for (const key of STAT_KEYS) {
      // Newest first, because the events came back in descending id order.
      const have = existing.filter(
        (e) => Number(e.player_id) === playerId && e.type === key,
      );
      const delta = totals[key] - have.length;
      for (let i = 0; i < delta; i++)
        add.push({
          game_id: gameId,
          player_id: playerId,
          type: key,
          grp: editGroupId(randomUUID()),
          at: new Date(endAt).toISOString(),
        });
      for (let i = 0; i < -delta; i++) remove.push(Number(have[i].id));
    }
  }

  // A basket taken from one player and given to a teammate is the same basket: hand it over instead
  // of deleting it and adding another at the end, so nobody's plus/minus moves.
  const SCORING = ["MAKE2", "MAKE3", "MAKE_FT"];
  const reassign: { ids: number[]; playerId: number }[] = [];
  for (let i = add.length - 1; i >= 0; i--) {
    const a = add[i];
    if (!SCORING.includes(a.type)) continue;
    const taken = existing.find(
      (e) =>
        remove.includes(Number(e.id)) &&
        e.type === a.type &&
        teamOf.get(Number(e.player_id)) === teamOf.get(a.player_id),
    );
    if (!taken) continue;
    remove.splice(remove.indexOf(Number(taken.id)), 1);
    // Prefer that basket, then the same player's other ones, but not one the new scorer already has
    // a part in (they can't assist themselves).
    const from = [taken, ...existing].find(
      (e) =>
        e.player_id === taken.player_id &&
        e.type === taken.type &&
        !remove.includes(Number(e.id)) &&
        !reassign.some((r) => r.ids.includes(Number(e.id))) &&
        !existing.some((o) => o.grp === e.grp && Number(o.player_id) === a.player_id),
    );
    if (!from) {
      // They assisted all of them: replace the basket with one at the same moment.
      remove.push(Number(taken.id));
      a.grp = randomUUID();
      a.at = taken.at;
      continue;
    }
    // The spot the shot was taken from goes with it.
    const spot = existing.filter(
      (o) => o.grp === from.grp && o.type === "ZONE" && o.player_id === from.player_id,
    );
    reassign.push({ ids: [from, ...spot].map((e) => Number(e.id)), playerId: a.player_id });
    add.splice(i, 1);
  }

  const hasRulesPatch = Object.keys(rulesPatch).length > 0;
  if (add.length === 0 && remove.length === 0 && reassign.length === 0 && !hasRulesPatch)
    return { ok: true };

  // Changing who scored (or how often) means the game no longer has a true last basket, so clutch
  // stats stop counting it. Quietly skipped before the estimated_order migration is run.
  const scoringChanged =
    reassign.length > 0 ||
    add.some((e) => SCORING.includes(e.type)) ||
    remove.some((id) =>
      SCORING.includes(String(existing.find((e) => Number(e.id) === id)?.type)),
    );

  for (const r of reassign) {
    const { error } = await db()
      .from("events")
      .update({ player_id: r.playerId })
      .eq("game_id", gameId)
      .in("id", r.ids);
    if (error) return fail("Couldn't save the changes. Try again.");
  }
  // Add before removing, so a failure part-way never loses plays.
  if (add.length) {
    const { error } = await db().from("events").insert(add);
    if (error) return fail("Couldn't save the changes. Try again.");
  }
  if (remove.length) {
    const { error } = await db()
      .from("events")
      .delete()
      .eq("game_id", gameId)
      .in("id", remove);
    if (error) return fail("Couldn't save the changes. Try again.");
  }
  if (scoringChanged || hasRulesPatch) {
    const gamePatch = {
      ...rulesPatch,
      ...(scoringChanged ? { estimated_order: true } : {}),
    };
    let { error } = await db().from("games").update(gamePatch).eq("id", gameId);
    // Quietly skip estimated_order before that migration is run, while still saving rule changes.
    if (error && scoringChanged && ["42703", "PGRST204"].includes(error.code ?? "")) {
      if (hasRulesPatch) {
        ({ error } = await db().from("games").update(rulesPatch).eq("id", gameId));
      } else {
        error = null;
      }
    }
    if (error) return fail("Couldn't save the game settings. Try again.");
  }
  await deleteGameSummary(gameId);
  await syncTournamentGame(gameId);
  invalidateGamesCache();
  revalidatePath(`/games/${gameId}`);
  revalidatePath(`/games/${gameId}/edit`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---- Late arrivals -----------------------------------------------------------------------------

/** The most players one game can have, counting people who join late. */
const MAX_GAME_PLAYERS = 12;

/**
 * Adds someone to a live game after it started (they showed up late): an existing league player, or a
 * brand-new name (a guest), who is created on the spot. They start on the bench of the chosen team;
 * the scorekeeper then checks them in. Open to anyone during the scoring window, admin any time.
 */
export async function addLatePlayer(input: {
  gameId: number;
  team: "A" | "B";
  /** An existing player... */
  playerId?: number;
  /** ...or a new name. */
  name?: string;
}): Promise<
  | { ok: true; player: { id: number; name: string; nicknames: string[] } }
  | { ok: false; error: string }
> {
  const bad = (error: string) => ({ ok: false as const, error });
  const denied = await needPlay(input?.gameId);
  if (denied) return bad(denied.ok ? GENERIC : denied.error);
  if (!isId(input?.gameId) || (input.team !== "A" && input.team !== "B"))
    return bad(GENERIC);

  const game = await db()
    .from("games")
    .select("status")
    .eq("id", input.gameId)
    .maybeSingle();
  if (game.error || !game.data) return bad(GENERIC);
  if (game.data.status !== "live") return bad("This game is finished.");

  // Who is it?
  type PlayerRow = { id: number; name: string; archived: boolean; nicknames?: unknown };
  let player: PlayerRow | null = null;
  if (input.playerId !== undefined) {
    if (!isId(input.playerId)) return bad(GENERIC);
    const r = await db().from("players").select("*").eq("id", input.playerId).maybeSingle();
    if (r.error || !r.data) return bad("That player wasn't found.");
    player = r.data as PlayerRow;
  } else {
    const name = String(input.name ?? "").trim().slice(0, 40);
    if (!name) return bad("Name can't be empty.");
    const made = await db().from("players").insert({ name }).select("*").single();
    if (!made.error && made.data) player = made.data as PlayerRow;
    else if (made.error?.code === "23505") {
      // Already in the league (possibly archived): use them instead of making a duplicate.
      const r = await db().from("players").select("*").ilike("name", name).maybeSingle();
      if (r.error || !r.data) return bad("Couldn't add the player. Try again.");
      player = r.data as PlayerRow;
    } else return bad("Couldn't add the player. Try again.");
  }
  if (!player) return bad(GENERIC);
  const pid = Number(player.id);

  const roster = await db()
    .from("game_players")
    .select("player_id")
    .eq("game_id", input.gameId);
  if (roster.error) return bad(GENERIC);
  if ((roster.data ?? []).some((r) => Number(r.player_id) === pid))
    return bad(`${player.name} is already in this game.`);
  if ((roster.data ?? []).length >= MAX_GAME_PLAYERS)
    return bad(`A game can have at most ${MAX_GAME_PLAYERS} players.`);

  if (player.archived)
    await db().from("players").update({ archived: false }).eq("id", pid);
  const { error } = await db().from("game_players").insert({
    game_id: input.gameId,
    player_id: pid,
    team: input.team,
    starter: false,
  });
  if (error) return bad("Couldn't add the player. Try again.");
  revalidatePath("/", "layout");
  return {
    ok: true,
    player: {
      id: pid,
      name: String(player.name),
      nicknames: Array.isArray(player.nicknames)
        ? (player.nicknames as unknown[]).filter((n): n is string => typeof n === "string")
        : [],
    },
  };
}

/** Admin action to save a community/peer-voted award (e.g. Most Spectacular Player). */
export async function recordVotedAward(input: {
  periodKey: string;
  awardId: string;
  playerId: number;
  notes?: string;
}): Promise<ActionResult> {
  const guard = await needAdmin();
  if (guard) return guard;
  const { error } = await db()
    .from("voted_awards")
    .upsert(
      {
        period_key: input.periodKey,
        award_id: input.awardId,
        player_id: input.playerId,
        notes: (input.notes ?? "").trim(),
      },
      { onConflict: "period_key,award_id" },
    );
  if (error) {
    if (error.message.includes("voted_awards")) {
      return fail(
        "Voted awards need a database update. Run 20261025000000_voted_awards.sql in Supabase.",
      );
    }
    return fail("Couldn't save the award. Try again.");
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
