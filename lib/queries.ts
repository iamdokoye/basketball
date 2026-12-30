import "server-only";
import { cache } from "react";
import { revalidateTag, unstable_cache, updateTag } from "next/cache";
import { db, fetchAll } from "./supabase";
import {
  parseRole3v3,
  parseStoredAttributes,
  type PlayerAttributeOverrides,
  type Role3v3,
} from "./attributes";
import { gameContext, lengthScale, played, rateLine } from "./rating";
import { isShotZone } from "./shotZones";
import { inTimeOrder } from "./clock";
import {
  boxScore,
  emptyLine,
  teamScores,
  type EventType,
  type GameEvent,
  type RosterEntry,
  type StatLine,
  type Team,
} from "./stats";

export type Player = {
  id: number;
  name: string;
  archived: boolean;
  nicknames: string[];
  injured: boolean;
  jersey?: string | null;
  heightCm?: number | null;
  weightKg?: number | null;
  wingspanCm?: number | null;
  role3v3?: Role3v3 | null;
  attributes?: PlayerAttributeOverrides | null;
};

const toNicknames = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String).filter(Boolean) : [];

export type Game = {
  id: number;
  playedAt: string;
  startMs: number;
  status: "live" | "final";
  target: number;
  winBy: number;
  gameType: "target" | "timed";
  quarterMinutes: number;
  quarterCount: number;
  roster: RosterEntry[];
  events: GameEvent[];
  lines: StatLine[];
  score: Record<Team, number>;
  winner: Team | null;
  /** True when the order of plays was made up (imported from totals, or scoring edited later). */
  estimatedOrder: boolean;
};

/**
 * Wrapped in React's per-request cache: a page, its generateMetadata and any child component all
 * share one read instead of hitting the database again.
 */
export const listPlayers = cache(async function listPlayers(): Promise<Player[]> {
  const { data, error } = await db()
    .from("players")
    // "*" so this keeps working before the nicknames column exists
    .select("*")
    .order("name");
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((p) => {
      const row = p as {
        injured?: boolean;
        jersey?: unknown;
        height_cm?: unknown;
        weight_kg?: unknown;
        wingspan_cm?: unknown;
        role_3v3?: unknown;
        attributes?: unknown;
      };
      const heightCm = Number(row.height_cm);
      const weightKg = Number(row.weight_kg);
      const wingspanCm = Number(row.wingspan_cm);
      return {
        id: Number(p.id),
        name: String(p.name),
        archived: Boolean(p.archived),
        nicknames: toNicknames(p.nicknames),
        injured: Boolean(row.injured),
        jersey: row.jersey ? String(row.jersey) : null,
        heightCm: Number.isFinite(heightCm) && heightCm > 0 ? heightCm : null,
        weightKg: Number.isFinite(weightKg) && weightKg > 0 ? weightKg : null,
        wingspanCm: Number.isFinite(wingspanCm) && wingspanCm > 0 ? wingspanCm : null,
        role3v3: parseRole3v3(row.role_3v3),
        attributes: parseStoredAttributes(row.attributes),
      };
    })
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
});

/** The people in one game, for the live screens to refresh when someone joins late. */
export async function getGameRoster(gameId: number): Promise<RosterEntry[]> {
  const { data, error } = await db()
    .from("game_players")
    .select("team, starter, players(*)")
    .eq("game_id", gameId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Pick<RosterRow, "team" | "starter" | "players">[])
    .flatMap((r) =>
      r.players
        ? [
            {
              id: Number(r.players.id),
              name: r.players.name,
              team: r.team,
              starter: r.starter,
              nicknames: toNicknames(r.players.nicknames),
            } satisfies RosterEntry,
          ]
        : [],
    )
    .sort((a, b) => Number(b.starter) - Number(a.starter) || a.name.localeCompare(b.name));
}

type GameRow = {
  id: number;
  played_at: string;
  status: string;
  target: number;
  win_by: number;
  game_type?: "target" | "timed" | null;
  quarter_minutes?: number | null;
  quarter_count?: number | null;
  /** Only present once the estimated_order migration has been run. */
  estimated_order?: boolean | null;
};
type RosterRow = {
  game_id: number;
  team: Team;
  starter: boolean;
  players: { id: number; name: string; nicknames?: string[] | null; jersey?: string | null } | null;
};
type EventRow = {
  id: number;
  game_id: number;
  player_id: number | null;
  type: string;
  grp: string;
  at: string;
  team?: string | null;
  /** Only present once the shot-locations migration adds the column. */
  zone?: string | null;
};

type SummaryRow = {
  game_id: number;
  score_a: number;
  score_b: number;
  winner: string | null;
  lines: unknown;
  roster: unknown;
  events?: unknown;
  computed_at: string;
  games?: GameRow | null;
};

function mapSummaryToGame(row: SummaryRow): Game {
  const g = row.games ?? ({} as Partial<GameRow>);
  const roster = (Array.isArray(row.roster) ? row.roster : []) as RosterEntry[];
  const events = inTimeOrder((Array.isArray(row.events) ? row.events : []) as GameEvent[]);
  const playedAt = String(g.played_at ?? row.computed_at);
  const startMs = new Date(playedAt).getTime();
  // Rebuilt from the plays, so a change to how stats are worked out reaches past games too. The
  // stored lines are only used when the plays weren't kept.
  const lines = events.length && roster.length ? boxScore(roster, events, startMs) : (Array.isArray(row.lines) ? row.lines : []).map((l) => ({
    ...(l as StatLine),
    pass: Number((l as Partial<StatLine>).pass ?? 0),
    tf: Number((l as Partial<StatLine>).tf ?? 0),
  }));
  const score = {
    A: Number(row.score_a) || 0,
    B: Number(row.score_b) || 0,
  };
  return {
    id: Number(row.game_id),
    playedAt,
    startMs,
    status: "final",
    target: Number(g.target ?? 20),
    winBy: Number(g.win_by ?? 1),
    gameType: g.game_type === "timed" ? "timed" : "target",
    quarterMinutes: Number(g.quarter_minutes) || 10,
    quarterCount: Number(g.quarter_count) || 4,
    roster,
    events,
    lines,
    score,
    winner: row.winner === "A" || row.winner === "B" ? row.winner : null,
    estimatedOrder: g.estimated_order === true,
  } satisfies Game;
}

export async function saveGameSummary(game: Game): Promise<void> {
  if (game.status !== "final") return;
  try {
    await db().from("game_summaries").upsert({
      game_id: game.id,
      score_a: game.score.A,
      score_b: game.score.B,
      winner: game.winner,
      lines: game.lines,
      roster: game.roster,
      events: game.events,
      computed_at: new Date().toISOString(),
    });
  } catch {
    // Graceful fallback if table does not exist
  }
}

export async function deleteGameSummary(gameId: number): Promise<void> {
  try {
    await db().from("game_summaries").delete().eq("game_id", gameId);
  } catch {
    // Graceful fallback if table does not exist
  }
}

export function invalidateGamesCache(): void {
  try {
    updateTag("final-games");
  } catch {
    try {
      revalidateTag("final-games", { expire: 0 });
    } catch {
      // Outside request lifecycle
    }
  }
}

/** Loads games (all, specific IDs, or one) directly with roster and events. */
async function loadGamesDirect(
  gameId?: number,
  gameIds?: number[],
): Promise<Game[]> {
  let gamesQ = db()
    .from("games")
    // "*" so this keeps working before the estimated_order migration adds that column
    .select("*")
    .order("id", { ascending: false });

  if (gameId) {
    gamesQ = gamesQ.eq("id", gameId);
  } else if (gameIds && gameIds.length > 0) {
    gamesQ = gamesQ.in("id", gameIds);
  }

  const rosterQ = (from: number, to: number) => {
    let q = db()
      .from("game_players")
      .select("game_id, team, starter, players(*)", { count: "exact" });
    if (gameId) q = q.eq("game_id", gameId);
    else if (gameIds && gameIds.length > 0) q = q.in("game_id", gameIds);
    return q.order("game_id").order("player_id").range(from, to);
  };
  const eventsQ = (from: number, to: number) => {
    // "*" so this keeps working before the clock migration adds the team column
    let q = db().from("events").select("*", { count: "exact" });
    if (gameId) q = q.eq("game_id", gameId);
    else if (gameIds && gameIds.length > 0) q = q.in("game_id", gameIds);
    return q.order("id").range(from, to);
  };

  const [games, roster, events] = await Promise.all([
    gamesQ,
    fetchAll<RosterRow>(rosterQ),
    fetchAll<EventRow>(eventsQ),
  ]);
  if (games.error) throw new Error(games.error.message);

  const rosterByGame = new Map<number, RosterEntry[]>();
  for (const r of roster) {
    if (!r.players) continue;
    const list = rosterByGame.get(Number(r.game_id)) ?? [];
    list.push({
      id: Number(r.players.id),
      name: r.players.name,
      team: r.team,
      starter: r.starter,
      nicknames: toNicknames(r.players.nicknames),
      jersey: r.players.jersey ? String(r.players.jersey) : null,
    });
    rosterByGame.set(Number(r.game_id), list);
  }
  for (const list of rosterByGame.values()) {
    list.sort(
      (a, b) =>
        Number(b.starter) - Number(a.starter) || a.name.localeCompare(b.name),
    );
  }

  const eventsByGame = new Map<number, GameEvent[]>();
  for (const r of events) {
    const list = eventsByGame.get(Number(r.game_id)) ?? [];
    list.push({
      id: Number(r.id),
      playerId: Number(r.player_id ?? 0),
      team: r.team === "A" || r.team === "B" ? r.team : undefined,
      ...(isShotZone(r.zone) ? { zone: r.zone } : {}),
      type: r.type as EventType,
      grp: r.grp,
      at: new Date(r.at).getTime(),
    });
    eventsByGame.set(Number(r.game_id), list);
  }

  return (games.data as GameRow[]).map((g) => {
    const id = Number(g.id);
    const rosterEntries = rosterByGame.get(id) ?? [];
    const evs = inTimeOrder(eventsByGame.get(id) ?? []);
    const startMs = new Date(g.played_at).getTime();
    const lines = boxScore(rosterEntries, evs, startMs);
    const score = teamScores(lines);
    const final = g.status === "final";
    return {
      id,
      playedAt: g.played_at,
      startMs,
      status: final ? "final" : "live",
      target: Number(g.target),
      winBy: Number(g.win_by),
      gameType: g.game_type === "timed" ? "timed" : "target",
      quarterMinutes: Number(g.quarter_minutes) || 10,
      quarterCount: Number(g.quarter_count) || 4,
      roster: rosterEntries,
      events: evs,
      lines,
      score,
      winner:
        final && score.A !== score.B ? (score.A > score.B ? "A" : "B") : null,
      estimatedOrder: g.estimated_order === true,
    } satisfies Game;
  });
}

/** Loads all final games, attempting game_summaries first, then falling back to events. */
async function loadFinalGames(): Promise<Game[]> {
  try {
    const { data: summaries, error } = await db()
      .from("game_summaries")
      .select("*, games(*)")
      .order("game_id", { ascending: false });

    if (!error && Array.isArray(summaries) && summaries.length > 0) {
      const { data: finalGames, error: fErr } = await db()
        .from("games")
        .select("id")
        .eq("status", "final");

      if (!fErr && finalGames) {
        const summaryIds = new Set(summaries.map((s) => Number(s.game_id)));
        const missingIds = finalGames
          .map((g) => Number(g.id))
          .filter((id) => !summaryIds.has(id));

        if (missingIds.length === 0) {
          return summaries.map(mapSummaryToGame);
        }

        // Fill in missing final games
        const missingGames = await loadGamesDirect(undefined, missingIds);
        await Promise.all(missingGames.map((mg) => saveGameSummary(mg)));
        const mapped = summaries.map(mapSummaryToGame);
        return [...mapped, ...missingGames].sort((a, b) => b.id - a.id);
      }
    }
  } catch {
    // game_summaries table might not exist yet
  }

  // Fallback: direct load of all final games
  const { data: finalRows } = await db()
    .from("games")
    .select("id")
    .eq("status", "final");

  const finalIds = (finalRows ?? []).map((r) => Number(r.id));
  if (finalIds.length === 0) return [];

  const games = await loadGamesDirect(undefined, finalIds);
  // Backfill summaries for future reads
  await Promise.all(games.map((g) => saveGameSummary(g)));
  return games;
}

const getCachedFinalGames = unstable_cache(
  async () => {
    return loadFinalGames();
  },
  ["pickup-final-games-cache-v2"],
  {
    tags: ["final-games"],
    revalidate: 86400,
  },
);

async function getFinalGames(): Promise<Game[]> {
  return getCachedFinalGames();
}

/** Loads games (all, or one) with roster, events and derived box score. */
export async function loadGames(gameId?: number): Promise<Game[]> {
  if (gameId !== undefined) {
    return loadGamesDirect(gameId);
  }
  return listGames();
}

export const listGames = cache(async function listGames(): Promise<Game[]> {
  // Query only games that are currently live (0 or 1 during game day)
  const { data: liveRows } = await db()
    .from("games")
    .select("id")
    .eq("status", "live");

  let liveGames: Game[] = [];
  if (liveRows && liveRows.length > 0) {
    const liveIds = liveRows.map((r) => Number(r.id));
    liveGames = await loadGamesDirect(undefined, liveIds);
  }

  const finalGames = await getFinalGames();
  return [...liveGames, ...finalGames].sort((a, b) => b.id - a.id);
});

export const getGame = cache(async function getGame(
  id: number,
): Promise<Game | null> {
  if (!Number.isSafeInteger(id)) return null;
  const games = await loadGamesDirect(id);
  return games[0] ?? null;
});

export type CareerLine = StatLine & {
  /** Games actually played (benched all game doesn't count). */
  gp: number;
  wins: number;
  losses: number;
  /** Sum of (per-game rating x weight) and of the weights; average rating = ratingSum / ratingW. */
  ratingSum: number;
  ratingW: number;
  /** Whether the player is currently tagged as injured. */
  injured: boolean;
};

const SUMMED: (keyof StatLine)[] = [
  "pts",
  "fgm",
  "fga",
  "fg2m",
  "fg2a",
  "fg3m",
  "fg3a",
  "ftm",
  "fta",
  "oreb",
  "dreb",
  "reb",
  "ast",
  "pass",
  "stl",
  "blk",
  "tov",
  "pf",
  "tf",
  "defl",
  "sec",
  "plusMinus",
];

/** Counting stats that grow with game length (everything summed except court time). */
const LENGTH_SCALED: (keyof StatLine)[] = SUMMED.filter((k) => k !== "sec");

/**
 * Season/career totals per player across finished games.
 *
 * With `standardize`, every game's counting stats are scaled to a "standard" game to 20 (the same
 * `lengthScale` the 3-10 rating uses), so a 40-minute timed game or a game to 11 contributes like
 * one first-to-20 game. Use it for anything that compares players against fixed bars (badges,
 * archetypes); leave it off for real box-score totals. Games played, wins and rating are unchanged.
 */
export function careerTotals(
  games: Game[],
  players: Player[],
  opts: { standardize?: boolean } = {},
): CareerLine[] {
  const injuredMap = new Map<number, boolean>(players.map((p) => [p.id, p.injured]));
  const byId = new Map<number, CareerLine>();
  const get = (id: number, name: string): CareerLine => {
    let l = byId.get(id);
    if (!l) {
      l = {
        ...emptyLine({ id, name, team: "A" }),
        gp: 0,
        wins: 0,
        losses: 0,
        ratingSum: 0,
        ratingW: 0,
        injured: injuredMap.get(id) ?? false,
      };
      byId.set(id, l);
    }
    return l;
  };
  for (const p of players) get(p.id, p.name);

  for (const g of games) {
    if (g.status !== "final") continue;
    const ctx = gameContext(g.lines, g.target, g);
    for (const line of g.lines) {
      if (!played(line)) continue; // on the roster but never took the court
      const c = get(line.playerId, line.name);
      c.gp++;
      const r = rateLine(line, ctx);
      if (r) {
        c.ratingSum += r.rating * r.weight;
        c.ratingW += r.weight;
      }
      const scale = opts.standardize ? lengthScale(ctx.target) : 1;
      for (const k of SUMMED) {
        (c[k] as number) += Number(line[k] ?? 0) * (k === "sec" ? 1 : scale);
      }
      const mine = g.score[line.team];
      const theirs = g.score[line.team === "A" ? "B" : "A"];
      if (mine > theirs) c.wins++;
      else if (mine < theirs) c.losses++;
    }
  }

  const lines = [...byId.values()];
  if (opts.standardize) {
    // Whole numbers keep badge progress text clean ("22 threes", not "21.75").
    for (const c of lines) {
      for (const k of LENGTH_SCALED) (c[k] as number) = Math.round(c[k] as number);
      c.reb = c.oreb + c.dreb;
      c.fgm = c.fg2m + c.fg3m;
      c.fga = c.fg2a + c.fg3a;
    }
  }
  return lines;
}

export type VotedAward = {
  id: number;
  periodKey: string;
  awardId: string;
  playerId: number;
  notes: string;
  createdAt: string;
};

export async function listVotedAwards(): Promise<VotedAward[]> {
  try {
    const { data, error } = await db()
      .from("voted_awards")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) return [];
    return (data ?? []).map((r) => ({
      id: Number(r.id),
      periodKey: String(r.period_key),
      awardId: String(r.award_id),
      playerId: Number(r.player_id),
      notes: String(r.notes ?? ""),
      createdAt: String(r.created_at),
    }));
  } catch {
    return [];
  }
}
