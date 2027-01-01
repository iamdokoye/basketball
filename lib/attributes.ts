import type { Game, Player } from "./queries";
import { inTimeOrder } from "./clock";
import { gameContext, lengthScale, played, rateLine } from "./rating";
import { zoneRecordsFromGames } from "./shotZones";

export const ATTRIBUTE_KEYS = [
  "longRange",
  "midRange",
  "layups",
  "handles",
  "passing",
  "perimDef",
  "rimDefense",
  "rebounding",
  "speed",
  "agility",
  "jump",
  "stamina",
] as const;

export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];

export type AttributePillarKey =
  | "Scoring"
  | "Playmaking"
  | "Defense & Glass"
  | "Athleticism";

export type PlayerAttributes = Record<AttributeKey, number>;
export type PlayerAttributeOverrides = Partial<Record<AttributeKey, number>>;

export const ROLE_3V3_KEYS = ["handler", "wing", "big", "versatile"] as const;
export type Role3v3 = (typeof ROLE_3V3_KEYS)[number];

export const ROLE_3V3_META: Record<
  Role3v3,
  { label: string; short: string; badgeClass: string; hint: string }
> = {
  handler: {
    label: "Ball Handler",
    short: "HDL",
    badgeClass: "bg-sky-500/15 text-sky-800 ring-sky-500/25",
    hint: "Primary creator who initiates sets, breaks pressure, and feeds cutters",
  },
  wing: {
    label: "Wing / 3&D",
    short: "WNG",
    badgeClass: "bg-amber-500/15 text-amber-800 ring-amber-500/25",
    hint: "Perimeter spacer, off-ball cutter, and point-of-attack defender",
  },
  big: {
    label: "Big / Anchor",
    short: "BIG",
    badgeClass: "bg-emerald-500/15 text-emerald-800 ring-emerald-500/25",
    hint: "Paint finisher, rebounder, screen-setter, and rim protector",
  },
  versatile: {
    label: "Versatile",
    short: "ANY",
    badgeClass: "bg-court-soft/25 text-court-ink ring-court-ink/25",
    hint: "Two-way 3v3 hybrid who fits on-ball, on the wing, or as an anchor",
  },
};

export const ATTRIBUTE_META: Record<
  AttributeKey,
  {
    label: string;
    short: string;
    category: AttributePillarKey;
    hint: string;
  }
> = {
  longRange: {
    label: "Three-Point (3PT)",
    short: "3PT",
    category: "Scoring",
    hint: "3-point accuracy, spacing & deep volume",
  },
  midRange: {
    label: "Mid-Range",
    short: "MID",
    category: "Scoring",
    hint: "Pull-ups, elbow touch & off-dribble shotmaking",
  },
  layups: {
    label: "Finishing",
    short: "FIN",
    category: "Scoring",
    hint: "Rim finishing, floaters & contact efficiency",
  },
  handles: {
    label: "Ball Handling",
    short: "HDL",
    category: "Playmaking",
    hint: "Dribble control, shot creation & ball security",
  },
  passing: {
    label: "Passing & IQ",
    short: "PAS",
    category: "Playmaking",
    hint: "Playmaking vision, assist rate & AST/TOV IQ",
  },
  perimDef: {
    label: "Perimeter Defense",
    short: "DEF",
    category: "Defense & Glass",
    hint: "On-ball containment, steals, deflections & discipline",
  },
  rimDefense: {
    label: "Rim Defense",
    short: "RIM",
    category: "Defense & Glass",
    hint: "Shot blocking, interior contest & length at the rim",
  },
  rebounding: {
    label: "Rebounding",
    short: "REB",
    category: "Defense & Glass",
    hint: "Offensive putbacks & defensive glass control",
  },
  speed: {
    label: "Speed",
    short: "SPD",
    category: "Athleticism",
    hint: "Open-floor burst & transition pace",
  },
  agility: {
    label: "Agility",
    short: "AGL",
    category: "Athleticism",
    hint: "Lateral quickness & change of direction",
  },
  jump: {
    label: "Vertical",
    short: "JMP",
    category: "Athleticism",
    hint: "Vertical leap & high-point contests",
  },
  stamina: {
    label: "Stamina",
    short: "STA",
    category: "Athleticism",
    hint: "Multi-game endurance & late-session resilience",
  },
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

export function feetInchesToCm(feet: number, inches: number): number {
  return Math.round((feet * 12 + inches) * 2.54);
}

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const totalInches = Math.round(cm / 2.54);
  return {
    feet: Math.floor(totalInches / 12),
    inches: totalInches % 12,
  };
}

/**
 * Feet and inches back to cm, keeping `storedCm` when it already reads as the same feet and inches.
 * They can't represent every cm exactly, so saving an untouched 190 cm would otherwise make it 191.
 */
export function feetInchesToCmKeeping(
  feet: number,
  inches: number,
  storedCm: number | null | undefined,
): number {
  if (storedCm) {
    const was = cmToFeetInches(storedCm);
    if (was.feet === feet && was.inches === inches) return storedCm;
  }
  return feetInchesToCm(feet, inches);
}

export function formatHeight(cm: number | null | undefined): string {
  if (!cm || cm <= 0) return "—";
  const { feet, inches } = cmToFeetInches(cm);
  return `${feet}'${inches}" (${cm} cm)`;
}

export function formatHeightShort(cm: number | null | undefined): string {
  if (!cm || cm <= 0) return "—";
  const { feet, inches } = cmToFeetInches(cm);
  return `${feet}'${inches}"`;
}

export function lbsToKg(lbs: number): number {
  return round1(lbs * 0.45359237);
}

export function kgToLbs(kg: number): number {
  return Math.round(kg / 0.45359237);
}

export function formatWeight(kg: number | null | undefined): string {
  if (!kg || kg <= 0) return "—";
  return `${Number(kg.toFixed(1))} kg (${kgToLbs(kg)} lbs)`;
}

/** Validates and normalizes an incoming attribute override map (values 1..10 or null to clear). */
export function cleanAttributesInput(
  raw: unknown,
): PlayerAttributeOverrides | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  const out: PlayerAttributeOverrides = {};
  for (const key of ATTRIBUTE_KEYS) {
    const val =
      src[key] !== undefined
        ? src[key]
        : key === "rimDefense"
          ? src.blocks
          : undefined;
    if (val === null || val === undefined || val === "") continue;
    const num = Number(val);
    if (!Number.isFinite(num)) continue;
    out[key] = round1(clamp(num, 1, 10));
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Parses persisted JSONB attributes cleanly. */
export function parseStoredAttributes(raw: unknown): PlayerAttributeOverrides | null {
  return cleanAttributesInput(raw);
}

/** Validates and normalizes a stored 3v3 role string. */
export function parseRole3v3(raw: unknown): Role3v3 | null {
  if (typeof raw !== "string") return null;
  return (ROLE_3V3_KEYS as readonly string[]).includes(raw) ? (raw as Role3v3) : null;
}

export type BalancePillars = {
  shooting: number;
  sizeRim: number;
  creation: number;
  role3v3?: Role3v3;
  heightCm?: number | null;
  weightKg?: number | null;
};

export type PillarBreakdown = {
  scoring: number;
  playmaking: number;
  defenseGlass: number;
  athleticism: number;
};

export type RoleScores = {
  handler: number;
  wing: number;
  big: number;
};

export type PlayerAttributeProfile = {
  playerId: number;
  /** False until there is a game or a manual rating to go on; role and versatility mean nothing yet. */
  rated: boolean;
  /** Stat-derived 1-10 ratings starting from a 5.0 baseline. */
  derived: PlayerAttributes;
  /** Active 1-10 ratings (stat-derived with manual admin overrides applied). */
  effective: PlayerAttributes;
  /** Manual overrides currently stored for this player. */
  overrides: PlayerAttributeOverrides;
  heightCm: number | null;
  weightKg: number | null;
  /** Explicit wingspan if separately measured; null means same as height. */
  wingspanCm: number | null;
  /** Wingspan used by scouting math (explicit wingspan or height). */
  effectiveWingspanCm: number | null;
  /** Auto-classified 3v3 pickup role from attributes & size. */
  derivedRole3v3: Role3v3;
  /** Active 3v3 role (manual admin override or auto-derived). */
  role3v3: Role3v3;
  role3v3Override: Role3v3 | null;
  /** Composite 1-10 metric measuring multi-role floor, pillar balance, and physical switchability. */
  versatility: number;
  /** Fit scores (1-10) for each specialized 3v3 role. */
  roleScores: RoleScores;
  /** Composite scouting score mapped onto the ~4.0-9.0 rating scale (5.0 attrs -> 6.5). */
  scoutingScore: number;
  /** 4-pillar NBA/FIBA averages (1..10). */
  pillarBreakdown: PillarBreakdown;
  /** Multi-axis pillars + 3v3 role for team balance. */
  pillars: BalancePillars;
};

/**
 * Computes individual 3v3 role fit scores, a 1-10 Versatility metric (multi-role floor,
 * cross-pillar balance, and switchability), and the auto-classified 3v3 role.
 */
export function evaluateRoleAndVersatility(
  effective: PlayerAttributes,
  pillarBreakdown: PillarBreakdown,
  heightCm: number | null,
  weightKg: number | null,
): { derivedRole3v3: Role3v3; versatility: number; roleScores: RoleScores } {
  // Small, gradual nudge for shorter players: size alone must not make someone a handler.
  const shortCreatorBonus = heightCm ? clamp((186 - heightCm) / 12, 0, 1) * 0.15 : 0;
  const tallAnchorBonus = heightCm ? clamp((heightCm - 183) / 10, -0.7, 1.3) * 0.55 : 0;
  const heavyAnchorBonus = weightKg ? clamp((weightKg - 82) / 16, -0.3, 0.85) * 0.45 : 0;

  const handler = clamp(
    effective.handles * 0.55 +
      effective.passing * 0.3 +
      effective.agility * 0.15 +
      shortCreatorBonus,
    1,
    10,
  );
  const wing = clamp(
    effective.longRange * 0.36 +
      effective.perimDef * 0.34 +
      effective.midRange * 0.15 +
      effective.speed * 0.15,
    1,
    10,
  );
  const big = clamp(
    effective.rebounding * 0.38 +
      effective.rimDefense * 0.34 +
      effective.layups * 0.28 +
      tallAnchorBonus +
      heavyAnchorBonus,
    1,
    10,
  );

  const rankedRoles: [Exclude<Role3v3, "versatile">, number][] = [
    ["handler", handler],
    ["wing", wing],
    ["big", big],
  ];
  rankedRoles.sort((a, b) => b[1] - a[1]);
  const [topRole, topVal] = rankedRoles[0];
  const secondVal = rankedRoles[1][1];
  const minVal = rankedRoles[2][1];
  const roleSpread = topVal - minVal;
  const roleFloor = 0.5 * minVal + 0.35 * secondVal + 0.15 * topVal;

  const pillarVals = [
    pillarBreakdown.scoring,
    pillarBreakdown.playmaking,
    pillarBreakdown.defenseGlass,
    pillarBreakdown.athleticism,
  ].sort((a, b) => a - b);
  const avgPillar =
    (pillarVals[0] + pillarVals[1] + pillarVals[2] + pillarVals[3]) / 4;
  const pillarFloor =
    0.45 * pillarVals[0] + 0.3 * pillarVals[1] + 0.25 * avgPillar;

  const baseVersatility = roleFloor * 0.55 + pillarFloor * 0.45;
  // Being balanced only earns credit when the floor is decent. Blend from the low-floor penalty to
  // the full credit so a tiny ratings change can't make versatility jump.
  const lowFloorAdj = clamp(-0.2 - roleSpread * 0.3, -0.6, 0);
  const goodFloorAdj = clamp((0.75 - roleSpread) * 0.65, -0.55, 0.55);
  const floorCredit = clamp((roleFloor - 4.4) / 1.0, 0, 1);
  const balanceAdj = lowFloorAdj + (goodFloorAdj - lowFloorAdj) * floorCredit;
  const switchAdj = heightCm
    ? clamp(0.25 - Math.abs(heightCm - 186) / 24, -0.25, 0.25)
    : 0;
  const versatility = round1(
    clamp(baseVersatility + balanceAdj + switchAdj, 1, 10),
  );

  const isVersatile =
    (versatility >= 5.7 && minVal >= 5.2 && roleSpread <= 0.95) ||
    (versatility >= 5.5 && minVal >= 5.15 && roleSpread <= 0.4);

  return {
    derivedRole3v3: isVersatile ? "versatile" : topRole,
    versatility,
    roleScores: {
      handler: round1(handler),
      wing: round1(wing),
      big: round1(big),
    },
  };
}

/** Derives a player's natural 3v3 half-court role from their 12 attributes and physical profile. */
export function deriveRole3v3(
  effective: PlayerAttributes,
  heightCm: number | null,
  weightKg: number | null,
): Role3v3 {
  const pillarBreakdown: PillarBreakdown = {
    scoring: round1((effective.longRange + effective.midRange + effective.layups) / 3),
    playmaking: round1((effective.handles + effective.passing) / 2),
    defenseGlass: round1((effective.perimDef + effective.rimDefense + effective.rebounding) / 3),
    athleticism: round1((effective.speed + effective.agility + effective.jump + effective.stamina) / 4),
  };
  return evaluateRoleAndVersatility(effective, pillarBreakdown, heightCm, weightKg).derivedRole3v3;
}

const BASELINE = 5.0;
const PRIOR_GAMES = 5;

export function sessionDayKey(ms: number, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(ms));
    const y = parts.find((p) => p.type === "year")?.value ?? "1970";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/**
 * Computes each player's stat-derived attributes (baseline 5.0), merges manual scouting
 * overrides, and derives scouting & team-balance pillar scores.
 */
export function computePlayerAttributeProfiles(
  players: Player[],
  games: Game[],
  timeZone = "UTC",
): Map<number, PlayerAttributeProfile> {
  type Acc = {
    gp: number;
    sW: number;
    fg2m: number;
    fg2a: number;
    fg3m: number;
    fg3a: number;
    ftm: number;
    fta: number;
    sPts: number;
    sFg2m: number;
    sFg3m: number;
    sFta: number;
    sOreb: number;
    sDreb: number;
    sAst: number;
    sPass: number;
    sStl: number;
    sBlk: number;
    sTov: number;
    sPf: number;
    sDefl: number;
    sPm: number;
    liveFga: number;
    unastMake: number;
    days: Set<string>;
    totalSec: number;
    earlyRtgSum: number;
    earlyCount: number;
    lateRtgSum: number;
    lateCount: number;
  };

  const empty = (): Acc => ({
    gp: 0,
    sW: 0,
    fg2m: 0,
    fg2a: 0,
    fg3m: 0,
    fg3a: 0,
    ftm: 0,
    fta: 0,
    sPts: 0,
    sFg2m: 0,
    sFg3m: 0,
    sFta: 0,
    sOreb: 0,
    sDreb: 0,
    sAst: 0,
    sPass: 0,
    sStl: 0,
    sBlk: 0,
    sTov: 0,
    sPf: 0,
    sDefl: 0,
    sPm: 0,
    liveFga: 0,
    unastMake: 0,
    days: new Set<string>(),
    totalSec: 0,
    earlyRtgSum: 0,
    earlyCount: 0,
    lateRtgSum: 0,
    lateCount: 0,
  });

  const accById = new Map<number, Acc>(players.map((p) => [p.id, empty()]));

  // Aggregate real court-zone tags (layup, paint, mid-range) when logged.
  const zoneByPlayer = new Map<
    number,
    { paintM: number; paintA: number; midM: number; midA: number }
  >();
  for (const zr of zoneRecordsFromGames(
    games.filter((g) => g.status === "final"),
  )) {
    const z = zoneByPlayer.get(zr.playerId) ?? {
      paintM: 0,
      paintA: 0,
      midM: 0,
      midA: 0,
    };
    if (zr.zone === "layup" || zr.zone === "paint") {
      z.paintA++;
      if (zr.made) z.paintM++;
    } else if (
      zr.zone === "mid_left" ||
      zr.zone === "mid_top" ||
      zr.zone === "mid_right"
    ) {
      z.midA++;
      if (zr.made) z.midM++;
    }
    zoneByPlayer.set(zr.playerId, z);
  }

  // Tagging a spot is optional and gets skipped more on misses than on makes, which would make a
  // player look too accurate. Weigh tagged misses up to match, and ignore the tags altogether
  // while misses are tagged less than half as often as makes.
  const fairZones = (
    z: { paintM: number; paintA: number; midM: number; midA: number } | undefined,
    a: Acc,
  ) => {
    if (!z) return undefined;
    const makes = z.paintM + z.midM;
    const misses = z.paintA + z.midA - makes;
    const makeRate = a.fg2m > 0 ? makes / a.fg2m : 0;
    const missRate = a.fg2a > a.fg2m ? misses / (a.fg2a - a.fg2m) : 1;
    if (missRate <= 0 || missRate < makeRate / 2) return undefined;
    const w = makeRate > 0 ? makeRate / missRate : 1;
    return {
      paintM: z.paintM,
      paintA: z.paintM + (z.paintA - z.paintM) * w,
      midM: z.midM,
      midA: z.midM + (z.midA - z.midM) * w,
    };
  };

  const dayAppearanceCount = new Map<string, number>();
  const orderedFinal = [...games]
    .filter((g) => g.status === "final")
    .sort((a, b) => a.startMs - b.startMs || a.id - b.id);

  for (const g of orderedFinal) {
    const ctx = gameContext(g.lines, g.target, g);
    const len = lengthScale(ctx.target);
    const dayKey = sessionDayKey(g.startMs, timeZone);

    // Track self-created (unassisted, non-putback) makes vs live FGA from live-scored games.
    if (!g.estimatedOrder) {
      const evs = inTimeOrder(g.events);
      const astGrps = new Set(
        evs.filter((e) => e.type === "AST").map((e) => e.grp),
      );
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i];
        if (!e.playerId) continue;
        const pa = accById.get(e.playerId);
        if (!pa) continue;
        if (e.type === "MAKE2" || e.type === "MAKE3") {
          pa.liveFga++;
          if (!astGrps.has(e.grp)) {
            const prev = evs[i - 1];
            const isPutback =
              e.type === "MAKE2" &&
              prev &&
              prev.type === "OREB" &&
              prev.playerId === e.playerId &&
              e.at - prev.at <= 8000;
            if (!isPutback) pa.unastMake++;
          }
        } else if (e.type === "MISS2" || e.type === "MISS3") {
          pa.liveFga++;
        }
      }
    }

    for (const l of g.lines) {
      if (!played(l)) continue;
      const a = accById.get(l.playerId);
      if (!a) continue;
      const share = ctx.maxSec > 0 ? Math.min(1, l.sec / ctx.maxSec) : 1;
      // Stats below are already scaled by `len` to a standard game, so the games they are divided
      // by count floor time only. Scaling this too would count game length twice.
      const eqG = share;
      a.gp++;
      a.sW += eqG;
      a.days.add(dayKey);
      a.totalSec += l.sec;
      const dcKey = `${l.playerId}:${dayKey}`;
      const nthToday = (dayAppearanceCount.get(dcKey) ?? 0) + 1;
      dayAppearanceCount.set(dcKey, nthToday);
      const r = rateLine(l, ctx);
      if (r) {
        if (nthToday <= 2) {
          a.earlyRtgSum += r.rating;
          a.earlyCount++;
        } else {
          a.lateRtgSum += r.rating;
          a.lateCount++;
        }
      }
      a.fg2m += l.fg2m;
      a.fg2a += l.fg2a;
      a.fg3m += l.fg3m;
      a.fg3a += l.fg3a;
      a.ftm += l.ftm;
      a.fta += l.fta;
      a.sPts += l.pts * len;
      a.sFg2m += l.fg2m * len;
      a.sFg3m += l.fg3m * len;
      a.sFta += l.fta * len;
      a.sOreb += l.oreb * len;
      a.sDreb += l.dreb * len;
      a.sAst += l.ast * len;
      a.sPass += (l.pass ?? 0) * len;
      a.sStl += l.stl * len;
      a.sBlk += l.blk * len;
      a.sTov += l.tov * len;
      a.sPf += l.pf * len;
      a.sDefl += l.defl * len;
      a.sPm += l.plusMinus * Math.min(1, len);
    }
  }

  // League baselines across all finalized games (with safe defaults when 0 games exist).
  let totFtm = 0;
  let totFta = 0;
  let totW = 0;
  let totPts = 0;
  let totFg2m = 0;
  let totFg3m = 0;
  let totSFta = 0;
  let totOreb = 0;
  let totDreb = 0;
  let totAst = 0;
  let totPass = 0;
  let totStl = 0;
  let totBlk = 0;
  let totTov = 0;
  let totPf = 0;
  let totDefl = 0;
  let totPm = 0;
  let totLiveFga = 0;
  let totUnastMake = 0;

  for (const a of accById.values()) {
    totFtm += a.ftm;
    totFta += a.fta;
    totW += a.sW;
    totPts += a.sPts;
    totFg2m += a.sFg2m;
    totFg3m += a.sFg3m;
    totSFta += a.sFta;
    totOreb += a.sOreb;
    totDreb += a.sDreb;
    totAst += a.sAst;
    totPass += a.sPass;
    totStl += a.sStl;
    totBlk += a.sBlk;
    totTov += a.sTov;
    totPf += a.sPf;
    totDefl += a.sDefl;
    totPm += a.sPm;
    totLiveFga += a.liveFga;
    totUnastMake += a.unastMake;
  }

  const lg = {
    fg2Pct: 0.44, // median pickup 2PT finishing baseline (not inflated by top rim finishers)
    fg3Pct: 0.28,
    ftPct: totFta > 0 ? totFtm / totFta : 0.5,
    pts: totW > 0 ? totPts / totW : 5.5,
    fg2m: totW > 0 ? totFg2m / totW : 1.75,
    fg3m: totW > 0 ? totFg3m / totW : 0.6,
    fta: totW > 0 ? totSFta / totW : 0.3,
    oreb: totW > 0 ? totOreb / totW : 1.0,
    dreb: totW > 0 ? totDreb / totW : 0.95,
    ast: totW > 0 ? totAst / totW : 1.35,
    pass: totW > 0 ? totPass / totW : 0.0,
    stl: totW > 0 ? totStl / totW : 0.65,
    blk: totW > 0 ? totBlk / totW : 0.18,
    tov: totW > 0 ? totTov / totW : 1.2,
    pf: totW > 0 ? totPf / totW : 0.42,
    defl: totW > 0 ? totDefl / totW : 0.1,
    pm: totW > 0 ? totPm / totW : 0.0,
    unastPct: totLiveFga > 0 ? totUnastMake / totLiveFga : 0.17,
  };

  const out = new Map<number, PlayerAttributeProfile>();

  for (const p of players) {
    const a = accById.get(p.id)!;
    const w = a.sW;

    const effectiveWingspanCm = p.wingspanCm ?? p.heightCm ?? null;
    const apeIndexCm =
      p.wingspanCm && p.heightCm ? p.wingspanCm - p.heightCm : 0;

    let derived: PlayerAttributes;
    if (a.gp === 0) {
      derived = {
        longRange: BASELINE,
        midRange: BASELINE,
        layups: BASELINE,
        handles: BASELINE,
        passing: BASELINE,
        perimDef: BASELINE,
        rimDefense: BASELINE,
        rebounding: BASELINE,
        speed: BASELINE,
        agility: BASELINE,
        jump: BASELINE,
        stamina: BASELINE,
      };
    } else {
      const s3Pct = (a.fg3m + 28 * lg.fg3Pct) / (a.fg3a + 28);
      const s2Pct = (a.fg2m + 20 * lg.fg2Pct) / (a.fg2a + 20);
      const sFtPct = (a.ftm + 10 * lg.ftPct) / (a.fta + 10);

      const fg3mRate = (a.sFg3m + 8 * lg.fg3m) / (w + 8);
      const fg2mRate = (a.sFg2m + 6 * lg.fg2m) / (w + 6);
      const ftaRate = (a.sFta + PRIOR_GAMES * lg.fta) / (w + PRIOR_GAMES);
      const ptsRate = (a.sPts + PRIOR_GAMES * lg.pts) / (w + PRIOR_GAMES);
      const orebRate = (a.sOreb + PRIOR_GAMES * lg.oreb) / (w + PRIOR_GAMES);
      const drebRate = (a.sDreb + PRIOR_GAMES * lg.dreb) / (w + PRIOR_GAMES);
      const astRate = (a.sAst + PRIOR_GAMES * lg.ast) / (w + PRIOR_GAMES);
      const passRate = (a.sPass + PRIOR_GAMES * lg.pass) / (w + PRIOR_GAMES);
      const tovRate = (a.sTov + PRIOR_GAMES * lg.tov) / (w + PRIOR_GAMES);
      const stlRate = (a.sStl + PRIOR_GAMES * lg.stl) / (w + PRIOR_GAMES);
      const blkRate = (a.sBlk + PRIOR_GAMES * lg.blk) / (w + PRIOR_GAMES);
      const deflRate = (a.sDefl + PRIOR_GAMES * lg.defl) / (w + PRIOR_GAMES);
      const pfRate = (a.sPf + PRIOR_GAMES * lg.pf) / (w + PRIOR_GAMES);
      const pmRate = (a.sPm + PRIOR_GAMES * lg.pm) / (w + PRIOR_GAMES);

      // Height adjustment for Jump when height is known (shorter players blocking/rebounding get a boost).
      const heightOffset = p.heightCm ? clamp((180 - p.heightCm) * 0.04, -0.8, 0.8) : 0;

      // Proven non-3PT shooters (<= 2 attempts over 5+ games) drop below volume 3PT shooters.
      const non3ShooterPenalty =
        a.fg3a <= 2 && a.gp >= 5 ? -Math.min(0.8, (a.gp - 3) * 0.08) : 0;

      const z = fairZones(zoneByPlayer.get(p.id), a);
      const touchMid =
        BASELINE +
        (s3Pct - lg.fg3Pct) * 11 +
        (sFtPct - lg.ftPct) * 5 +
        (s2Pct - lg.fg2Pct) * 2.5;
      const midRangeVal =
        z && z.midA >= 4
          ? (BASELINE + ((z.midM + 10 * 0.4) / (z.midA + 10) - 0.4) * 16) * 0.7 +
            touchMid * 0.3
          : touchMid;

      const baseLayups =
        BASELINE +
        (s2Pct - lg.fg2Pct) * 11 +
        (fg2mRate - lg.fg2m) * 0.45 +
        (ftaRate - lg.fta) * 0.35 +
        (orebRate - lg.oreb) * 0.4;
      const layupsVal =
        z && z.paintA >= 4
          ? baseLayups * 0.65 +
            (BASELINE + ((z.paintM + 12 * 0.58) / (z.paintA + 12) - 0.58) * 14) *
              0.35
          : baseLayups;

      const numDays = Math.max(1, a.days.size);
      const priorDays = 4;
      const avgMinPerDay = (a.totalSec / 60 + priorDays * 34) / (numDays + priorDays);
      const avgGamesPerDay = (a.gp + priorDays * 2.2) / (numDays + priorDays);
      const lateResilience =
        a.lateCount > 0 && a.earlyCount > 0
          ? (a.lateRtgSum / a.lateCount - a.earlyRtgSum / a.earlyCount) *
            (a.lateCount / (a.lateCount + 5))
          : 0;

      const astToTovEdge =
        astRate / Math.max(0.55, tovRate) - lg.ast / Math.max(0.55, lg.tov);
      const passVolumeBonus = lg.pass > 0 ? (passRate - lg.pass) * 0.22 : 0;
      const lengthReach =
        apeIndexCm !== 0 ? clamp(apeIndexCm * 0.06, -0.5, 0.6) : 0;
      const sizeAnchor = p.heightCm
        ? clamp((p.heightCm - 183) * 0.035, -0.5, 0.7)
        : 0;
      const rebHeightBonus = p.heightCm
        ? clamp((p.heightCm - 180) * 0.025, -0.4, 0.5)
        : 0;

      // Self-created shot efficiency (unassisted non-putback makes per live FGA, 35-FGA prior)
      const unastFgaPct =
        (a.unastMake + 35 * lg.unastPct) / (a.liveFga + 35);
      // Gradual maturity curve from 5.0 baseline so small-GP players move smoothly as history grows.
      const maturity = a.gp / (a.gp + 3);
      const fromBase = (raw: number) =>
        round1(clamp(BASELINE + (raw - BASELINE) * maturity, 1, 10));

      derived = {
        longRange: fromBase(
          BASELINE +
            (s3Pct - lg.fg3Pct) * 16 +
            (fg3mRate - lg.fg3m) * 1.4 +
            non3ShooterPenalty,
        ),
        midRange: fromBase(midRangeVal),
        layups: fromBase(layupsVal),
        handles: fromBase(
          BASELINE +
            (unastFgaPct - lg.unastPct) * 18 +
            (ptsRate - lg.pts) * 0.1 +
            (astRate - lg.ast) * 0.25 -
            (tovRate - lg.tov) * 0.65,
        ),
        passing: fromBase(
          BASELINE +
            (astRate - lg.ast) * 1.55 +
            clamp(astToTovEdge * 0.55, -0.8, 1.0) -
            (tovRate - lg.tov) * 0.45 +
            passVolumeBonus,
        ),
        perimDef: fromBase(
          BASELINE +
            (stlRate - lg.stl) * 2.4 +
            (deflRate - lg.defl) * 2.6 +
            (pmRate - lg.pm) * 0.25 +
            (drebRate - lg.dreb) * 0.35 -
            (pfRate - lg.pf) * 0.35,
        ),
        rimDefense: fromBase(
          BASELINE +
            (blkRate - lg.blk) * 6.2 +
            (pmRate - lg.pm) * 0.14 +
            sizeAnchor * 0.5 +
            lengthReach -
            (pfRate - lg.pf) * 0.2,
        ),
        rebounding: fromBase(
          BASELINE +
            (orebRate - lg.oreb) * 1.35 +
            (drebRate - lg.dreb) * 1.25 +
            rebHeightBonus,
        ),
        speed: fromBase(
          BASELINE +
            (stlRate - lg.stl) * 2.0 +
            (deflRate - lg.defl) * 1.5 +
            (ptsRate - lg.pts) * 0.2 +
            (pmRate - lg.pm) * 0.08 -
            (pfRate - lg.pf) * 0.2,
        ),
        agility: fromBase(
          BASELINE +
            (stlRate - lg.stl) * 2.2 +
            (deflRate - lg.defl) * 2.0 +
            (orebRate - lg.oreb) * 0.8 +
            (astRate - lg.ast) * 0.4 +
            (pmRate - lg.pm) * 0.08 -
            (pfRate - lg.pf) * 0.3,
        ),
        jump: fromBase(
          BASELINE +
            (blkRate - lg.blk) * 4.5 +
            (orebRate - lg.oreb) * 1.0 +
            (drebRate - lg.dreb) * 0.7 +
            heightOffset,
        ),
        stamina: fromBase(
          BASELINE +
            (avgMinPerDay - 34) * 0.065 +
            (avgGamesPerDay - 2.2) * 0.55 +
            lateResilience * 1.1,
        ),
      };
    }

    const overrides = p.attributes ?? {};
    const effective: PlayerAttributes = { ...derived };
    for (const k of ATTRIBUTE_KEYS) {
      if (overrides[k] !== undefined) {
        effective[k] = round1(clamp(overrides[k]!, 1, 10));
      }
    }

    // Physical size factor centered at ~5'11" (180cm) and ~78kg; stays 0 when unknown.
    const heightBonus = p.heightCm ? clamp((p.heightCm - 180) / 15, -1.0, 1.4) : 0;
    const wingspanBonus = effectiveWingspanCm
      ? clamp((effectiveWingspanCm - 180) / 18, -0.9, 1.3)
      : 0;
    const weightBonus = p.weightKg ? clamp((p.weightKg - 78) / 20, -0.5, 0.7) : 0;

    // Weighted 12-attribute skill composite (1..10 scale), centered at 5.0 (weights sum to 1.00).
    const skillComposite =
      effective.layups * 0.15 +
      effective.longRange * 0.13 +
      effective.midRange * 0.09 +
      effective.handles * 0.1 +
      effective.passing * 0.08 +
      effective.perimDef * 0.11 +
      effective.rimDefense * 0.07 +
      effective.rebounding * 0.07 +
      effective.agility * 0.06 +
      effective.speed * 0.06 +
      effective.stamina * 0.05 +
      effective.jump * 0.03;

    // Map 5.0 skill baseline to 6.5 (the rating baseline) with a gentle size/reach adjustment.
    const scoutingScore =
      6.5 +
      (skillComposite - 5.0) * 0.85 +
      heightBonus * 0.14 +
      wingspanBonus * 0.06 +
      weightBonus * 0.07;

    const pillarBreakdown: PillarBreakdown = {
      scoring: round1(
        (effective.longRange + effective.midRange + effective.layups) / 3,
      ),
      playmaking: round1((effective.handles + effective.passing) / 2),
      defenseGlass: round1(
        (effective.perimDef + effective.rimDefense + effective.rebounding) / 3,
      ),
      athleticism: round1(
        (effective.speed +
          effective.agility +
          effective.jump +
          effective.stamina) /
          4,
      ),
    };

    const { derivedRole3v3, versatility, roleScores } =
      evaluateRoleAndVersatility(
        effective,
        pillarBreakdown,
        p.heightCm ?? null,
        p.weightKg ?? null,
      );
    const role3v3Override = p.role3v3 ?? null;
    const role3v3 = role3v3Override ?? derivedRole3v3;
    const rated = a.gp > 0 || Object.keys(overrides).length > 0;

    const sizeSkill = clamp(
      5.0 + heightBonus * 1.4 + wingspanBonus * 0.6 + weightBonus * 0.75,
      1,
      10,
    );
    const pillars: BalancePillars = {
      shooting: effective.longRange * 0.6 + effective.midRange * 0.4,
      sizeRim:
        sizeSkill * 0.35 +
        effective.rebounding * 0.3 +
        effective.rimDefense * 0.25 +
        effective.jump * 0.1,
      creation:
        effective.handles * 0.24 +
        effective.passing * 0.2 +
        effective.layups * 0.18 +
        effective.agility * 0.16 +
        effective.speed * 0.12 +
        effective.stamina * 0.1,
      // An unrated player's guessed role must not steer team balance.
      role3v3: rated ? role3v3 : (role3v3Override ?? undefined),
      heightCm: p.heightCm ?? null,
      weightKg: p.weightKg ?? null,
    };

    out.set(p.id, {
      playerId: p.id,
      rated,
      derived,
      effective,
      overrides,
      heightCm: p.heightCm ?? null,
      weightKg: p.weightKg ?? null,
      wingspanCm: p.wingspanCm ?? null,
      effectiveWingspanCm,
      derivedRole3v3,
      role3v3,
      role3v3Override,
      versatility,
      roleScores,
      scoutingScore,
      pillarBreakdown,
      pillars,
    });
  }

  return out;
}

/**
 * Estimates live same-day fatigue penalty (in strength points) for players who have already played
 * multiple games today, buffered by each player's stamina rating.
 */
export function computeTodayFatigue(
  players: Player[],
  games: Game[],
  profiles: Map<number, PlayerAttributeProfile>,
  nowMs: number,
  timeZone = "UTC",
): Map<number, number> {
  const today = sessionDayKey(nowMs, timeZone);
  const gamesToday = new Map<number, number>();
  const minsToday = new Map<number, number>();

  for (const g of games) {
    if (g.status !== "final") continue;
    if (sessionDayKey(g.startMs, timeZone) !== today) continue;
    for (const l of g.lines) {
      if (!played(l)) continue;
      gamesToday.set(l.playerId, (gamesToday.get(l.playerId) ?? 0) + 1);
      minsToday.set(l.playerId, (minsToday.get(l.playerId) ?? 0) + l.sec / 60);
    }
  }

  const fatigue = new Map<number, number>();
  for (const p of players) {
    const gCount = gamesToday.get(p.id) ?? 0;
    const mins = minsToday.get(p.id) ?? 0;
    if (gCount <= 1 && mins <= 15) {
      fatigue.set(p.id, 0);
      continue;
    }
    const stamina = profiles.get(p.id)?.effective.stamina ?? BASELINE;
    const loadUnits =
      Math.max(0, gCount - 1) * 0.5 + Math.max(0, mins - 15) / 25;
    const resilience = clamp(1.35 - (stamina - BASELINE) * 0.12, 0.55, 1.75);
    fatigue.set(p.id, Math.min(0.65, loadUnits * 0.14 * resilience));
  }
  return fatigue;
}
