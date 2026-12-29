import "server-only";
import { cache } from "react";
import { loadGames, type Game } from "./queries";
import { db } from "./supabase";
import {
  applyGameScore,
  isOpen,
  unlinkGame,
  type TournamentMatch,
  type TournamentState,
  type TournamentTeam,
} from "./tournaments";

export const listTournaments = cache(async function listTournaments(): Promise<TournamentState[]> {
  const { data, error } = await db()
    .from("tournaments")
    .select("state")
    .order("created_at", { ascending: false })
    .limit(30);
  // No table yet: there are simply no tournaments.
  if (error) return [];
  return (data ?? []).map((r) => r.state as TournamentState);
});

export async function getTournament(id: string): Promise<TournamentState | null> {
  const { data, error } = await db().from("tournaments").select("state").eq("id", id).maybeSingle();
  return error || !data ? null : (data.state as TournamentState);
}

/** The tournament (and match) a game belongs to, if any. */
export const tournamentForGame = cache(async function tournamentForGame(
  gameId: number,
): Promise<{ tournament: TournamentState; match: TournamentMatch } | null> {
  const { data, error } = await db()
    .from("tournaments")
    .select("state")
    .contains("state", { matches: [{ gameId }] })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  const tournament = data.state as TournamentState;
  const match = tournament.matches.find((m) => m.gameId === gameId);
  return match ? { tournament, match } : null;
});

/**
 * Changes a tournament without losing someone else's change: it only saves over the version it read,
 * and reads again if another phone got there first. `change` returns null to refuse.
 */
export async function updateTournament(
  id: string,
  change: (t: TournamentState) => TournamentState | null,
): Promise<TournamentState | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const read = await db()
      .from("tournaments")
      .select("state, updated_at")
      .eq("id", id)
      .maybeSingle();
    if (read.error || !read.data) return null;
    const next = change(read.data.state as TournamentState);
    if (!next) return null;
    const saved = await db()
      .from("tournaments")
      .update({
        name: next.name,
        status: next.status,
        state: next,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("updated_at", read.data.updated_at)
      .select("id");
    if (saved.error) return null;
    if ((saved.data ?? []).length > 0) return next;
  }
  return null;
}

/**
 * Brings a tournament in line with a game that was finished, reopened, edited or deleted. Does nothing
 * for ordinary games. Never throws: the game itself is already saved, and the tournament page runs
 * this again for any finished game it finds without a result.
 */
export async function syncTournamentGame(gameId: number): Promise<void> {
  try {
    const find = (match: object) =>
      db().from("tournaments").select("id").contains("state", { matches: [match] }).limit(1).maybeSingle();
    const game = (await loadGames(gameId))[0];
    let { data } = await find({ gameId });
    // A deleted game may be one that ended level and was played again.
    if (!data && !game) ({ data } = await find({ replayedGameIds: [gameId] }));
    if (!data) return;
    await updateTournament(String(data.id), (t) =>
      game
        ? applyGameScore(t, gameId, game.status === "final" ? game.score : null)
        : unlinkGame(t, gameId),
    );
  } catch (e) {
    console.error("Couldn't update the tournament for game", gameId, e);
  }
}

/** Which way round a game matches two squads, or null if it wasn't these two squads. */
export function gameFits(game: Game, a: TournamentTeam, b: TournamentTeam): "same" | "swapped" | null {
  const side = (t: "A" | "B") => game.roster.filter((p) => p.team === t).map((p) => p.id);
  const mostly = (ids: number[], squad: TournamentTeam) =>
    ids.length > 0 && ids.filter((id) => squad.playerIds.includes(id)).length > ids.length / 2;
  const [x, y] = [side("A"), side("B")];
  if (mostly(x, a) && mostly(y, b)) return "same";
  if (mostly(x, b) && mostly(y, a)) return "swapped";
  return null;
}

/** Finished games between a match's two squads that no match uses yet: played, but not started from here. */
export function unlinkedGames(
  t: TournamentState,
  m: TournamentMatch,
  games: Game[],
  /** Games that already count in this or any other tournament. */
  used: ReadonlySet<number>,
): Game[] {
  const a = t.teams.find((x) => x.id === m.teamAId);
  const b = t.teams.find((x) => x.id === m.teamBId);
  if (!a || !b || !isOpen(m) || m.gameId) return [];
  // The same day counts, even if the game was scored before the tournament was set up.
  const since = new Date(t.createdAt).getTime() - 12 * 3600_000;
  return games.filter(
    (g) =>
      g.status === "final" && g.winner && g.startMs >= since && !used.has(g.id) && gameFits(g, a, b),
  );
}
