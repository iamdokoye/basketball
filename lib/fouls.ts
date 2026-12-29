import { OVERTIME_MINUTES, type Clock, type QuarterInfo } from "./clock";
import type { EventType, GameEvent, RosterEntry, Team } from "./stats";

/**
 * FIBA foul rules applied across timed and target-score games:
 *  - 5 fouls (personal + technical combined) = player fouls out for the rest of the game.
 *  - 2 technical fouls = player is ejected for the rest of the game.
 *  - 5th team foul in a period (or in the game for target-score games) = bonus / penalty (opponent
 *    shoots 2 free throws on subsequent non-shooting fouls, starting on the 5th team foul).
 *  - In FIBA timed games, overtime carries over team fouls from the 4th quarter.
 */
export const FIBA_FOULS = {
  personalLimit: 5,
  techLimit: 2,
  teamBonusAt: 5,
} as const;

export type DisqualificationReason = "ejected" | "fouled_out";

export type PlayerFoulInfo = {
  pf: number;
  tf: number;
  /** Personal + technical fouls combined (counts toward the 5-foul limit). */
  total: number;
  fouledOut: boolean;
  ejected: boolean;
  disqualified: boolean;
  /** Ejection takes precedence over foul-out when a 2nd technical is also the 5th foul. */
  reason: DisqualificationReason | null;
  remainingFouls: number;
  /** One foul away from fouling out or one tech away from ejection. */
  warning: boolean;
};

export type TeamFoulInfo = {
  /** Fouls committed by this team in the active period. */
  teamFouls: number;
  /** True when this team has committed 5+ fouls in the period (opponent shoots 2 FTs on fouls). */
  inPenalty: boolean;
  /** True when the opposing team has committed 5+ fouls (this team shoots 2 FTs when fouled). */
  inBonus: boolean;
  foulsToPenalty: number;
};

export type FoulState = {
  players: Map<number, PlayerFoulInfo>;
  teams: Record<Team, TeamFoulInfo>;
  periodLabel: string;
};

const ZERO_PLAYER: PlayerFoulInfo = {
  pf: 0,
  tf: 0,
  total: 0,
  fouledOut: false,
  ejected: false,
  disqualified: false,
  reason: null,
  remainingFouls: FIBA_FOULS.personalLimit,
  warning: false,
};

function playerFoulInfo(pf: number, tf: number): PlayerFoulInfo {
  const total = pf + tf;
  const fouledOut = total >= FIBA_FOULS.personalLimit;
  const ejected = tf >= FIBA_FOULS.techLimit;
  const disqualified = fouledOut || ejected;
  const reason: DisqualificationReason | null = ejected
    ? "ejected"
    : fouledOut
      ? "fouled_out"
      : null;
  return {
    pf,
    tf,
    total,
    fouledOut,
    ejected,
    disqualified,
    reason,
    remainingFouls: Math.max(0, FIBA_FOULS.personalLimit - total),
    warning: !disqualified && (total === FIBA_FOULS.personalLimit - 1 || tf === FIBA_FOULS.techLimit - 1),
  };
}

/** Period index for team fouls (0-based). In FIBA timed games, OT shares the final regulation quarter. */
function teamFoulPeriod(
  gameMs: number,
  timed?: { quarterMinutes: number; quarterCount: number },
): number {
  if (!timed) return 0;
  const reg = Math.max(1, timed.quarterMinutes) * 60_000;
  const lastReg = Math.max(0, timed.quarterCount - 1);
  if (gameMs <= 0) return 0;
  return Math.min(lastReg, Math.ceil(gameMs / reg) - 1);
}

/** Current period index matching `QuarterInfo` (capped to last regulation quarter for FIBA OT carry-over). */
function activeTeamFoulPeriod(
  quarterInfo?: QuarterInfo | null,
  timed?: { quarterMinutes: number; quarterCount: number },
): number {
  if (!timed || !quarterInfo) return 0;
  const lastReg = Math.max(0, timed.quarterCount - 1);
  return Math.min(lastReg, Math.max(0, quarterInfo.quarter - 1));
}

/** Derives player foul-outs/ejections and per-period team bonus state from the play log. */
export function buildFoulState(
  events: GameEvent[],
  roster: RosterEntry[],
  clock: Clock,
  opts?: {
    gameType?: "target" | "timed";
    quarterMinutes?: number;
    quarterCount?: number;
    quarterInfo?: QuarterInfo | null;
  },
): FoulState {
  const timed =
    opts?.gameType === "timed"
      ? {
          quarterMinutes: opts.quarterMinutes ?? 10,
          quarterCount: opts.quarterCount ?? 4,
        }
      : undefined;

  const teamOf = new Map(roster.map((p) => [p.id, p.team]));
  const counts = new Map<number, { pf: number; tf: number }>();
  for (const p of roster) counts.set(p.id, { pf: 0, tf: 0 });

  const curPeriod = activeTeamFoulPeriod(opts?.quarterInfo, timed);
  const teamCounts: Record<Team, number> = { A: 0, B: 0 };

  for (const e of events) {
    if (e.type !== "FOUL" && e.type !== "TECH") continue;
    const c = counts.get(e.playerId) ?? { pf: 0, tf: 0 };
    if (e.type === "FOUL") c.pf += 1;
    else c.tf += 1;
    counts.set(e.playerId, c);

    const team = e.team ?? teamOf.get(e.playerId);
    if (team && teamFoulPeriod(clock.gameMs(e.at), timed) === curPeriod) {
      teamCounts[team] += 1;
    }
  }

  const players = new Map<number, PlayerFoulInfo>();
  for (const [id, c] of counts) players.set(id, playerFoulInfo(c.pf, c.tf));

  const penaltyA = teamCounts.A >= FIBA_FOULS.teamBonusAt;
  const penaltyB = teamCounts.B >= FIBA_FOULS.teamBonusAt;

  const periodLabel =
    timed && opts?.quarterInfo
      ? opts.quarterInfo.isOvertime
        ? `Q${timed.quarterCount}+${opts.quarterInfo.quarterLabel}`
        : opts.quarterInfo.quarterLabel
      : "Game";

  return {
    players,
    teams: {
      A: {
        teamFouls: teamCounts.A,
        inPenalty: penaltyA,
        inBonus: penaltyB,
        foulsToPenalty: Math.max(0, FIBA_FOULS.teamBonusAt - teamCounts.A),
      },
      B: {
        teamFouls: teamCounts.B,
        inPenalty: penaltyB,
        inBonus: penaltyA,
        foulsToPenalty: Math.max(0, FIBA_FOULS.teamBonusAt - teamCounts.B),
      },
    },
    periodLabel,
  };
}

export function getPlayerFoulInfo(state: FoulState, playerId: number): PlayerFoulInfo {
  return state.players.get(playerId) ?? ZERO_PLAYER;
}

/**
 * Checks whether adding a foul event (`FOUL` or `TECH`) would newly disqualify this player,
 * and returns the resulting disqualification reason if so (or null if they remain eligible).
 */
export function disqualificationAfterFoul(
  current: PlayerFoulInfo,
  type: Extract<EventType, "FOUL" | "TECH">,
): DisqualificationReason | null {
  const next = playerFoulInfo(
    current.pf + (type === "FOUL" ? 1 : 0),
    current.tf + (type === "TECH" ? 1 : 0),
  );
  return next.disqualified ? next.reason : null;
}

/** Free throws a team still has to shoot after a bonus or technical foul. */
export type FreeThrowTrip = {
  /** The play that holds the foul. */
  grp: string;
  foulerId: number;
  foulType: "FOUL" | "TECH";
  shootingTeam: Team;
  shots: number;
  taken: number;
  /** Whoever took the last one, so the rest of the trip stays with them. */
  shooterId: number | null;
  /** The fouling team's count including this foul. */
  teamFouls: number;
};

/** Plays that can only happen once the ball is live again, so any free throws left were waved off. */
const LIVE_PLAYS: ReadonlySet<EventType> = new Set<EventType>([
  "MAKE2", "MAKE3", "MISS2", "MISS3", "OREB", "DREB", "AST", "STL", "BLK", "TOV", "PASS", "DEFL", "OOB", "POSS",
]);

/**
 * The free throws waiting to be shot, worked out from the plays (oldest first). Because it comes from
 * the log and not from the last tap, it survives a paused clock, a sub, a timeout, a reload, or a play
 * from another phone. `shotsFor` overrides the number of shots for one foul (3 on a three, 0 for none).
 */
export function owedFreeThrows(
  events: GameEvent[],
  roster: RosterEntry[],
  clock: Clock,
  timed?: { quarterMinutes: number; quarterCount: number },
  shotsFor: Record<string, number> = {},
): FreeThrowTrip[] {
  const teamOf = new Map(roster.map((p) => [p.id, p.team]));
  const counts = new Map<string, number>();
  let owed: FreeThrowTrip[] = [];

  for (const e of events) {
    const team = e.team ?? teamOf.get(e.playerId);
    if (e.type === "FOUL" || e.type === "TECH") {
      if (!team) continue;
      const key = `${team}${teamFoulPeriod(clock.gameMs(e.at), timed)}`;
      const teamFouls = (counts.get(key) ?? 0) + 1;
      counts.set(key, teamFouls);
      const due = e.type === "TECH" ? 1 : teamFouls >= FIBA_FOULS.teamBonusAt ? 2 : 0;
      const shots = due === 0 ? 0 : (shotsFor[e.grp] ?? due);
      if (shots > 0)
        owed.push({
          grp: e.grp,
          foulerId: e.playerId,
          foulType: e.type,
          shootingTeam: team === "A" ? "B" : "A",
          shots,
          taken: 0,
          shooterId: null,
          teamFouls,
        });
    } else if (e.type === "MAKE_FT" || e.type === "MISS_FT") {
      const trip = owed.find((t) => t.shootingTeam === team);
      if (!trip) continue;
      trip.taken += 1;
      trip.shooterId = e.playerId;
      if (trip.taken >= trip.shots) owed = owed.filter((t) => t !== trip);
    } else if (LIVE_PLAYS.has(e.type)) {
      owed = [];
    }
  }
  return owed;
}

export { OVERTIME_MINUTES };
