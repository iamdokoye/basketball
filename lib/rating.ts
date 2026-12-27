import type { StatLine } from "./stats";

// Player rating out of 10, per game.
//
// Every player who takes the court starts at 6.5 (a starter at tip-off, a sub when they check
// in). Their plays then push the number up or down:
//   1. "Production" adds up what they did with Hollinger's Game Score structure (points,
//      shooting efficiency, rebounds, assists, steals, blocks, turnovers, fouls), plus credit
//      for deflections. The weights are balanced for 3v3 half-court possession economics:
//      rebounds, assists and stops carry substantial value, while misses (-0.50) and turnovers (-0.80)
//      penalize inefficient chucking and wasted possessions without over-penalizing primary scorers (see WEIGHTS).
//   2. Context scales it: scoring in a low-scoring game counts for more (pace, dynamically scaled
//      against the game target), and doing a lot in few minutes counts for more (gently damped
//      so shorter-stint players on deeper rotations don't get outsized inflation over ironmen).
//      All weights are tuned for a game to 20, so production, margin and the inactivity bar are
//      rescaled for the game target. For shorter games (target < 20, e.g. games to 11), production
//      uses square-root length scaling so small-sample hot/cold streaks don't swing ratings wildly,
//      and plus/minus and inactivity decay are not amplified past the 20-point baseline.
//      If a target game runs clearly past its scheduled target (e.g. set to 20, played to 40),
//      gameContext automatically infers the higher target from the actual team scores.
//   3. How their team did while they were on court (plus/minus) nudges it, minute-damped so brief
//      cameos don't inherit outsized team swings.
//   4. Inactivity decay: a player who stays on court without constructive contributions (makes,
//      rebounds, assists, steals, blocks, deflections) gradually sinks toward ~5.0. Constructive
//      plays smoothly dissolve this decay, while negative plays (misses, fouls, turnovers) never
//      reduce it, so no play that costs rating can ever raise it.
//   5. The result is squeezed onto a curve between 3.0 and 10.0 with balanced negative scaling.
// Someone who never plays isn't rated.
// Pickup 3v3 has no positions, so there is no positional benchmarking.

export const RATING = {
  base: 6.5,
  min: 3.0,
  max: 10.0,
  /** Impact needed to cover about three quarters of the way from 6.5 up to 10 (tuned to 16 for responsive spread). */
  upScale: 16,
  /** Same, going down toward 3.0 (moderated to 14 to avoid over-punishing single bad games). */
  downScale: 14,
  /** Fallback typical game total points when target is unknown (game to 21 has ~38 pts). */
  refTotal: 38,
  /** The game target every weight in this file is tuned for; other targets are scaled to it. */
  refTarget: 20,
  /** Bounds on the game-length scale so extreme targets (1 or 200) can't blow the rating up or flatten it. */
  minLengthScale: 0.1,
  maxLengthScale: 3,
  /** Exponent for scaling production in short games (target < refTarget); sqrt damps small-sample shooting variance. */
  shortGameExponent: 0.5,
  /** Damping applied to pace > 1 in target-score games so blowouts (low loser score) don't over-amplify stats. */
  targetPaceBoost: 0.35,
  /** Floor on the share of the game played used to scale a short stint (caps max time multiplier around 1.30x). */
  minShare: 0.35,
  /** Exponent for minute scaling (0.25 gives a gentle ~1.18x boost at half-game and ~1.30x cap, avoiding 6v4 roster skew). */
  timeExponent: 0.25,
  /** Floor on how little a short stint counts when averaging a player's games (5% for brief sub cameos). */
  weightFloor: 0.05,
  /** Impact per point of on-court margin, before pace and minute scaling (tuned to 0.25 so team success meaningfully nudges rating). */
  plusMinusWeight: 0.25,
  /** Share of the game someone can be on court before the inactivity decay starts (a sub's grace period). */
  idleGrace: 0.08,
  /** Impact lost by being on court a whole game with zero constructive actions (about 5.0 out of 10). */
  idleFull: 6,
} as const;

/**
 * 3v3 half-court weights, in Hollinger's Game Score structure (hand-tuned, balanced for 3v3
 * possession economics):
 * - Scoring is efficient: a made 2PT nets +1.75 and a 3PT +2.75 (points + 0.25 - 0.50), while
 *   a miss costs -0.50. This rewards primary scorers carrying offensive volume without penalizing
 *   them for normal shot attempts.
 * - Assists (+0.60) are worth ~34% of a made 2PT basket, ensuring playmakers are rewarded for
 *   creating high-percentage looks rather than incentivizing hero-ball.
 * - Rebounding is balanced: DREB (+0.20) rewards securing possessions without letting routine boards
 *   outweigh scoring, while OREB (+0.40) prizes high-leverage second chances.
 * - Defense carries genuine weight: steals (+0.75) and blocks (+0.55) reward high-leverage stops.
 * - Turnovers (-0.80) penalize coughing up possessions.
 * - Missed free throws (-0.25) stay proportional to a 1-point attempt vs a 2/3-point field goal miss (-0.50).
 */
export const WEIGHTS = {
  /** Bonus for a made field goal, on top of its points. */
  fgm: 0.25,
  /** Cost of taking a field goal attempt. */
  fga: 0.50,
  oreb: 0.40,
  dreb: 0.20,
  stl: 0.75,
  tov: 0.80,
  ast: 0.60,
  blk: 0.55,
  defl: 0.25,
  pf: 0.35,
  /** Cost of a missed free throw. */
  ftMiss: 0.25,
};

/** Game-wide numbers a rating is judged against. */
export type GameContext = {
  totalPoints: number;
  maxSec: number;
  target?: number;
  gameType?: "target" | "timed";
  quarterMinutes?: number;
  quarterCount?: number;
};

/** Calculates the equivalent target score for timed quarter games based on total regulation minutes. */
export function timedEffectiveTarget(quarterMinutes = 10, quarterCount = 4): number {
  const totalMins = Math.max(1, quarterMinutes) * Math.max(1, quarterCount);
  // A standard pickup game to 20 takes ~10-12 mins of live clock time.
  // We scale regulation minutes relative to that 10m benchmark (40m = 80 pts equivalent).
  return Math.round((totalMins / 10) * RATING.refTarget);
}

/**
 * Infers the effective target when a target game clearly continued past its scheduled target
 * (for example, started at 20 but kept playing to 30 or 40), while leaving normal game-winning
 * 3-pointers (e.g. 22-19) and win-by-2 deuce finishes (e.g. 24-22) at the configured target.
 */
export function inferEffectiveTarget(
  lines: StatLine[],
  rawTarget?: number,
  winBy?: number,
): number {
  const base = rawTarget && rawTarget > 0 ? rawTarget : RATING.refTarget;
  let scoreA = 0;
  let scoreB = 0;
  for (const l of lines) {
    if (l.team === "A") scoreA += l.pts;
    else if (l.team === "B") scoreB += l.pts;
  }
  const maxTeamScore = Math.max(scoreA, scoreB);
  if (maxTeamScore <= base) return base;

  const lead = Math.abs(scoreA - scoreB);
  // With winBy === 1, a winning shot from below `base` can at most reach `base + 2` (3PT at base - 1).
  if (winBy === 1) {
    return maxTeamScore >= base + 3 ? maxTeamScore : base;
  }
  // With winBy > 1 (or unknown), allow tight deuce finishes (lead <= winBy) up to +20% / +5 pts,
  // but infer a higher target whenever the score jumps past normal overtime or wins by a larger margin.
  const overtimeBuffer = Math.max(5, Math.ceil(base * 0.2));
  const nonDeuceJump = maxTeamScore >= base + 3 && lead > Math.max(2, winBy ?? 2);
  if (maxTeamScore >= base + overtimeBuffer || nonDeuceJump) {
    return maxTeamScore;
  }
  return base;
}

export function gameContext(
  lines: StatLine[],
  targetOrGame?:
    | number
    | {
        target?: number;
        winBy?: number;
        gameType?: "target" | "timed";
        quarterMinutes?: number;
        quarterCount?: number;
      },
  rules?: {
    winBy?: number;
    gameType?: "target" | "timed";
    quarterMinutes?: number;
    quarterCount?: number;
  },
): GameContext {
  const isObj = typeof targetOrGame === "object" && targetOrGame !== null;
  const rawTarget = isObj ? targetOrGame.target : targetOrGame;
  const effectiveRules = isObj ? targetOrGame : rules;

  const isTimed =
    effectiveRules?.gameType === "timed" ||
    (!rawTarget && Boolean(effectiveRules?.quarterMinutes));

  const maxSec = Math.max(0, ...lines.map((l) => l.sec));

  let effectiveTarget: number;
  if (isTimed) {
    effectiveTarget = timedEffectiveTarget(
      effectiveRules?.quarterMinutes,
      effectiveRules?.quarterCount,
    );
  } else if (rawTarget && rawTarget > 0) {
    effectiveTarget = inferEffectiveTarget(lines, rawTarget, effectiveRules?.winBy);
  } else if (maxSec > 600) {
    // If target was omitted or 0 but game lasted longer than 10 mins, estimate equivalent target
    effectiveTarget = inferEffectiveTarget(
      lines,
      Math.max(RATING.refTarget, Math.round((maxSec / 600) * RATING.refTarget)),
      effectiveRules?.winBy,
    );
  } else {
    effectiveTarget = inferEffectiveTarget(lines, RATING.refTarget, effectiveRules?.winBy);
  }

  return {
    totalPoints: lines.reduce((t, l) => t + l.pts, 0),
    maxSec,
    target: effectiveTarget,
    gameType: effectiveRules?.gameType ?? (isTimed ? "timed" : "target"),
    quarterMinutes: effectiveRules?.quarterMinutes,
    quarterCount: effectiveRules?.quarterCount,
  };
}

/** Did this player take part? On the court at any point, or recorded anything. */
export function played(l: StatLine): boolean {
  return (
    l.sec > 0 ||
    l.pts > 0 ||
    l.fga > 0 ||
    l.fta > 0 ||
    l.reb > 0 ||
    l.ast > 0 ||
    l.stl > 0 ||
    l.blk > 0 ||
    l.tov > 0 ||
    l.pf > 0 ||
    (l.tf ?? 0) > 0 ||
    l.defl > 0 ||
    (l.pass ?? 0) > 0
  );
}

/** Anything recorded for this player in the game: a shot, free throw, rebound, assist, steal, block, turnover, foul or deflection. */
export function actions(l: StatLine): number {
  return l.fga + l.fta + l.reb + l.ast + l.stl + l.blk + l.tov + l.pf + (l.tf ?? 0) + l.defl;
}

/**
 * Plays that add value and so excuse a player from the inactivity decay: makes, rebounds,
 * assists, steals, blocks and deflections. Turnovers, fouls and misses are excluded because
 * they cost rating, and a play that costs rating must never earn some back.
 */
export function productivePlays(l: StatLine): number {
  return l.fgm + l.ftm + l.reb + l.ast + l.stl + l.blk + l.defl;
}

/** Raw contribution in "points of impact": Game Score structure with 3v3-calibrated weights, plus deflections. */
export function production(l: StatLine, w: typeof WEIGHTS = WEIGHTS): number {
  return (
    l.pts +
    w.fgm * l.fgm -
    w.fga * l.fga -
    w.ftMiss * (l.fta - l.ftm) +
    w.oreb * l.oreb +
    w.dreb * l.dreb +
    w.stl * l.stl +
    w.ast * l.ast +
    w.blk * l.blk +
    w.defl * l.defl -
    w.pf * (l.pf + (l.tf ?? 0)) -
    w.tov * l.tov
  );
}

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

/**
 * How much to shrink (or grow) raw per-game numbers so a game to any target rates like a game to
 * RATING.refTarget: 1 at the reference target, 0.5 for a game to 40, 2 for a game to 10. An unknown
 * target is treated as the reference.
 */
export function lengthScale(target?: number): number {
  if (!target || target <= 0) return 1;
  return clamp(
    RATING.refTarget / target,
    RATING.minLengthScale,
    RATING.maxLengthScale,
  );
}

/** Fraction of the game this player was on court, measured against the longest-playing player. */
export function shareOfGame(l: StatLine, ctx: GameContext): number {
  return ctx.maxSec > 0 ? clamp(l.sec / ctx.maxSec, 0, 1) : 1;
}

/**
 * One player's rating for one game, or null if they didn't play. `weight` is how much this game
 * counts when averaging several (a short stint counts for less).
 */
export function rateLine(
  l: StatLine,
  ctx: GameContext,
): { rating: number; weight: number } | null {
  if (!played(l)) return null;
  const R = RATING;

  // Expected total points scales dynamically with the game target (default ~38 for a target of 21)
  const expectedTotal =
    ctx.target && ctx.target > 0 ? ctx.target * 1.8 : R.refTotal;
  const minPtsThreshold = Math.max(10, expectedTotal * 0.35);
  const rawPace = clamp(
    expectedTotal / Math.max(ctx.totalPoints, minPtsThreshold),
    0.65,
    1.5,
  );
  // In target-score games, totalPoints < expectedTotal mostly happens when the losing team scores
  // very little in a blowout; damp upward pace scaling so blowouts aren't double-counted.
  const pace =
    ctx.gameType !== "timed" && rawPace > 1
      ? 1 + (rawPace - 1) * R.targetPaceBoost
      : rawPace;

  // Every weight is tuned for a game to refTarget. Longer games scale down linearly (20 / target),
  // while shorter games (e.g. to 11) use sqrt scaling so small-sample hot/cold runs don't over-inflate
  // or crater ratings.
  const rawLength = lengthScale(ctx.target);
  const prodLength =
    rawLength > 1 ? Math.pow(rawLength, R.shortGameExponent) : rawLength;

  const share = shareOfGame(l, ctx);
  const time = Math.pow(Math.max(share, R.minShare), -R.timeExponent);

  // Inactivity decay: penalizes extended court time without constructive plays.
  // Smoothly decays as positive plays accumulate (3 constructive plays in a game to refTarget
  // eliminates it completely; the bar scales with game length, and max penalty shrinks proportionally
  // in shorter games so 1 basket in a quick game to 11 isn't punished like a full 20-point game).
  // Negative plays like fouls or turnovers NEVER reduce the idle penalty (prevents the "phantom foul" cliff).
  const idleScale = Math.min(1, 1 / rawLength);
  const idle =
    l.sec > 0 && ctx.maxSec > 0
      ? -R.idleFull *
        idleScale *
        (Math.max(0, share - R.idleGrace) / (1 - R.idleGrace)) *
        Math.max(0, 1 - (productivePlays(l) * rawLength) / 3)
      : 0;

  // Plus/minus is minute-damped with sqrt(share), scaled down for longer games, and never amplified
  // above 1x or by pace so short-game variance and blowouts don't swing ratings excessively.
  const pmScale = Math.min(1, rawLength);
  const pmImpact = R.plusMinusWeight * l.plusMinus * Math.sqrt(share) * pmScale;

  const impact = production(l) * pace * time * prodLength + pmImpact + idle;
  const rating =
    impact >= 0
      ? R.base + (R.max - R.base) * Math.tanh(impact / R.upScale)
      : R.base - (R.base - R.min) * Math.tanh(-impact / R.downScale);

  // Stint weight for career/season averaging:
  // Brief sub cameos (e.g. 15-30s) scale with their actual floor time rather than locking in at 0.25.
  const stintWeight = ctx.maxSec > 0 ? clamp(share, R.weightFloor, 1.0) : 1.0;

  return {
    rating: clamp(rating, R.min, R.max),
    weight: stintWeight,
  };
}

/** Weighted average of game ratings (e.g. across a week, month or season). */
export function averageRating(sum: number, weight: number): number {
  return weight > 0 ? sum / weight : RATING.base;
}
