// Tournament rules, with no database or screen code. A tournament is a list of matches; everything
// else (who is king, who plays next, who is in the final, the champion) is worked out from the
// results by `settle`. So a corrected, reopened or deleted game just re-settles the event.

export type TournamentFormat = "king_of_court" | "single_elimination" | "round_robin";

export const FORMATS: Record<
  TournamentFormat,
  { label: string; emoji: string; summary: string; minTeams: number; defaultName: string }
> = {
  king_of_court: {
    label: "King of the Court",
    emoji: "👑",
    summary: "Winner stays on and plays whoever has waited longest. Three wins in a row takes the crown.",
    minTeams: 2,
    defaultName: "Saturday King of the Court",
  },
  round_robin: {
    label: "Round robin",
    emoji: "🔄",
    summary: "Every squad plays every other squad once. The top two in the table meet in the final.",
    minTeams: 3,
    defaultName: "Saturday Round Robin",
  },
  single_elimination: {
    label: "Knockout",
    emoji: "🏆",
    summary: "Lose and you're out. Winners move on until the final.",
    minTeams: 2,
    defaultName: "Saturday Knockout",
  },
};

export const MAX_TEAMS = 6;
/** Wins in a row that take the crown in King of the Court. */
export const CROWN_AT = 3;

export type TournamentTeam = { id: string; name: string; playerIds: number[] };

export type TournamentMatch = {
  id: string;
  label: string;
  /** Empty until it is known who plays (a final, a later knockout round). */
  teamAId: string;
  teamBId: string;
  scoreA: number | null;
  scoreB: number | null;
  winnerTeamId: string | null;
  isChampionship: boolean;
  /** The scored game this result comes from. Set as soon as the game starts. */
  gameId?: number;
  /** The game's Team A is this match's team B (only for a game that was linked afterwards). */
  swapped?: boolean;
  /** Won because the other squad couldn't play. Doesn't count toward points. */
  walkover?: boolean;
  /** Round robin: which round it belongs to, from 1. */
  round?: number;
  /** Knockout: the matches whose winners play here. */
  fromA?: string;
  fromB?: string;
};

export type TeamStanding = {
  team: TournamentTeam;
  played: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
  streak: number;
};

export type TournamentState = {
  id: string;
  name: string;
  format: TournamentFormat;
  targetScore: number;
  teams: TournamentTeam[];
  matches: TournamentMatch[];
  status: "active" | "finished";
  currentKingTeamId?: string;
  kingStreak?: number;
  championTeamId?: string;
  createdAt: string;
};

const blank = (
  m: Pick<TournamentMatch, "id" | "label"> & Partial<TournamentMatch>,
): TournamentMatch => ({
  teamAId: "",
  teamBId: "",
  scoreA: null,
  scoreB: null,
  winnerTeamId: null,
  isChampionship: false,
  ...m,
});

// ---- Schedules -----------------------------------------------------------------------------

/** Everyone plays everyone once, in rounds where no squad plays twice, so games are spread out. */
function roundRobinMatches(teams: TournamentTeam[]): TournamentMatch[] {
  const ring: (TournamentTeam | null)[] = [...teams];
  if (ring.length % 2) ring.push(null); // the squad paired with nobody rests
  const out: TournamentMatch[] = [];
  for (let round = 1; round < ring.length; round++) {
    for (let i = 0; i < ring.length / 2; i++) {
      const a = ring[i];
      const b = ring[ring.length - 1 - i];
      if (a && b)
        out.push(
          blank({
            id: `rr-${out.length + 1}`,
            label: `Game ${out.length + 1}`,
            teamAId: a.id,
            teamBId: b.id,
            round,
          }),
        );
    }
    ring.splice(1, 0, ring.pop()!);
  }
  out.push(blank({ id: "final", label: "Final", isChampionship: true }));
  return out;
}

/** A bracket for any number of squads. The first squads listed get the byes. */
function knockoutMatches(teams: TournamentTeam[]): TournamentMatch[] {
  let size = 2;
  while (size < teams.length) size *= 2;
  let order = [1];
  while (order.length < size) order = order.flatMap((s) => [s, order.length * 2 + 1 - s]);

  type Slot = { teamId?: string; from?: string } | null;
  let slots: Slot[] = order.map((seed) => (teams[seed - 1] ? { teamId: teams[seed - 1].id } : null));
  const out: TournamentMatch[] = [];
  while (slots.length > 1) {
    const games = slots.length / 2;
    const name = games === 1 ? "Final" : games === 2 ? "Semi-final" : "Quarter-final";
    const next: Slot[] = [];
    let n = 0;
    for (let i = 0; i < slots.length; i += 2) {
      const [a, b] = [slots[i], slots[i + 1]];
      if (!a || !b) {
        next.push(a ?? b);
        continue;
      }
      n += 1;
      const id = games === 1 ? "final" : `r${games}-${n}`;
      out.push(
        blank({
          id,
          label: games === 1 ? name : `${name} ${n}`,
          teamAId: a.teamId ?? "",
          teamBId: b.teamId ?? "",
          ...(a.from ? { fromA: a.from } : {}),
          ...(b.from ? { fromB: b.from } : {}),
          isChampionship: games === 1,
        }),
      );
      next.push({ from: id });
    }
    slots = next;
  }
  return out;
}

export function createTournament(
  name: string,
  format: TournamentFormat,
  teams: TournamentTeam[],
  targetScore: number,
  id = `tourney-${Date.now()}`,
): TournamentState {
  return settle({
    id,
    name: name.trim() || FORMATS[format].defaultName,
    format,
    targetScore,
    teams,
    matches:
      format === "round_robin"
        ? roundRobinMatches(teams)
        : format === "single_elimination"
          ? knockoutMatches(teams)
          : [],
    status: "active",
    createdAt: new Date().toISOString(),
  });
}

// ---- Working out where the event stands ------------------------------------------------------

const started = (m: TournamentMatch) => Boolean(m.winnerTeamId || m.gameId);
const loserOf = (m: TournamentMatch) => (m.winnerTeamId === m.teamAId ? m.teamBId : m.teamAId);

/** Squads not in this match, longest wait first (squads that haven't played yet go in list order). */
function waiting(teams: TournamentTeam[], matches: TournamentMatch[], busy: string[]) {
  const lastPlayed = (id: string) =>
    matches.reduce((at, m, i) => (m.teamAId === id || m.teamBId === id ? i : at), -1);
  return teams
    .filter((t) => !busy.includes(t.id))
    .map((t, i) => ({ t, at: lastPlayed(t.id), i }))
    .sort((x, y) => x.at - y.at || x.i - y.i)
    .map((x) => x.t);
}

function settleKing(s: TournamentState): TournamentState {
  // Games that were started or decided stand; the next one is always worked out again.
  const matches = s.matches.filter(started);
  let king: string | undefined;
  let streak = 0;
  for (const m of matches) {
    if (!m.winnerTeamId) continue;
    streak = m.winnerTeamId === king ? streak + 1 : 1;
    king = m.winnerTeamId;
  }
  const last = matches[matches.length - 1];
  const decided = matches.every((m) => m.winnerTeamId);
  const crowned = decided && streak >= CROWN_AT;

  if (decided && !crowned && s.teams.length >= 2) {
    const pair = last
      ? [
          king!,
          // With only two squads the loser goes again.
          (waiting(s.teams, matches, [king!, loserOf(last)])[0]?.id ?? loserOf(last)),
        ]
      : [s.teams[0].id, s.teams[1].id];
    const n = matches.reduce((max, m) => Math.max(max, Number(m.id.split("-")[1]) || 0), 0) + 1;
    matches.push(blank({ id: `match-${n}`, label: `Game ${n}`, teamAId: pair[0], teamBId: pair[1] }));
  }
  return {
    ...s,
    matches,
    currentKingTeamId: king,
    kingStreak: streak,
    championTeamId: crowned ? king : undefined,
  };
}

function settleRoundRobin(s: TournamentState): TournamentState {
  const league = s.matches.filter((m) => !m.isChampionship);
  const done = league.every((m) => m.winnerTeamId);
  const top = done ? computeStandings(s) : [];
  const matches = s.matches.map((m) =>
    m.isChampionship && !started(m)
      ? { ...m, teamAId: top[0]?.team.id ?? "", teamBId: top[1]?.team.id ?? "" }
      : m,
  );
  return { ...s, matches, championTeamId: matches.find((m) => m.isChampionship)?.winnerTeamId ?? undefined };
}

function settleKnockout(s: TournamentState): TournamentState {
  const winners = new Map<string, string>();
  const matches = s.matches.map((m) => {
    const next = started(m)
      ? m
      : {
          ...m,
          teamAId: m.fromA ? (winners.get(m.fromA) ?? "") : m.teamAId,
          teamBId: m.fromB ? (winners.get(m.fromB) ?? "") : m.teamBId,
        };
    if (next.winnerTeamId) winners.set(next.id, next.winnerTeamId);
    return next;
  });
  return { ...s, matches, championTeamId: matches.find((m) => m.isChampionship)?.winnerTeamId ?? undefined };
}

/** Works out the next match, the final, the king and the champion from the results so far. */
export function settle(state: TournamentState): TournamentState {
  const next =
    state.format === "king_of_court"
      ? settleKing(state)
      : state.format === "round_robin"
        ? settleRoundRobin(state)
        : settleKnockout(state);
  return { ...next, status: next.championTeamId ? "finished" : "active" };
}

function patchMatch(
  state: TournamentState,
  matchId: string,
  patch: Partial<TournamentMatch>,
): TournamentState {
  return settle({
    ...state,
    matches: state.matches.map((m) => (m.id === matchId ? { ...m, ...patch } : m)),
  });
}

const NO_RESULT = { scoreA: null, scoreB: null, winnerTeamId: null, walkover: undefined } as const;

/** Ties a match to the game scoring it. `swapped` when the game's Team A is the match's team B. */
export function linkGame(state: TournamentState, matchId: string, gameId: number, swapped = false) {
  return patchMatch(state, matchId, { ...NO_RESULT, gameId, swapped: swapped || undefined });
}

/**
 * Copies a game's score onto its match. Safe to repeat. `null` means there is no result: still being
 * played, reopened, or ended level.
 */
export function applyGameScore(
  state: TournamentState,
  gameId: number,
  score: { A: number; B: number } | null,
): TournamentState {
  const m = state.matches.find((x) => x.gameId === gameId);
  if (!m) return state;
  if (!score || score.A === score.B) return patchMatch(state, m.id, NO_RESULT);
  const [scoreA, scoreB] = m.swapped ? [score.B, score.A] : [score.A, score.B];
  return patchMatch(state, m.id, {
    scoreA,
    scoreB,
    winnerTeamId: scoreA > scoreB ? m.teamAId : m.teamBId,
    walkover: undefined,
  });
}

/** The game was deleted: the match goes back to unplayed. */
export function unlinkGame(state: TournamentState, gameId: number): TournamentState {
  const m = state.matches.find((x) => x.gameId === gameId);
  return m ? patchMatch(state, m.id, { ...NO_RESULT, gameId: undefined, swapped: undefined }) : state;
}

/** Gives the match to one squad because the other can't play. */
export function giveWalkover(state: TournamentState, matchId: string, teamId: string) {
  return patchMatch(state, matchId, {
    ...NO_RESULT,
    gameId: undefined,
    winnerTeamId: teamId,
    walkover: true,
  });
}

export function clearWalkover(state: TournamentState, matchId: string) {
  return patchMatch(state, matchId, NO_RESULT);
}

// ---- Reading it ------------------------------------------------------------------------------

export const teamById = (s: TournamentState, id: string | null | undefined) =>
  s.teams.find((t) => t.id === id);

/** Both squads are known and it hasn't been decided. */
export const isOpen = (m: TournamentMatch) => Boolean(m.teamAId && m.teamBId && !m.winnerTeamId);

/** King of the Court: who is waiting, in the order they come on. */
export function kingQueue(s: TournamentState): TournamentTeam[] {
  const now = s.matches.find((m) => !m.winnerTeamId);
  return waiting(
    s.teams,
    s.matches.filter((m) => m.winnerTeamId),
    now ? [now.teamAId, now.teamBId] : [],
  );
}

/** The table. In a round robin the final is left out: it decides the title, not the seeding. */
export function computeStandings(state: TournamentState): TeamStanding[] {
  const table = new Map<string, TeamStanding>(
    state.teams.map((team) => [
      team.id,
      { team, played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, diff: 0, streak: 0 },
    ]),
  );
  for (const m of state.matches) {
    if (!m.winnerTeamId || (state.format === "round_robin" && m.isChampionship)) continue;
    for (const [id, own, other] of [
      [m.teamAId, m.scoreA, m.scoreB],
      [m.teamBId, m.scoreB, m.scoreA],
    ] as const) {
      const row = table.get(id);
      if (!row) continue;
      const won = m.winnerTeamId === id;
      row.played += 1;
      if (won) row.wins += 1;
      else row.losses += 1;
      row.pointsFor += own ?? 0;
      row.pointsAgainst += other ?? 0;
      row.diff = row.pointsFor - row.pointsAgainst;
      row.streak = won ? Math.max(0, row.streak) + 1 : Math.min(0, row.streak) - 1;
    }
  }
  return [...table.values()].sort(
    (x, y) => y.wins - x.wins || y.diff - x.diff || y.pointsFor - x.pointsFor,
  );
}
