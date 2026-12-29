import { buildClock, OVERTIME_MINUTES } from "./clock";
import { POINTS, type GameEvent, type RosterEntry, type Team } from "./stats";

export type WinProbabilityState = {
  probA: number; // 0 to 100
  probB: number; // 0 to 100
  probDraw: number; // 0 to 100 (timed games: chance regulation or this overtime ends tied; always 0 in a target game)
  favored: "A" | "B" | "even";
  leverageIndex: number; // 1.0 = normal, 2.0+ = high leverage clutch moment
  description: string;
};

export type ProbabilityStep = {
  step: number;
  probA: number;
  probB: number;
  probDraw: number;
  scoreA: number;
  scoreB: number;
  description: string;
  swingPlayerName?: string;
  swingPct?: number;
};

// ---- Timed games: scoring-race model ---------------------------------------
//
// Each team scores as a Poisson process whose makes are worth 1, 2 or 3 points, so the points
// still to come in the time left are a compound Poisson distribution. Convolving the two teams'
// distributions gives the exact chance of every final margin: A wins (margin > 0), B wins, or a
// tie that goes to overtime. Unlike a smooth curve this handles lumpy end-of-game scoring (a
// 1-point lead with 20 seconds left is mostly safe, a tie with 20 seconds left usually stays tied)
// and overtime, where only the 5-minute period in progress is left.

/** Share of makes worth 1, 2 and 3 points in 3v3 pickup. */
const MAKE_PTS = [0, 0.08, 0.7, 0.22];
const MEAN_MAKE_PTS = MAKE_PTS.reduce((s, p, i) => s + p * i, 0);
/** Typical combined scoring pace (about 38 points per 10 minutes) and how firmly we hold it. */
const PRIOR_PTS_PER_SEC = 38 / 600;
const PRIOR_WEIGHT_SEC = 240;

/** pmf of the points one team scores while `meanMakes` makes are expected, truncated at `maxPts`. */
function pointsPmf(meanMakes: number, maxPts: number): number[] {
  const out = new Array<number>(maxPts + 1).fill(0);
  let poisson = Math.exp(-meanMakes);
  let nFold = [1]; // distribution of the points from exactly n makes
  const nMax = Math.ceil(meanMakes + 8 * Math.sqrt(meanMakes) + 8);
  for (let n = 0; n <= nMax; n++) {
    for (let k = 0; k < nFold.length && k <= maxPts; k++) out[k] += poisson * nFold[k];
    const next = new Array<number>(Math.min(maxPts, nFold.length + 2) + 1).fill(0);
    for (let k = 0; k < nFold.length; k++) {
      for (let p = 1; p <= 3 && k + p < next.length; p++) next[k + p] += nFold[k] * MAKE_PTS[p];
    }
    nFold = next;
    poisson *= meanMakes / (n + 1);
  }
  return out;
}

/** Seconds left in the period that decides the game: the rest of regulation, or of the current overtime. */
export function timedRemainingSec(elapsedSec: number, totalRegSec: number): number {
  const otSec = OVERTIME_MINUTES * 60;
  if (elapsedSec <= totalRegSec) return Math.max(0, totalRegSec - elapsedSec);
  const otElapsed = elapsedSec - totalRegSec;
  const rem = otSec - (otElapsed % otSec);
  return rem === otSec ? 0 : rem;
}

function timedWinProbability({
  scoreA,
  scoreB,
  momentumPctA,
  elapsedSec,
  totalRegSec,
}: {
  scoreA: number;
  scoreB: number;
  momentumPctA: number;
  elapsedSec: number;
  totalRegSec: number;
}): WinProbabilityState {
  const totalTime = Math.max(60, totalRegSec);
  const inOvertime = elapsedSec > totalTime;
  const remaining = timedRemainingSec(Math.max(0, elapsedSec), totalTime);
  const lead = scoreA - scoreB;

  // If the period has reached 0:00, outcome is decided or tied into overtime
  if (remaining <= 0) {
    if (lead > 0) {
      return {
        probA: 100,
        probB: 0,
        probDraw: 0,
        favored: "A",
        leverageIndex: 1.0,
        description: "Team A has clinched victory",
      };
    }
    if (lead < 0) {
      return {
        probA: 0,
        probB: 100,
        probDraw: 0,
        favored: "B",
        leverageIndex: 1.0,
        description: "Team B has clinched victory",
      };
    }
    return {
      probA: 50,
      probB: 50,
      probDraw: 100,
      favored: "even",
      leverageIndex: 1.0,
      description: inOvertime ? "Overtime tied · Next OT" : "Regulation tied · Overtime",
    };
  }

  // Scoring pace: the typical pace, firmed up by what this game has actually produced.
  const pace =
    (PRIOR_PTS_PER_SEC * PRIOR_WEIGHT_SEC + scoreA + scoreB) /
    (PRIOR_WEIGHT_SEC + Math.max(0, elapsedSec));
  // Both teams are assumed equal: a hot streak is worth at most half a point of lead, not a
  // different scoring rate (which would snowball over a 40-minute game).
  const makesA = (pace * 0.5 * remaining) / MEAN_MAKE_PTS;
  const makesB = makesA;
  const maxPts = Math.ceil(3 * Math.max(makesA, makesB) * 2 + 30);
  const pmfA = pointsPmf(makesA, maxPts);
  const pmfB = pointsPmf(makesB, maxPts);
  const cdfB: number[] = [];
  pmfB.reduce((acc, p, i) => (cdfB[i] = acc + p), 0);

  // Final margin = lead + A's points - B's points.
  const race = (start: number) => {
    let a = 0;
    let tie = 0;
    for (let i = 0; i < pmfA.length; i++) {
      const need = start + i; // B must score fewer than this to lose, exactly this to tie
      if (need > 0) a += pmfA[i] * cdfB[Math.min(need - 1, cdfB.length - 1)];
      if (need >= 0 && need < pmfB.length) tie += pmfA[i] * pmfB[need];
    }
    return { a, tie };
  };
  const nudge = Math.max(-0.5, Math.min(0.5, (momentumPctA - 50) * 0.01));
  const lo = Math.floor(lead + nudge);
  const frac = lead + nudge - lo;
  const r0 = race(lo);
  const r1 = frac > 0 ? race(lo + 1) : r0;
  let pA = r0.a * (1 - frac) + r1.a * frac;
  let pTie = r0.tie * (1 - frac) + r1.tie * frac;
  const total = Math.max(1, pA + pTie);
  pA /= total;
  pTie /= total;
  const pB = Math.max(0, 1 - pA - pTie);

  // Never show a certain result before the game is actually decided.
  let finalProbA = Math.min(99, Math.max(1, Math.round(pA * 100)));
  let finalProbB = Math.min(99, Math.max(1, Math.round(pB * 100)));
  if (finalProbA + finalProbB > 100) {
    if (finalProbA >= finalProbB) finalProbA = 100 - finalProbB;
    else finalProbB = 100 - finalProbA;
  }
  const finalProbDraw = Math.max(0, 100 - finalProbA - finalProbB);

  // Leverage: how much the next basket matters (close score, little time left).
  const periodSec = inOvertime ? OVERTIME_MINUTES * 60 : totalTime;
  const timeRatio = Math.min(1, Math.max(0, 1 - remaining / periodSec));
  const closenessFactor = Math.max(0, 1 - Math.abs(lead) / 5);
  const leverage = Number((1.0 + 3.5 * closenessFactor * Math.pow(timeRatio, 2)).toFixed(1));

  let favored: "A" | "B" | "even" = "even";
  if (finalProbA > finalProbB + 8) favored = "A";
  else if (finalProbB > finalProbA + 8) favored = "B";

  let description = "Dead heat — anyone's game";
  if (finalProbDraw >= 30) {
    description = "High tie & overtime probability";
  } else if (favored === "A") {
    description = `Team A favored (${finalProbA}%)`;
  } else if (favored === "B") {
    description = `Team B favored (${finalProbB}%)`;
  }

  return {
    probA: finalProbA,
    probB: finalProbB,
    probDraw: finalProbDraw,
    favored,
    leverageIndex: leverage,
    description,
  };
}

// ---- Target games: race to the target --------------------------------------
//
// Baskets go in one at a time, each equally likely to be either team's and worth 1, 2 or 3 points
// as above, until a team reaches the target leading by the win-by margin. Working back from every
// finished score gives the exact chance from any score. The table for one target and margin is kept,
// so a whole timeline costs one calculation.

/** With win by 2 or more a game can go on past the target; that far past it, call it even. */
const RACE_OVERTIME = 24;
const raceTables = new Map<string, Float64Array>();

/** Chance team A wins from every score up to `size` - 1 each, at [a * size + b]. */
function raceTable(target: number, winBy: number): { table: Float64Array; size: number } {
  const size = target + (winBy > 1 ? RACE_OVERTIME : 0) + 3;
  const key = `${target}:${winBy}`;
  let table = raceTables.get(key);
  if (!table) {
    table = new Float64Array(size * size).fill(0.5);
    for (let a = size - 1; a >= 0; a--) {
      for (let b = size - 1; b >= 0; b--) {
        if (a >= target && a - b >= winBy) table[a * size + b] = 1;
        else if (b >= target && b - a >= winBy) table[a * size + b] = 0;
        else if (a + 3 < size && b + 3 < size) {
          let win = 0;
          for (let pts = 1; pts <= 3; pts++) {
            win += 0.5 * MAKE_PTS[pts] * (table[(a + pts) * size + b] + table[a * size + b + pts]);
          }
          table[a * size + b] = win;
        }
      }
    }
    if (raceTables.size > 40) raceTables.clear();
    raceTables.set(key, table);
  }
  return { table, size };
}

/** Chance team A wins from this score, with `nextA` the chance that the next basket is theirs. */
function raceChance(scoreA: number, scoreB: number, target: number, winBy: number, nextA: number): number {
  const { table, size } = raceTable(target, winBy);
  if (Math.max(scoreA, scoreB) + 3 >= size) return 0.5;
  let win = 0;
  for (let pts = 1; pts <= 3; pts++) {
    win +=
      MAKE_PTS[pts] *
      (nextA * table[(scoreA + pts) * size + scoreB] + (1 - nextA) * table[scoreA * size + scoreB + pts]);
  }
  return win;
}

/**
 * Computes win probability and draw/overtime probability at any point in a game.
 * Uses a basket-by-basket race to the target for target games, and an exact scoring-race model
 * (compound Poisson, with overtime) for timed quarter games.
 */
export function calculateWinProbability({
  scoreA,
  scoreB,
  target = 20,
  winBy = 1,
  momentumPctA = 50,
  gameType = "target",
  elapsedSec = 0,
  totalRegSec = 2400,
  isGameOver = false,
}: {
  scoreA: number;
  scoreB: number;
  target?: number;
  winBy?: number;
  momentumPctA?: number;
  gameType?: "target" | "timed";
  elapsedSec?: number;
  totalRegSec?: number;
  isGameOver?: boolean;
}): WinProbabilityState {
  // If game is over
  if (isGameOver) {
    if (scoreA > scoreB) {
      return {
        probA: 100,
        probB: 0,
        probDraw: 0,
        favored: "A",
        leverageIndex: 1.0,
        description: "Team A has clinched victory",
      };
    }
    if (scoreB > scoreA) {
      return {
        probA: 0,
        probB: 100,
        probDraw: 0,
        favored: "B",
        leverageIndex: 1.0,
        description: "Team B has clinched victory",
      };
    }
    return {
      probA: 50,
      probB: 50,
      probDraw: 100,
      favored: "even",
      leverageIndex: 1.0,
      description: "Regulation tied · Overtime",
    };
  }

  // ---- Timed game win probability (scoring-race model) -----------------------
  if (gameType === "timed") {
    return timedWinProbability({
      scoreA,
      scoreB,
      momentumPctA,
      elapsedSec,
      totalRegSec,
    });
  }

  // ---- Target score win probability (race to the target) -----------------------
  if (target > 0 && scoreA >= target && scoreA - scoreB >= winBy) {
    return {
      probA: 100,
      probB: 0,
      probDraw: 0,
      favored: "A",
      leverageIndex: 1.0,
      description: "Team A has clinched victory",
    };
  }
  if (target > 0 && scoreB >= target && scoreB - scoreA >= winBy) {
    return {
      probA: 0,
      probB: 100,
      probDraw: 0,
      favored: "B",
      leverageIndex: 1.0,
      description: "Team B has clinched victory",
    };
  }

  const goal = target > 0 ? target : 20;
  const margin = Math.max(1, winBy);
  // A hot team is a little more likely to get the next basket. It is not assumed to stay hot, which
  // would snowball over a long game.
  const nextA = Math.min(0.6, Math.max(0.4, 0.5 + (momentumPctA - 50) * 0.002));
  const pA = raceChance(scoreA, scoreB, goal, margin, nextA);
  // Never show a certain result before the game is decided. A target game is always won by someone,
  // so there is no draw.
  const finalProbA = Math.min(99, Math.max(1, Math.round(pA * 100)));
  const finalProbB = 100 - finalProbA;

  // Clutch Leverage Index: measures how crucial the next basket is
  // High when game is late and close (e.g. 19-18)
  const closenessFactor = Math.max(0, 1 - Math.abs(scoreA - scoreB) / 5); // 1.0 when tied, drops as lead grows
  const thresholdFactor = Math.min(1, Math.max(scoreA, scoreB) / goal); // Higher near end of game
  const leverage = Number((1.0 + (3.5 * closenessFactor * thresholdFactor)).toFixed(1));

  let favored: "A" | "B" | "even" = "even";
  if (finalProbA > finalProbB + 8) favored = "A";
  else if (finalProbB > finalProbA + 8) favored = "B";

  let description = "Dead heat — anyone's game";
  if (favored === "A") {
    description = `Team A favored (${finalProbA}%)`;
  } else if (favored === "B") {
    description = `Team B favored (${finalProbB}%)`;
  }

  return {
    probA: finalProbA,
    probB: finalProbB,
    probDraw: 0,
    favored,
    leverageIndex: leverage,
    description,
  };
}

/**
 * Builds the step-by-step win probability timeline from game events.
 */
export function buildWinProbabilityTimeline(
  events: GameEvent[],
  roster: RosterEntry[],
  target = 20,
  winBy = 1,
  gameType: "target" | "timed" = "target",
  quarterMinutes = 10,
  quarterCount = 4,
  startMs?: number,
): ProbabilityStep[] {
  const steps: ProbabilityStep[] = [];
  const playerMap = new Map<number, { name: string; team: Team }>(
    roster.map((p) => [p.id, { name: p.name, team: p.team }]),
  );

  const totalRegSec = Math.max(60, quarterCount * quarterMinutes * 60);
  let currentA = 0;
  let currentB = 0;

  // Step 0: Tip-off
  const initial = calculateWinProbability({
    scoreA: 0,
    scoreB: 0,
    target,
    winBy,
    momentumPctA: 50,
    gameType,
    elapsedSec: 0,
    totalRegSec,
  });

  steps.push({
    step: 0,
    probA: initial.probA,
    probB: initial.probB,
    probDraw: initial.probDraw,
    scoreA: 0,
    scoreB: 0,
    description: "Tip-off (0–0)",
  });

  const scoringEvents = [...events].filter(
    (e) => (POINTS[e.type] ?? 0) > 0,
  );

  let prevProbA = initial.probA;
  // Timed games: the real game clock (pauses, timeouts and quarter breaks left out).
  const clock =
    gameType === "timed"
      ? buildClock(
          events,
          startMs ?? (events.length ? Math.min(...events.map((e) => e.at)) : 0),
          roster,
        )
      : null;

  scoringEvents.forEach((e, idx) => {
    const pts = POINTS[e.type] ?? 0;
    const player = playerMap.get(e.playerId);
    if (!player) return;

    if (player.team === "A") currentA += pts;
    else currentB += pts;

    // Estimate momentum up to this point
    const recentEvents = scoringEvents.slice(Math.max(0, idx - 4), idx + 1);
    const recentPtsA = recentEvents
      .filter((ev) => playerMap.get(ev.playerId)?.team === "A")
      .reduce((sum, ev) => sum + (POINTS[ev.type] ?? 0), 0);
    const recentPtsTotal = recentEvents.reduce(
      (sum, ev) => sum + (POINTS[ev.type] ?? 0),
      0,
    );
    const momentumA =
      recentPtsTotal > 0 ? (recentPtsA / recentPtsTotal) * 100 : 50;

    const eventElapsedSec = clock ? Math.floor(clock.gameMs(e.at) / 1000) : 0;

    const prob = calculateWinProbability({
      scoreA: currentA,
      scoreB: currentB,
      target,
      winBy,
      momentumPctA: momentumA,
      gameType,
      elapsedSec: eventElapsedSec,
      totalRegSec,
    });

    const swing = prob.probA - prevProbA;
    prevProbA = prob.probA;

    steps.push({
      step: idx + 1,
      probA: prob.probA,
      probB: prob.probB,
      probDraw: prob.probDraw,
      scoreA: currentA,
      scoreB: currentB,
      description: `${player.name} +${pts} (${currentA}–${currentB})`,
      swingPlayerName: player.name,
      swingPct: Math.abs(swing),
    });
  });

  return steps;
}

export type DaggerPlay = {
  step: number;
  playerName: string;
  description: string;
  scoreA: number;
  scoreB: number;
  swingPct: number;
  resultingProb: number;
};

export function findDaggerPlay(
  steps: ProbabilityStep[],
  winner: Team | null,
): DaggerPlay | null {
  if (!winner || steps.length < 2) return null;

  // Filter steps where winner's probability increased in the 2nd half / clutch of the game
  const minStep = Math.floor(steps.length * 0.35);
  const eligible = steps.slice(minStep).filter((s) => {
    if (!s.swingPlayerName || !s.swingPct) return false;
    const prev = steps[s.step - 1];
    if (!prev) return false;
    if (winner === "A") return s.probA > prev.probA && s.probA >= 65;
    return s.probB > prev.probB && s.probB >= 65;
  });

  const candidates = eligible.length > 0 ? eligible : steps.filter((s) => s.swingPlayerName && s.swingPct);
  if (candidates.length === 0) return null;

  const best = candidates.sort(
    (a, b) => (b.swingPct ?? 0) - (a.swingPct ?? 0),
  )[0];

  return {
    step: best.step,
    playerName: best.swingPlayerName!,
    description: best.description,
    scoreA: best.scoreA,
    scoreB: best.scoreB,
    swingPct: Math.round((best.swingPct ?? 0) * 10) / 10,
    resultingProb: Math.round(winner === "A" ? best.probA : best.probB),
  };
}
