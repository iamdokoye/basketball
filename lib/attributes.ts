import type { Game, Player } from "./queries";
import { gameContext, lengthScale, played } from "./rating";
import { zoneRecordsFromGames } from "./shotZones";

export const ATTRIBUTE_KEYS = [
  "longRange",
  "midRange",
  "layups",
  "handles",
  "blocks",
  "perimDef",
  "speed",
  "agility",
  "jump",
] as const;

export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];

export type PlayerAttributes = Record<AttributeKey, number>;
export type PlayerAttributeOverrides = Partial<Record<AttributeKey, number>>;

export const ATTRIBUTE_META: Record<
  AttributeKey,
  {
    label: string;
    short: string;
    category: "Shooting" | "Finishing" | "Playmaking" | "Defense" | "Athleticism";
    hint: string;
  }
> = {
  longRange: {
    label: "Long Range (3PT)",
    short: "3PT",
    category: "Shooting",
    hint: "3-point accuracy & range",
  },
  midRange: {
    label: "Mid-Range",
    short: "MID",
    category: "Shooting",
    hint: "Pull-ups & midrange touch",
  },
  layups: {
    label: "Layups & Finishing",
    short: "FIN",
    category: "Finishing",
    hint: "Rim finishing, floaters & drawing contact",
  },
  handles: {
    label: "Handles",
    short: "HDL",
    category: "Playmaking",
    hint: "Ball control, creation & pass security",
  },
  blocks: {
    label: "Blocks & Rim D",
    short: "BLK",
    category: "Defense",
    hint: "Shot blocking & defensive rebounding",
  },
  perimDef: {
    label: "Perimeter Defense",
    short: "DEF",
    category: "Defense",
    hint: "On-ball containment, steals & deflections",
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
    label: "Jump",
    short: "JMP",
    category: "Athleticism",
    hint: "Vertical leap & contesting at the rim",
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
    const val = src[key];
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

export type BalancePillars = {
  shooting: number;
  sizeRim: number;
  creation: number;
};

export type PlayerAttributeProfile = {
  playerId: number;
  /** Stat-derived 1-10 ratings starting from a 5.0 baseline. */
  derived: PlayerAttributes;
  /** Active 1-10 ratings (stat-derived with manual admin overrides applied). */
  effective: PlayerAttributes;
  /** Manual overrides currently stored for this player. */
  overrides: PlayerAttributeOverrides;
  heightCm: number | null;
  weightKg: number | null;
  /** Composite scouting score mapped onto the ~4.0-9.0 rating scale (5.0 attrs -> 6.5). */
  scoutingScore: number;
  /** Multi-axis pillars for team balance (shooting, size/rim, creation/quickness). */
  pillars: BalancePillars;
};

const BASELINE = 5.0;
const PRIOR_GAMES = 5;

/**
 * Computes each player's stat-derived attributes (baseline 5.0), merges manual scouting
 * overrides, and derives scouting & team-balance pillar scores.
 */
export function computePlayerAttributeProfiles(
  players: Player[],
  games: Game[],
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
    sStl: number;
    sBlk: number;
    sTov: number;
    sPf: number;
    sDefl: number;
    sPm: number;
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
    sStl: 0,
    sBlk: 0,
    sTov: 0,
    sPf: 0,
    sDefl: 0,
    sPm: 0,
  });

  const accById = new Map<number, Acc>(players.map((p) => [p.id, empty()]));

  // Aggregate real court-zone tags (paint, mid_left, mid_right) when logged.
  const zoneByPlayer = new Map<
    number,
    { paintM: number; paintA: number; midM: number; midA: number }
  >();
  for (const zr of zoneRecordsFromGames(games)) {
    const z = zoneByPlayer.get(zr.playerId) ?? {
      paintM: 0,
      paintA: 0,
      midM: 0,
      midA: 0,
    };
    if (zr.zone === "paint") {
      z.paintA++;
      if (zr.made) z.paintM++;
    } else if (zr.zone === "mid_left" || zr.zone === "mid_right") {
      z.midA++;
      if (zr.made) z.midM++;
    }
    zoneByPlayer.set(zr.playerId, z);
  }

  for (const g of games) {
    if (g.status !== "final") continue;
    const ctx = gameContext(g.lines, g.target, g);
    const len = lengthScale(ctx.target);
    for (const l of g.lines) {
      if (!played(l)) continue;
      const a = accById.get(l.playerId);
      if (!a) continue;
      const share = ctx.maxSec > 0 ? Math.min(1, l.sec / ctx.maxSec) : 1;
      const eqG = share / Math.max(0.25, len);
      a.gp++;
      a.sW += eqG;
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
  let totStl = 0;
  let totBlk = 0;
  let totTov = 0;
  let totPf = 0;
  let totDefl = 0;
  let totPm = 0;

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
    totStl += a.sStl;
    totBlk += a.sBlk;
    totTov += a.sTov;
    totPf += a.sPf;
    totDefl += a.sDefl;
    totPm += a.sPm;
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
    stl: totW > 0 ? totStl / totW : 0.65,
    blk: totW > 0 ? totBlk / totW : 0.18,
    tov: totW > 0 ? totTov / totW : 1.2,
    pf: totW > 0 ? totPf / totW : 0.42,
    defl: totW > 0 ? totDefl / totW : 0.1,
    pm: totW > 0 ? totPm / totW : 0.0,
  };

  const out = new Map<number, PlayerAttributeProfile>();

  for (const p of players) {
    const a = accById.get(p.id)!;
    const w = a.sW;

    let derived: PlayerAttributes;
    if (a.gp === 0) {
      derived = {
        longRange: BASELINE,
        midRange: BASELINE,
        layups: BASELINE,
        handles: BASELINE,
        blocks: BASELINE,
        perimDef: BASELINE,
        speed: BASELINE,
        agility: BASELINE,
        jump: BASELINE,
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

      const z = zoneByPlayer.get(p.id);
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

      derived = {
        longRange: round1(
          clamp(
            BASELINE +
              (s3Pct - lg.fg3Pct) * 16 +
              (fg3mRate - lg.fg3m) * 1.4 +
              non3ShooterPenalty,
            1,
            10,
          ),
        ),
        midRange: round1(clamp(midRangeVal, 1, 10)),
        layups: round1(clamp(layupsVal, 1, 10)),
        handles: round1(
          clamp(
            BASELINE +
              (astRate - lg.ast) * 1.5 -
              (tovRate - lg.tov) * 0.75 +
              (ptsRate - lg.pts) * 0.14,
            1,
            10,
          ),
        ),
        blocks: round1(
          clamp(
            BASELINE +
              (blkRate - lg.blk) * 5.0 +
              (drebRate - lg.dreb) * 0.9 +
              (pmRate - lg.pm) * 0.08,
            1,
            10,
          ),
        ),
        perimDef: round1(
          clamp(
            BASELINE +
              (stlRate - lg.stl) * 2.4 +
              (deflRate - lg.defl) * 2.6 +
              (pmRate - lg.pm) * 0.25 +
              (drebRate - lg.dreb) * 0.4 -
              (pfRate - lg.pf) * 0.35,
            1,
            10,
          ),
        ),
        speed: round1(
          clamp(
            BASELINE +
              (stlRate - lg.stl) * 2.0 +
              (deflRate - lg.defl) * 1.5 +
              (ptsRate - lg.pts) * 0.2 +
              (pmRate - lg.pm) * 0.08 -
              (pfRate - lg.pf) * 0.2,
            1,
            10,
          ),
        ),
        agility: round1(
          clamp(
            BASELINE +
              (stlRate - lg.stl) * 2.2 +
              (deflRate - lg.defl) * 2.0 +
              (orebRate - lg.oreb) * 0.8 +
              (astRate - lg.ast) * 0.4 +
              (pmRate - lg.pm) * 0.08 -
              (pfRate - lg.pf) * 0.3,
            1,
            10,
          ),
        ),
        jump: round1(
          clamp(
            BASELINE +
              (blkRate - lg.blk) * 4.5 +
              (orebRate - lg.oreb) * 1.0 +
              (drebRate - lg.dreb) * 0.7 +
              heightOffset,
            1,
            10,
          ),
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
    const weightBonus = p.weightKg ? clamp((p.weightKg - 78) / 20, -0.5, 0.7) : 0;

    // Weighted skill composite (1..10 scale), centered at 5.0.
    const skillComposite =
      effective.layups * 0.18 +
      effective.longRange * 0.14 +
      effective.perimDef * 0.13 +
      effective.handles * 0.11 +
      effective.midRange * 0.1 +
      effective.blocks * 0.1 +
      effective.agility * 0.1 +
      effective.speed * 0.08 +
      effective.jump * 0.06;

    // Map 5.0 skill baseline to 6.5 (the rating baseline) with a gentle size adjustment.
    const scoutingScore =
      6.5 + (skillComposite - 5.0) * 0.85 + heightBonus * 0.18 + weightBonus * 0.08;

    const sizeSkill = clamp(5.0 + heightBonus * 1.8 + weightBonus * 0.8, 1, 10);
    const pillars: BalancePillars = {
      shooting: effective.longRange * 0.6 + effective.midRange * 0.4,
      sizeRim: sizeSkill * 0.45 + effective.blocks * 0.35 + effective.jump * 0.2,
      creation:
        effective.handles * 0.3 +
        effective.layups * 0.25 +
        effective.agility * 0.25 +
        effective.speed * 0.2,
    };

    out.set(p.id, {
      playerId: p.id,
      derived,
      effective,
      overrides,
      heightCm: p.heightCm ?? null,
      weightKg: p.weightKg ?? null,
      scoutingScore,
      pillars,
    });
  }

  return out;
}
