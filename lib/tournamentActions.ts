"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccess } from "./access";
import { invalidateGamesCache, listPlayers, loadGames } from "./queries";
import { db } from "./supabase";
import {
  applyGameScore,
  clearWalkover,
  createTournament,
  FORMATS,
  gamesOf,
  giveWalkover,
  isPlayable,
  linkGame,
  MAX_TEAMS,
  pendingGames,
  resumeTournament,
  stopTournament,
  type TournamentFormat,
} from "./tournaments";
import { gameFits, getTournament, tournamentForGame, updateTournament } from "./tournamentStore";

export type ActionResult = { ok: true } | { ok: false; error: string };

const fail = (error: string): ActionResult => ({ ok: false, error });
const STALE = "The tournament has changed. Refresh and try again.";

async function needPlay(): Promise<ActionResult | null> {
  const a = await getAccess();
  return a.canPlay
    ? null
    : fail(`Editing is closed. Scoring opens ${a.windowLabel}, or sign in as admin.`);
}

/** Creates a tournament and opens it. Only returns when something is wrong. */
export async function startTournament(input: {
  name: string;
  format: TournamentFormat;
  target: number;
  teams: { name: string; playerIds: number[] }[];
}): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;

  const format = Object.hasOwn(FORMATS, input.format) ? FORMATS[input.format] : null;
  if (!format || !Array.isArray(input.teams)) return fail("Something went wrong. Try again.");
  if (input.teams.length < format.minTeams || input.teams.length > MAX_TEAMS)
    return fail(`${format.label} needs ${format.minTeams} to ${MAX_TEAMS} squads.`);

  const known = new Set((await listPlayers()).map((p) => p.id));
  const teams = input.teams.map((t, i) => ({
    id: `team-${i + 1}`,
    name: String(t.name ?? "").trim().slice(0, 40) || `Squad ${i + 1}`,
    playerIds: Array.isArray(t.playerIds) ? t.playerIds.map(Number) : [],
  }));
  const picked = teams.flatMap((t) => t.playerIds);
  if (teams.some((t) => t.playerIds.length === 0)) return fail("Every squad needs at least one player.");
  if (teams.some((t) => t.playerIds.length > 6)) return fail("A squad can have at most 6 players.");
  if (!picked.every((id) => known.has(id))) return fail("One of those players isn't on the roster.");
  if (new Set(picked).size !== picked.length) return fail("A player can only be in one squad.");
  if (new Set(teams.map((t) => t.name.toLowerCase())).size !== teams.length)
    return fail("Give each squad a different name.");

  const target = Math.min(100, Math.max(1, Math.floor(Number(input.target)) || 15));
  const t = createTournament(String(input.name ?? "").slice(0, 80), input.format, teams, target);
  const { error } = await db().from("tournaments").insert({
    id: t.id,
    name: t.name,
    format: t.format,
    status: t.status,
    state: t,
  });
  if (error)
    return fail(
      ["42P01", "PGRST205"].includes(error.code ?? "")
        ? "Tournaments need a one-time database update. Run supabase/migrations/20261114000001_tournaments.sql in Supabase."
        : "Couldn't save the tournament. Try again.",
    );
  revalidatePath("/tournaments");
  redirect(`/tournaments/${t.id}`);
}

/**
 * Deletes a tournament and every game played for it, with their stats. `gameCount` is how many games
 * the person was told about, so one started since then isn't deleted unseen. Deleting a game is the
 * admin's call, so only a tournament with no games can be deleted by anyone else.
 */
export async function deleteTournament(id: string, gameCount: number): Promise<ActionResult> {
  const access = await getAccess();
  const t = await getTournament(id);
  if (!t) return fail("That tournament is already gone.");
  const games = gamesOf(t);
  if (!access.isAdmin && (games.length > 0 || !access.canPlay))
    return fail("Only the admin can delete a tournament that has games.");
  if (games.length !== gameCount) return fail("Its games have changed. Refresh and try again.");

  // Games first: if that fails the tournament is still here to try again. Their plays, line-ups and
  // saved stats go with them.
  if (games.length > 0) {
    const { error } = await db().from("games").delete().in("id", games);
    if (error) return fail("Couldn't delete its games. Try again.");
    invalidateGamesCache();
  }
  const { error } = await db().from("tournaments").delete().eq("id", id);
  if (error) return fail("Couldn't delete the tournament. Try again.");
  revalidatePath("/", "layout");
  redirect("/tournaments");
}

/** Stops a tournament that nobody has won: a squad in front takes it. Not while a game is on. */
export async function endTournamentEarly(id: string, teamId: string): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  const t = await getTournament(id);
  if (!t) return fail(STALE);
  const pending = pendingGames(t);
  for (const gameId of pending) {
    if ((await loadGames(gameId))[0]?.status === "live")
      return fail("A game is still on. Finish it or end it early first.");
  }
  return change(id, (now) =>
    // A game started since the check above
    pendingGames(now).every((g) => pending.includes(g)) ? stopTournament(now, teamId) : null,
  );
}

/** Carries on with a tournament that was stopped early. */
export async function carryOnTournament(id: string): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  return change(id, (t) => (t.stopped ? resumeTournament(t) : null));
}

async function change(
  id: string,
  fn: Parameters<typeof updateTournament>[1],
): Promise<ActionResult> {
  const next = await updateTournament(id, fn);
  if (!next) return fail(STALE);
  revalidatePath("/tournaments");
  revalidatePath(`/tournaments/${id}`);
  return { ok: true };
}

/** One squad can't play: the other gets the win. Not while the game is being scored. */
export async function awardWalkover(id: string, matchId: string, teamId: string): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  return change(id, (t) => {
    const m = t.matches.find((x) => x.id === matchId);
    return m && isPlayable(t, m) && !m.gameId && [m.teamAId, m.teamBId].includes(teamId)
      ? giveWalkover(t, matchId, teamId)
      : null;
  });
}

/** Takes a walkover back, as long as nothing that depends on it has started. */
export async function undoWalkover(id: string, matchId: string): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  return change(id, (t) => {
    const at = t.matches.findIndex((x) => x.id === matchId);
    const later = t.matches.slice(at + 1).some((x) => x.gameId || x.winnerTeamId);
    if (t.stopped || !t.matches[at]?.walkover || (t.format !== "round_robin" && later)) return null;
    if (t.matches.some((x) => x.isChampionship && x.id !== matchId && (x.gameId || x.winnerTeamId)))
      return null;
    return clearWalkover(t, matchId);
  });
}

/** Uses a game that was already scored, but not started from the tournament, as a match's result. */
export async function takePlayedGame(id: string, matchId: string, gameId: number): Promise<ActionResult> {
  const denied = await needPlay();
  if (denied) return denied;
  const game = Number.isSafeInteger(gameId) ? (await loadGames(gameId))[0] : undefined;
  if (!game || game.status !== "final") return fail("That game isn't finished.");
  if (await tournamentForGame(gameId)) return fail("That game already counts in a tournament.");
  return change(id, (t) => {
    const m = t.matches.find((x) => x.id === matchId);
    const a = t.teams.find((x) => x.id === m?.teamAId);
    const b = t.teams.find((x) => x.id === m?.teamBId);
    if (!m || !a || !b || !isPlayable(t, m) || m.gameId || t.matches.some((x) => x.gameId === gameId))
      return null;
    const fit = gameFits(game, a, b);
    return fit
      ? applyGameScore(linkGame(t, matchId, gameId, fit === "swapped"), gameId, game.score)
      : null;
  });
}
