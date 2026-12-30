import type { BalancePillars, PlayerAttributeProfile } from "./attributes";
import type { CareerLine } from "./queries";
import { RATING, averageRating } from "./rating";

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

function pillarSpread(
  teams: number[][],
  pillars?: (id: number) => BalancePillars,
): number {
  if (!pillars) return 0;
  const keys = ["shooting", "sizeRim", "creation"] as const;
  let total = 0;
  for (const k of keys) {
    const avgs = teams.map((t) =>
      t.length > 0 ? t.reduce((acc, id) => acc + pillars(id)[k], 0) / t.length : 0,
    );
    total += Math.max(...avgs) - Math.min(...avgs);
  }
  let rolePenalty = 0;
  const roles = ["handler", "wing", "big"] as const;
  const hasAnyRole = teams.some((t) => t.some((id) => pillars(id).role3v3));
  if (hasAnyRole) {
    for (const r of roles) {
      const counts = teams.map((t) =>
        t.reduce((acc, id) => {
          const role = pillars(id).role3v3;
          if (role === r) return acc + 1;
          if (role === "versatile") return acc + 0.35;
          return acc;
        }, 0),
      );
      rolePenalty += Math.max(...counts) - Math.min(...counts);
    }
    rolePenalty /= roles.length;
  }
  return total / keys.length + 0.35 * rolePenalty;
}

/**
 * Splits `ids` into two teams as even in size as possible and as even in strength (and skill
 * pillars when provided) as possible. Among splits within `tolerance` of the best, one is picked
 * at random, so calling it again ("Shuffle") gives a different but still fair result.
 */
export function balanceTeams(
  ids: number[],
  strength: (id: number) => number,
  random: () => number = Math.random,
  tolerance = 0.08,
  pillars?: (id: number) => BalancePillars,
): Split | null {
  const n = ids.length;
  if (n < 2) return null;
  const s = ids.map(strength);
  const sizeA = Math.floor(n / 2);
  const sizeB = n - sizeA;
  const sum = (idx: number[]) => idx.reduce((t, i) => t + s[i], 0);

  let candidates: { idx: number[]; cost: number; gap: number }[] = [];

  if (n <= EXHAUSTIVE_LIMIT) {
    let best = Infinity;
    combos(n, sizeA, (picked) => {
      // Even sizes: fix player 0 on team A so mirror images aren't searched twice.
      if (n % 2 === 0 && !picked.includes(0)) return;
      const inA = new Set(picked);
      const rest = [...Array(n).keys()].filter((i) => !inA.has(i));
      const gap = Math.abs(sum(picked) / sizeA - sum(rest) / sizeB);
      const pGap = pillars
        ? pillarSpread(
            [
              picked.map((i) => ids[i]),
              rest.map((i) => ids[i]),
            ],
            pillars,
          )
        : 0;
      const cost = gap + 0.18 * pGap;
      if (cost < best - 1e-9) {
        best = cost;
        candidates = [];
      }
      if (cost <= best + tolerance) candidates.push({ idx: [...picked], cost, gap });
    });
    candidates = candidates.filter((c) => c.cost <= best + tolerance);
  } else {
    // Too many to search: snake draft strongest to weakest.
    const order = [...Array(n).keys()].sort((a, b) => s[b] - s[a]);
    const a: number[] = [];
    const b: number[] = [];
    order.forEach((i, k) =>
      ((Math.floor(k / 2) + k) % 2 === 0 ? a : b).push(i),
    );
    const gap = Math.abs(sum(a) / a.length - sum(b) / b.length);
    candidates = [{ idx: a, cost: gap, gap }];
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

/**
 * Balances a pool of players into 2, 3, or 4 teams as evenly as possible.
 * Uses simulated annealing / snake distribution + local swaps to minimize maximum strength gap.
 */
export function balanceMultiTeams(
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
      mode: "balanced",
    };
  }

  // Sort descending by strength
  const sorted = [...ids].sort((a, b) => strength(b) - strength(a));

  // Initial snake draft assignment
  const teams: number[][] = Array.from({ length: k }, () => []);
  for (let i = 0; i < sorted.length; i++) {
    const round = Math.floor(i / k);
    const pos = round % 2 === 0 ? i % k : k - 1 - (i % k);
    teams[pos].push(sorted[i]);
  }

  const teamAvg = (t: number[]) =>
    t.length > 0 ? t.reduce((sum, id) => sum + strength(id), 0) / t.length : 0;

  const spreadCost = () => {
    const strengthGap =
      Math.max(...teams.map(teamAvg)) - Math.min(...teams.map(teamAvg));
    return strengthGap + 0.18 * pillarSpread(teams, pillars);
  };

  // Local optimization: try swapping pairs of players between teams to minimize strength + pillar gap
  let bestSpread = spreadCost();

  // Run up to 60 random swap iterations for fairness and variety
  for (let iter = 0; iter < 60; iter++) {
    const t1 = Math.floor(random() * k);
    let t2 = Math.floor(random() * k);
    if (t1 === t2) t2 = (t1 + 1) % k;

    if (teams[t1].length === 0 || teams[t2].length === 0) continue;

    const idx1 = Math.floor(random() * teams[t1].length);
    const idx2 = Math.floor(random() * teams[t2].length);

    // Swap
    const temp = teams[t1][idx1];
    teams[t1][idx1] = teams[t2][idx2];
    teams[t2][idx2] = temp;

    const newSpread = spreadCost();
    if (newSpread <= bestSpread + 0.04) {
      bestSpread = newSpread;
    } else {
      // Revert swap
      const revert = teams[t1][idx1];
      teams[t1][idx1] = teams[t2][idx2];
      teams[t2][idx2] = revert;
    }
  }

  // Calculate synergy for each squad if pairSynergy function provided
  const squads: TeamSquad[] = teams.map((playerList, idx) => {
    const sortedSquad = [...playerList].sort((a, b) => strength(b) - strength(a));
    const avg = teamAvg(sortedSquad);
    let synergy = 0;
    if (pairSynergy && sortedSquad.length >= 2) {
      let pairsCount = 0;
      let totalSyn = 0;
      for (let i = 0; i < sortedSquad.length; i++) {
        for (let j = i + 1; j < sortedSquad.length; j++) {
          totalSyn += pairSynergy(sortedSquad[i], sortedSquad[j]);
          pairsCount++;
        }
      }
      synergy = pairsCount > 0 ? totalSyn / pairsCount : 0;
    }

    const conf = SQUAD_COLORS[idx % SQUAD_COLORS.length];
    return {
      id: `team-${idx + 1}`,
      name: conf.name,
      color: conf.color,
      playerIds: sortedSquad,
      avgStrength: avg,
      synergyScore: synergy,
    };
  });

  const maxGap = Math.max(...squads.map((s) => s.avgStrength)) - Math.min(...squads.map((s) => s.avgStrength));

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

  const teamAvg = (t: number[]) =>
    t.length > 0 ? t.reduce((sum, id) => sum + strength(id), 0) / t.length : 0;

  const squads: TeamSquad[] = teams.map((playerList, idx) => {
    const avg = teamAvg(playerList);
    let synergy = 0;
    if (pairSynergy && playerList.length >= 2) {
      let pairsCount = 0;
      let totalSyn = 0;
      for (let i = 0; i < playerList.length; i++) {
        for (let j = i + 1; j < playerList.length; j++) {
          totalSyn += pairSynergy(playerList[i], playerList[j]);
          pairsCount++;
        }
      }
      synergy = pairsCount > 0 ? totalSyn / pairsCount : 0;
    }

    const conf = SQUAD_COLORS[idx % SQUAD_COLORS.length];
    return {
      id: `team-${idx + 1}`,
      name: conf.name,
      color: conf.color,
      playerIds: playerList,
      avgStrength: avg,
      synergyScore: synergy,
    };
  });

  const maxGap =
    Math.max(...squads.map((s) => s.avgStrength)) -
    Math.min(...squads.map((s) => s.avgStrength));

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


