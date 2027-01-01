import { sessionDayKey, type BalancePillars, type PlayerAttributeProfile, type Role3v3 } from "./attributes";
import type { CareerLine, Game } from "./queries";
import { RATING, averageRating, played } from "./rating";

// Fair-teams suggestion. Each player gets a blended "strength" number (combining game history
// with physical/skill attributes), plus multi-axis pillars (shooting, size/rim, creation/quickness),
// then we search for the split of the chosen players into balanced teams.

/** Games' worth of "average player" each person starts with when no scouting profile is available. */
const PRIOR_GAMES = 3;
/** Lighter rating prior when scouting profiles already anchor low-GP players. */
const SCOUT_RATING_PRIOR = 2;
/** Win-rate prior so 1-game luck (1-0 or 0-1) doesn't swing strength above established players. */
const SCOUT_WIN_PRIOR = 6;
/** Games at which box-score performance reaches half of its max 82% share next to scouting attributes. */
const SCOUT_BLEND_GAMES = 4;
/** How much win rate counts next to rating (rating points, out of 10, per 100% win rate swing). */
const WIN_WEIGHT = 1.2;

/**
 * Computes each player's balancing strength.
 * When `profiles` are provided, blends actual game rating + win rate with the player's physical
 * & skill scouting profile (centered on league meanRating so RTG and STR stay on the same scale,
 * blending up to 82% game performance / 18% scouting for veterans).
 */
export function playerStrengths(
  career: CareerLine[],
  profiles?: Map<number, PlayerAttributeProfile>,
  fatigueByPlayer?: Map<number, number>,
): Map<number, number> {
  const played = career.filter((c) => c.gp > 0);
  const ratings = played.map((c) => averageRating(c.ratingSum, c.ratingW));
  const meanRating = ratings.length
    ? ratings.reduce((a, b) => a + b, 0) / ratings.length
    : RATING.base;

  const rPrior = profiles ? SCOUT_RATING_PRIOR : PRIOR_GAMES;
  const wPrior = profiles ? SCOUT_WIN_PRIOR : PRIOR_GAMES;
  const winWeight = profiles ? WIN_WEIGHT : 2;
  const out = new Map<number, number>();
  for (const c of career) {
    const rating = c.gp > 0 ? averageRating(c.ratingSum, c.ratingW) : meanRating;
    const shrunkRating =
      (c.gp * rating + rPrior * meanRating) / (c.gp + rPrior);
    const decided = c.wins + c.losses;
    const shrunkWin = (c.wins + wPrior * 0.5) / (decided + wPrior);
    const perfStrength = shrunkRating + winWeight * (shrunkWin - 0.5);

    const fatigue = fatigueByPlayer?.get(c.playerId) ?? 0;
    const profile = profiles?.get(c.playerId);
    if (!profile) {
      out.set(c.playerId, perfStrength - fatigue);
      continue;
    }
    const scoutCentered =
      meanRating + (profile.scoutingScore - RATING.base) * 0.75;
    const perfWeight =
      c.gp > 0 ? (c.gp / (c.gp + SCOUT_BLEND_GAMES)) * 0.82 : 0;
    out.set(
      c.playerId,
      perfWeight * perfStrength + (1 - perfWeight) * scoutCentered - fatigue,
    );
  }
  return out;
}

export type Split = {
  A: number[];
  B: number[];
  /** Average strength of each team. */
  avgA: number;
  avgB: number;
  /** Absolute gap between the team averages. */
  gap: number;
};

export function fairness(gap: number): "Very even" | "Even" | "Lopsided" {
  return gap < 0.12 ? "Very even" : gap < 0.35 ? "Even" : "Lopsided";
}

const EXHAUSTIVE_LIMIT = 16;

function combos(n: number, k: number, visit: (picked: number[]) => void) {
  const picked: number[] = [];
  const rec = (start: number) => {
    if (picked.length === k) return visit(picked);
    for (let i = start; i <= n - (k - picked.length); i++) {
      picked.push(i);
      rec(i + 1);
      picked.pop();
    }
  };
  rec(0);
}

/** Canonical order-independent key for a pair of players. */
export function pairKey(id1: number, id2: number): string {
  return id1 < id2 ? `${id1}-${id2}` : `${id2}-${id1}`;
}

/**
 * Counts recent teammate pairings from finished games so fair-team balancing can rotate
 * who plays together. Same-day games add 1.0 per game together; the 10 most recent prior
 * games add a gentle recency-decayed weight (up to 0.35).
 */
export function recentTeammateCounts(
  games: Game[],
  nowMs: number,
  timeZone = "UTC",
): Record<string, number> {
  const today = sessionDayKey(nowMs, timeZone);
  const finals = games
    .filter((g) => g.status === "final")
    .sort((a, b) => b.startMs - a.startMs);

  const counts: Record<string, number> = {};
  let priorIdx = 0;

  for (const g of finals) {
    const isToday = sessionDayKey(g.startMs, timeZone) === today;
    let weight: number;
    if (isToday) {
      weight = 1.0;
    } else if (priorIdx < 10) {
      weight = 0.35 * (1 - priorIdx / 10);
      priorIdx++;
    } else {
      break;
    }

    const byTeam = new Map<string, number[]>();
    for (const l of g.lines) {
      if (!played(l)) continue;
      let list = byTeam.get(l.team);
      if (!list) {
        list = [];
        byTeam.set(l.team, list);
      }
      list.push(l.playerId);
    }

    for (const teamIds of byTeam.values()) {
      for (let i = 0; i < teamIds.length; i++) {
        for (let j = i + 1; j < teamIds.length; j++) {
          const k = pairKey(teamIds[i], teamIds[j]);
          counts[k] = (counts[k] ?? 0) + weight;
        }
      }
    }
  }

  return counts;
}

/**
 * Returns a new repeat-count map with every teammate pair in `teams` incremented by `weight`.
 * Used by interactive team builders so repeated "Re-Balance" clicks avoid repeating teammates.
 */
export function recordTeammatePairs(
  prev: Record<string, number>,
  teams: number[][],
  weight = 1,
): Record<string, number> {
  const next = { ...prev };
  for (const t of teams) {
    for (let i = 0; i < t.length; i++) {
      for (let j = i + 1; j < t.length; j++) {
        const k = pairKey(t[i], t[j]);
        next[k] = (next[k] ?? 0) + weight;
      }
    }
  }
  return next;
}

/** Weights controlling how strongly each balance dimension affects split cost. */
const BALANCE_WEIGHTS = {
  /** Primary team-average strength gap. */
  strength: 1.0,
  /** Slot-by-slot strength spread (prevents stacking stars vs flat rosters). */
  slotStack: 0.08,
  /** Physical average height gap (normalized by 10 cm). */
  height: 0.25,
  /** Physical average weight gap (normalized by 12 kg). */
  weight: 0.18,
  /** Total count spread across HDL, WNG, BIG (2v0 stack = 2 -> +0.28 cost). */
  role: 0.14,
  /** Average gap across shooting, sizeRim, and creation pillars. */
  skillPillar: 0.08,
  /** Team average pair-synergy gap (0..100 scale, so 50% gap = +0.075). */
  synergy: 0.0015,
  /** Average teammate repeat score (rotates teammates while preserving fairness). */
  repeat: 0.22,
} as const;

const HEIGHT_SCALE_CM = 10;
const WEIGHT_SCALE_KG = 12;
const CORE_ROLES = ["handler", "wing", "big"] as const;

function spread(values: number[]): number {
  if (values.length < 2) return 0;
  return Math.max(...values) - Math.min(...values);
}

function teamAvgSynergy(
  playerList: number[],
  pairSynergy?: (id1: number, id2: number) => number,
): number {
  if (!pairSynergy || playerList.length < 2) return 0;
  let pairsCount = 0;
  let totalSyn = 0;
  for (let i = 0; i < playerList.length; i++) {
    for (let j = i + 1; j < playerList.length; j++) {
      totalSyn += pairSynergy(playerList[i], playerList[j]);
      pairsCount++;
    }
  }
  return pairsCount > 0 ? totalSyn / pairsCount : 0;
}

function teamPhysicalStats(
  playerIds: number[],
  pillars?: (id: number) => BalancePillars,
): {
  avgHeightCm: number | null;
  avgWeightKg: number | null;
  roleCounts: Record<Role3v3, number>;
} {
  const roleCounts: Record<Role3v3, number> = {
    handler: 0,
    wing: 0,
    big: 0,
    versatile: 0,
  };
  if (!pillars) {
    return { avgHeightCm: null, avgWeightKg: null, roleCounts };
  }
  let hSum = 0;
  let hCount = 0;
  let wSum = 0;
  let wCount = 0;
  for (const id of playerIds) {
    const p = pillars(id);
    if (p.heightCm != null && Number.isFinite(p.heightCm) && p.heightCm > 0) {
      hSum += p.heightCm;
      hCount++;
    }
    if (p.weightKg != null && Number.isFinite(p.weightKg) && p.weightKg > 0) {
      wSum += p.weightKg;
      wCount++;
    }
    if (p.role3v3) roleCounts[p.role3v3]++;
  }
  return {
    avgHeightCm: hCount > 0 ? hSum / hCount : null,
    avgWeightKg: wCount > 0 ? wSum / wCount : null,
    roleCounts,
  };
}

/**
 * Computes total imbalance cost across strength, star-stacking, height, weight,
 * 3v3 roles (HDL/WNG/BIG), skill pillars, optional pair synergy, and optional
 * teammate repeat penalties (to rotate who plays together). Lower is fairer/fresher.
 */
function splitCost(
  teams: number[][],
  strength: (id: number) => number,
  pillars?: (id: number) => BalancePillars,
  pairSynergy?: (id1: number, id2: number) => number,
  teammateRepeats?: (id1: number, id2: number) => number,
): { cost: number; strengthGap: number } {
  const teamAvgs = teams.map((t) =>
    t.length > 0 ? t.reduce((acc, id) => acc + strength(id), 0) / t.length : 0,
  );
  const strengthGap = spread(teamAvgs);

  // Slot-by-slot strength spread (prevents stacking #1 + #2 against a flat team).
  const minLen = Math.min(...teams.map((t) => t.length));
  let slotStackGap = 0;
  if (minLen > 0) {
    const sortedStrengths = teams.map((t) => t.map(strength).sort((a, b) => b - a));
    for (let s = 0; s < minLen; s++) {
      slotStackGap += spread(sortedStrengths.map((arr) => arr[s]));
    }
    slotStackGap /= minLen;
  }

  let heightGap = 0;
  let weightGap = 0;
  let roleSpread = 0;
  let skillGap = 0;

  if (pillars) {
    const allIds = teams.flat();

    // Impute missing height/weight with the pool mean so unset profiles don't distort balance.
    const validHeights: number[] = [];
    const validWeights: number[] = [];
    for (const id of allIds) {
      const p = pillars(id);
      if (p.heightCm != null && Number.isFinite(p.heightCm) && p.heightCm > 0) {
        validHeights.push(p.heightCm);
      }
      if (p.weightKg != null && Number.isFinite(p.weightKg) && p.weightKg > 0) {
        validWeights.push(p.weightKg);
      }
    }

    if (validHeights.length >= 2) {
      const meanH = validHeights.reduce((a, b) => a + b, 0) / validHeights.length;
      const hAvgs = teams.map((t) =>
        t.length > 0
          ? t.reduce((acc, id) => {
              const h = pillars(id).heightCm;
              return acc + (h != null && Number.isFinite(h) && h > 0 ? h : meanH);
            }, 0) / t.length
          : meanH,
      );
      heightGap = spread(hAvgs) / HEIGHT_SCALE_CM;
    }

    if (validWeights.length >= 2) {
      const meanW = validWeights.reduce((a, b) => a + b, 0) / validWeights.length;
      const wAvgs = teams.map((t) =>
        t.length > 0
          ? t.reduce((acc, id) => {
              const w = pillars(id).weightKg;
              return acc + (w != null && Number.isFinite(w) && w > 0 ? w : meanW);
            }, 0) / t.length
          : meanW,
      );
      weightGap = spread(wAvgs) / WEIGHT_SCALE_KG;
    }

    const keys = ["shooting", "sizeRim", "creation"] as const;
    for (const k of keys) {
      const avgs = teams.map((t) =>
        t.length > 0 ? t.reduce((acc, id) => acc + pillars(id)[k], 0) / t.length : 0,
      );
      skillGap += spread(avgs);
    }
    skillGap /= keys.length;

    const hasAnyRole = allIds.some((id) => pillars(id).role3v3);
    if (hasAnyRole) {
      for (const r of CORE_ROLES) {
        const counts = teams.map((t) =>
          t.reduce((acc, id) => {
            const role = pillars(id).role3v3;
            if (role === r) return acc + 1;
            if (role === "versatile") return acc + 0.35;
            return acc;
          }, 0),
        );
        roleSpread += spread(counts);
      }
    }
  }

  const synergyGap = pairSynergy
    ? spread(teams.map((t) => teamAvgSynergy(t, pairSynergy)))
    : 0;

  let repeatAvg = 0;
  if (teammateRepeats) {
    let repeatSum = 0;
    let repeatPairs = 0;
    for (const t of teams) {
      for (let i = 0; i < t.length; i++) {
        for (let j = i + 1; j < t.length; j++) {
          repeatSum += Math.max(0, teammateRepeats(t[i], t[j]));
          repeatPairs++;
        }
      }
    }
    repeatAvg = repeatPairs > 0 ? repeatSum / repeatPairs : 0;
  }

  const cost =
    BALANCE_WEIGHTS.strength * strengthGap +
    BALANCE_WEIGHTS.slotStack * slotStackGap +
    BALANCE_WEIGHTS.height * heightGap +
    BALANCE_WEIGHTS.weight * weightGap +
    BALANCE_WEIGHTS.role * roleSpread +
    BALANCE_WEIGHTS.skillPillar * skillGap +
    BALANCE_WEIGHTS.synergy * synergyGap +
    BALANCE_WEIGHTS.repeat * repeatAvg;

  return { cost, strengthGap };
}

/**
 * Deterministic steepest-descent pairwise swap polish: repeatedly applies the single
 * cross-team swap that most reduces `splitCost` until reaching a local minimum.
 */
function polishTeamsBySwaps(
  teams: number[][],
  strength: (id: number) => number,
  pillars?: (id: number) => BalancePillars,
  pairSynergy?: (id1: number, id2: number) => number,
  teammateRepeats?: (id1: number, id2: number) => number,
  maxPasses = 25,
): number {
  let currentCost = splitCost(teams, strength, pillars, pairSynergy, teammateRepeats).cost;
  const k = teams.length;

  for (let pass = 0; pass < maxPasses; pass++) {
    let bestDelta = -1e-9;
    let bestSwap: [number, number, number, number] | null = null;

    for (let t1 = 0; t1 < k; t1++) {
      for (let t2 = t1 + 1; t2 < k; t2++) {
        for (let i = 0; i < teams[t1].length; i++) {
          for (let j = 0; j < teams[t2].length; j++) {
            const tmp = teams[t1][i];
            teams[t1][i] = teams[t2][j];
            teams[t2][j] = tmp;

            const candidateCost = splitCost(
              teams,
              strength,
              pillars,
              pairSynergy,
              teammateRepeats,
            ).cost;
            const delta = candidateCost - currentCost;
            if (delta < bestDelta) {
              bestDelta = delta;
              bestSwap = [t1, i, t2, j];
            }

            // Revert
            teams[t2][j] = teams[t1][i];
            teams[t1][i] = tmp;
          }
        }
      }
    }

    if (!bestSwap) break;
    const [t1, i, t2, j] = bestSwap;
    const tmp = teams[t1][i];
    teams[t1][i] = teams[t2][j];
    teams[t2][j] = tmp;
    currentCost += bestDelta;
  }

  return currentCost;
}

/**
 * Splits `ids` into two teams as even in size as possible and as even in strength, height,
 * weight, 3v3 role (HDL/WNG/BIG), skill pillars, optional pair synergy, and teammate variety
 * as possible. Among splits within `tolerance` of the best, one is picked at random, so calling
 * it again ("Shuffle") gives a different but still fair result.
 */
export function balanceTeams(
  ids: number[],
  strength: (id: number) => number,
  random: () => number = Math.random,
  tolerance = 0.08,
  pillars?: (id: number) => BalancePillars,
  pairSynergy?: (id1: number, id2: number) => number,
  teammateRepeats?: (id1: number, id2: number) => number,
): Split | null {
  const n = ids.length;
  if (n < 2) return null;
  const sizeA = Math.floor(n / 2);

  let candidates: { idx: number[]; cost: number; gap: number }[] = [];

  if (n <= EXHAUSTIVE_LIMIT) {
    let best = Infinity;
    combos(n, sizeA, (picked) => {
      // Even sizes: fix player 0 on team A so mirror images aren't searched twice.
      if (n % 2 === 0 && !picked.includes(0)) return;
      const inA = new Set(picked);
      const teamAIds = picked.map((i) => ids[i]);
      const teamBIds = ids.filter((_, i) => !inA.has(i));
      const { cost, strengthGap } = splitCost(
        [teamAIds, teamBIds],
        strength,
        pillars,
        pairSynergy,
        teammateRepeats,
      );
      if (cost < best - 1e-9) {
        best = cost;
        candidates = [];
      }
      if (cost <= best + tolerance) {
        candidates.push({ idx: [...picked], cost, gap: strengthGap });
      }
    });
    candidates = candidates.filter((c) => c.cost <= best + tolerance);
  } else {
    // Too many for exhaustive search: multi-start snake draft + steepest-descent swap polish.
    let best = Infinity;
    const restarts = 8;
    const results: { teamA: number[]; cost: number; gap: number }[] = [];
    for (let r = 0; r < restarts; r++) {
      const jitter = r === 0 ? 0 : 0.35;
      const order = [...ids].sort(
        (a, b) =>
          strength(b) + (random() - 0.5) * jitter - (strength(a) + (random() - 0.5) * jitter),
      );
      const tA: number[] = [];
      const tB: number[] = [];
      order.forEach((id, k) =>
        ((Math.floor(k / 2) + k) % 2 === 0 ? tA : tB).push(id),
      );
      polishTeamsBySwaps([tA, tB], strength, pillars, pairSynergy, teammateRepeats);
      const { cost, strengthGap } = splitCost(
        [tA, tB],
        strength,
        pillars,
        pairSynergy,
        teammateRepeats,
      );
      if (cost < best) best = cost;
      results.push({ teamA: tA, cost, gap: strengthGap });
    }
    const idToIdx = new Map(ids.map((id, i) => [id, i]));
    candidates = results
      .filter((r) => r.cost <= best + tolerance)
      .map((r) => ({
        idx: r.teamA.map((id) => idToIdx.get(id)!),
        cost: r.cost,
        gap: r.gap,
      }));
  }

  const pick = candidates[Math.floor(random() * candidates.length)];
  const inA = new Set(pick.idx);
  let A = pick.idx.map((i) => ids[i]);
  let B = ids.filter((_, i) => !inA.has(i));
  // Random sides so the smaller team (odd counts) isn't always Team A.
  if (random() < 0.5) [A, B] = [B, A];

  const avg = (list: number[]) =>
    list.reduce((t, id) => t + strength(id), 0) / list.length;
  const byStrength = (x: number, y: number) => strength(y) - strength(x);
  A = A.sort(byStrength);
  B = B.sort(byStrength);
  return { A, B, avgA: avg(A), avgB: avg(B), gap: Math.abs(avg(A) - avg(B)) };
}

export type RandomMatchupFlavor =
  | "Coin Flip"
  | "Dead Heat"
  | "Wildcard"
  | "Trap Game"
  | "David vs Goliath";

export type RandomSplit = {
  A: number[];
  B: number[];
  avgA: number;
  avgB: number;
  gap: number;
  matchupFlavor: RandomMatchupFlavor;
  commentary: string;
};

/** Fisher-Yates array shuffle */
export function shuffleArray<T>(array: T[], random: () => number = Math.random): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Randomly arranges the selected player pool into Team A and Team B.
 * Internal player order within each team is also shuffled so starter vs bench
 * designation is completely random, creating an unpredictable, fun streetball run.
 */
export function randomizeTeams(
  ids: number[],
  strength: (id: number) => number,
  random: () => number = Math.random,
): RandomSplit | null {
  const n = ids.length;
  if (n < 2) return null;

  const shuffled = shuffleArray(ids, random);
  const sizeA = Math.floor(n / 2);
  let A = shuffled.slice(0, sizeA);
  let B = shuffled.slice(sizeA);

  // Random side allocation if odd counts
  if (random() < 0.5) {
    [A, B] = [B, A];
  }

  const avg = (list: number[]) =>
    list.length > 0
      ? list.reduce((t, id) => t + strength(id), 0) / list.length
      : 0;

  const avgA = avg(A);
  const avgB = avg(B);
  const gap = Math.abs(avgA - avgB);

  let matchupFlavor: RandomMatchupFlavor;
  let commentaryList: string[];

  if (gap < 0.15) {
    matchupFlavor = "Coin Flip";
    commentaryList = [
      "Pure serendipity! The roll produced a dead heat.",
      "The basketball gods smiled — 50/50 toss-up!",
      "Accidental perfection: zero excuses on either bench.",
      "Dead heat! It’s anyone’s court today.",
    ];
  } else if (gap < 0.40) {
    matchupFlavor = "Dead Heat";
    commentaryList = [
      "Competitive roll! Good balance with room for an x-factor hero.",
      "Streetball roulette delivered two hard-nosed squads.",
      "Tight spread! Possession economics will decide this run.",
      "Well-matched squads with contrasting play styles.",
    ];
  } else if (gap < 0.80) {
    matchupFlavor = "Wildcard";
    const favored = avgA > avgB ? "Team A" : "Team B";
    commentaryList = [
      `Spicy mismatch! ${favored} holds the edge, but underdogs love a scrap.`,
      "Trap game alert! Paper favorites often fall on the blacktop.",
      "Chaos ball! Momentum swings are going to be wild.",
      "High-variance matchup: clutch shots will write this story.",
    ];
  } else {
    matchupFlavor = "David vs Goliath";
    const dog = avgA > avgB ? "Team B" : "Team A";
    commentaryList = [
      `David vs. Goliath! If ${dog} pulls this off, it's court legend forever.`,
      "Massive upset potential! Underdog squad has nothing to lose.",
      "Pure streetball anarchy! Grab your popcorn.",
      "Heavyweight tilt: time for the underdogs to play spoiler.",
    ];
  }

  const commentary =
    commentaryList[Math.floor(random() * commentaryList.length)];

  return {
    A,
    B,
    avgA,
    avgB,
    gap,
    matchupFlavor,
    commentary,
  };
}

export type TeamSquad = {
  id: string;
  name: string;
  color: string;
  playerIds: number[];
  avgStrength: number;
  synergyScore: number;
  avgHeightCm?: number | null;
  avgWeightKg?: number | null;
  roleCounts?: Record<Role3v3, number>;
};

export type MultiTeamResult = {
  teams: TeamSquad[];
  maxGap: number;
  fairness: "Very even" | "Even" | "Lopsided";
  mode?: "balanced" | "random";
  matchupFlavor?: RandomMatchupFlavor;
  commentary?: string;
};

export const SQUAD_COLORS = [
  { name: "Team Gold", color: "bg-amber-500/20 text-amber-700 border-amber-300" },
  { name: "Team Black", color: "bg-zinc-800 text-white border-zinc-700" },
  { name: "Team Blue", color: "bg-blue-500/20 text-blue-700 border-blue-300" },
  { name: "Team Red", color: "bg-rose-500/20 text-rose-700 border-rose-300" },
];

function buildSquads(
  teams: number[][],
  strength: (id: number) => number,
  sortByStrength: boolean,
  pairSynergy?: (id1: number, id2: number) => number,
  pillars?: (id: number) => BalancePillars,
): TeamSquad[] {
  const teamAvg = (t: number[]) =>
    t.length > 0 ? t.reduce((sum, id) => sum + strength(id), 0) / t.length : 0;

  return teams.map((playerList, idx) => {
    const ordered = sortByStrength
      ? [...playerList].sort((a, b) => strength(b) - strength(a))
      : [...playerList];
    const avg = teamAvg(ordered);
    const synergy = teamAvgSynergy(ordered, pairSynergy);
    const physical = teamPhysicalStats(ordered, pillars);

    const conf = SQUAD_COLORS[idx % SQUAD_COLORS.length];
    return {
      id: `team-${idx + 1}`,
      name: conf.name,
      color: conf.color,
      playerIds: ordered,
      avgStrength: avg,
      synergyScore: synergy,
      avgHeightCm: physical.avgHeightCm,
      avgWeightKg: physical.avgWeightKg,
      roleCounts: physical.roleCounts,
    };
  });
}

/**
 * Balances a pool of players into 2, 3, or 4 teams across strength, height, weight,
 * 3v3 roles (HDL/WNG/BIG), skill pillars, and optional pair synergy.
 * - For 2 teams (<= 16 players), delegates to the exact exhaustive `balanceTeams` solver.
 * - For 3-4 teams, runs multi-start snake drafts + steepest-descent pairwise swaps,
 *   tracking the true global best and choosing randomly among near-optimal splits within `tolerance`.
 */
export function balanceMultiTeams(
  ids: number[],
  numTeams: number,
  strength: (id: number) => number,
  pairSynergy?: (id1: number, id2: number) => number,
  random: () => number = Math.random,
  pillars?: (id: number) => BalancePillars,
  tolerance = 0.08,
  teammateRepeats?: (id1: number, id2: number) => number,
): MultiTeamResult {
  const k = Math.max(2, Math.min(4, numTeams));
  const n = ids.length;
  if (n < k) {
    return {
      teams: [],
      maxGap: 0,
      fairness: "Very even",
      mode: "balanced",
    };
  }

  let chosenTeams: number[][];

  if (k === 2) {
    const split = balanceTeams(
      ids,
      strength,
      random,
      tolerance,
      pillars,
      pairSynergy,
      teammateRepeats,
    );
    if (!split) {
      return {
        teams: [],
        maxGap: 0,
        fairness: "Very even",
        mode: "balanced",
      };
    }
    chosenTeams = [split.A, split.B];
  } else {
    const restarts = 24;
    let bestCost = Infinity;
    const optima: { teams: number[][]; cost: number }[] = [];

    for (let r = 0; r < restarts; r++) {
      // Mix pure snake draft, jittered snake drafts, and full shuffles so we escape
      // local minima and discover distinct fair rotations when avoiding repeat teammates.
      const order =
        r === 0
          ? [...ids].sort((a, b) => strength(b) - strength(a))
          : r % 2 === 0
            ? shuffleArray(ids, random)
            : [...ids].sort(
                (a, b) =>
                  strength(b) +
                  (random() - 0.5) * 0.6 -
                  (strength(a) + (random() - 0.5) * 0.6),
              );

      const teams: number[][] = Array.from({ length: k }, () => []);
      for (let i = 0; i < order.length; i++) {
        const round = Math.floor(i / k);
        const pos = round % 2 === 0 ? i % k : k - 1 - (i % k);
        teams[pos].push(order[i]);
      }

      const cost = polishTeamsBySwaps(
        teams,
        strength,
        pillars,
        pairSynergy,
        teammateRepeats,
      );
      if (cost < bestCost - 1e-9) bestCost = cost;
      optima.push({ teams, cost });
    }

    const good = optima.filter((o) => o.cost <= bestCost + tolerance);
    chosenTeams = good[Math.floor(random() * good.length)].teams;
    // Shuffle team color/slot labels so Team Gold isn't always the same anchor group.
    chosenTeams = shuffleArray(chosenTeams, random);
  }

  const squads = buildSquads(chosenTeams, strength, true, pairSynergy, pillars);
  const maxGap = spread(squads.map((s) => s.avgStrength));

  return {
    teams: squads,
    maxGap,
    fairness: fairness(maxGap),
    mode: "balanced",
  };
}

/**
 * Randomly arranges the selected player pool into 2, 3, or 4 squads.
 * Distributes players evenly across squads with fun streetball commentary and matchup flavors.
 */
export function randomizeMultiTeams(
  ids: number[],
  numTeams: number,
  strength: (id: number) => number,
  pairSynergy?: (id1: number, id2: number) => number,
  random: () => number = Math.random,
  pillars?: (id: number) => BalancePillars,
): MultiTeamResult {
  const k = Math.max(2, Math.min(4, numTeams));
  const n = ids.length;
  if (n < k) {
    return {
      teams: [],
      maxGap: 0,
      fairness: "Very even",
      mode: "random",
      matchupFlavor: "Coin Flip",
      commentary: "Not enough players to form squads.",
    };
  }

  const shuffled = shuffleArray(ids, random);
  const teams: number[][] = Array.from({ length: k }, () => []);

  // Distribute round-robin for equal squad sizes
  for (let i = 0; i < shuffled.length; i++) {
    teams[i % k].push(shuffled[i]);
  }

  const squads = buildSquads(teams, strength, false, pairSynergy, pillars);
  const maxGap = spread(squads.map((s) => s.avgStrength));

  let matchupFlavor: RandomMatchupFlavor;
  let commentaryList: string[];

  if (maxGap < 0.20) {
    matchupFlavor = "Coin Flip";
    commentaryList = [
      "Pure serendipity! All squads rolled out within striking distance.",
      "The basketball gods smiled — wide-open tournament ahead!",
      "Accidental parity: anyone can walk away with the crown.",
    ];
  } else if (maxGap < 0.50) {
    matchupFlavor = "Dead Heat";
    commentaryList = [
      "Competitive draw! Every squad has a puncher's chance.",
      "Streetball roulette delivered high-octane matchups.",
      "Solid mix of firepower across all squads.",
    ];
  } else if (maxGap < 0.90) {
    matchupFlavor = "Wildcard";
    commentaryList = [
      "Spicy chaos! Clear favorites, but underdogs love a bracket buster.",
      "High volatility! One hot shooter could tip the balance.",
      "Wildcard draw! Expect upsets and fiery trash talk.",
    ];
  } else {
    matchupFlavor = "David vs Goliath";
    commentaryList = [
      "David vs. Goliath squads! Chaos mode engaged.",
      "Extreme rating gap — can the underdogs shock the court?",
      "Total streetball madness! Legends will be made.",
    ];
  }

  const commentary =
    commentaryList[Math.floor(random() * commentaryList.length)];

  return {
    teams: squads,
    maxGap,
    fairness: fairness(maxGap),
    mode: "random",
    matchupFlavor,
    commentary,
  };
}


