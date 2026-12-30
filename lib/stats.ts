import { buildClock, inTimeOrder } from "./clock";

// Pure stat logic, safe to import from both server and client components.
// Events are the source of truth; everything else is derived from them.

export const EVENT_TYPES = [
  "MAKE2",
  "MISS2",
  "MAKE3",
  "MISS3",
  "MAKE_FT",
  "MISS_FT",
  "OREB",
  "DREB",
  "AST",
  "PASS",
  "STL",
  "BLK",
  "TOV",
  "FOUL",
  "TECH",
  "DEFL",
  "OOB",
  // Where a shot was taken from. Recorded in the same group as the make/miss, so undo removes it
  // too and every phone sees it through the normal play poll. It adds no stat of its own.
  "ZONE",
  "SUB_IN",
  "SUB_OUT",
  "PAUSE",
  "RESUME",
  "TIMEOUT",
  "POSS",
] as const;

/** The half-court zones a shot can be tagged with (see lib/shotZones.ts for the court map). */
export const SHOT_ZONE_IDS = [
  "layup",
  "paint",
  "mid_left",
  "mid_top",
  "mid_right",
  "three_left",
  "three_top",
  "three_right",
  "deep_three_left",
  "deep_three_top",
  "deep_three_right",
] as const;
export type ShotZoneId = (typeof SHOT_ZONE_IDS)[number];

/**
 * Plays that are about the clock, not a player stat. They can carry no player (playerId 0).
 * POSS says which team (`team`) has the ball with a fresh shot clock (see lib/possession.ts).
 */
export const CLOCK_TYPES = ["PAUSE", "RESUME", "TIMEOUT", "POSS"] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type Team = "A" | "B";

export type GameEvent = {
  id?: number;
  /** 0 for clock plays that have no player (a pause, a resume, or a timeout called by a team). */
  playerId: number;
  type: EventType;
  /** The team a timeout was called for. */
  team?: Team;
  /** Where the shot was taken from, on a ZONE event (always grouped with its make/miss). */
  zone?: ShotZoneId;
  /** Events recorded by one scorekeeper action (e.g. make + assist) share a group. */
  grp: string;
  /** Epoch milliseconds when the event happened. */
  at: number;
};

export type RosterEntry = {
  id: number;
  name: string;
  team: Team;
  starter: boolean;
  /** What people call them out loud; voice entry listens for these. */
  nicknames?: string[];
  /** Player jersey number (e.g. "23", "00", "7"). */
  jersey?: string | null;
};

export type StatLine = {
  playerId: number;
  name: string;
  team: Team;
  pts: number;
  fgm: number;
  fga: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  oreb: number;
  dreb: number;
  reb: number;
  ast: number;
  pass: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  tf: number;
  defl: number;
  /** Seconds on court (wall clock between sub in/out). */
  sec: number;
  /** Team points minus opponent points while this player was on court. */
  plusMinus: number;
};

export function emptyLine(p: Pick<RosterEntry, "id" | "name" | "team">): StatLine {
  return {
    playerId: p.id,
    name: p.name,
    team: p.team,
    pts: 0,
    fgm: 0,
    fga: 0,
    fg2m: 0,
    fg2a: 0,
    fg3m: 0,
    fg3a: 0,
    ftm: 0,
    fta: 0,
    oreb: 0,
    dreb: 0,
    reb: 0,
    ast: 0,
    pass: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    tf: 0,
    defl: 0,
    sec: 0,
    plusMinus: 0,
  };
}

export const POINTS: Partial<Record<EventType, number>> = {
  MAKE2: 2,
  MAKE3: 3,
  MAKE_FT: 1,
};

function applyEvent(line: StatLine, type: EventType): void {
  switch (type) {
    case "MAKE2":
      line.pts += 2;
      line.fgm++;
      line.fga++;
      line.fg2m++;
      line.fg2a++;
      break;
    case "MISS2":
      line.fga++;
      line.fg2a++;
      break;
    case "MAKE3":
      line.pts += 3;
      line.fgm++;
      line.fga++;
      line.fg3m++;
      line.fg3a++;
      break;
    case "MISS3":
      line.fga++;
      line.fg3a++;
      break;
    case "MAKE_FT":
      line.pts += 1;
      line.ftm++;
      line.fta++;
      break;
    case "MISS_FT":
      line.fta++;
      break;
    case "OREB":
      line.oreb++;
      line.reb++;
      break;
    case "DREB":
      line.dreb++;
      line.reb++;
      break;
    case "AST":
      line.ast++;
      break;
    case "PASS":
      line.pass++;
      break;
    case "STL":
      line.stl++;
      break;
    case "BLK":
      line.blk++;
      break;
    case "TOV":
      line.tov++;
      break;
    case "FOUL":
      line.pf++;
      break;
    case "TECH":
      line.tf++;
      break;
    case "DEFL":
      line.defl++;
      break;
  }
}

/**
 * Marks plays added with "Edit box score": their group id starts with this. Nobody knows who was on
 * court for them, so they only move plus/minus for players who never left the court.
 */
const EDIT_MARK = "ed17ed17";

/** A group id for a play added by editing the box score (still a valid UUID). */
export function editGroupId(uuid: string): string {
  return EDIT_MARK + uuid.slice(EDIT_MARK.length);
}

export function isEditedPlay(e: Pick<GameEvent, "grp">): boolean {
  return e.grp.startsWith(EDIT_MARK);
}

/** Players who were on the court from tip-off to the end. */
export function wholeGamePlayers(roster: RosterEntry[], events: GameEvent[]): Set<number> {
  const all = new Set(roster.filter((p) => p.starter).map((p) => p.id));
  for (const e of events) if (e.type === "SUB_OUT") all.delete(e.playerId);
  return all;
}

/** Who is on the court after replaying every sub in order. */
export function onCourt(roster: RosterEntry[], events: GameEvent[]): Set<number> {
  const on = new Set(roster.filter((p) => p.starter).map((p) => p.id));
  for (const e of inTimeOrder(events)) {
    if (e.type === "SUB_IN") on.add(e.playerId);
    else if (e.type === "SUB_OUT") on.delete(e.playerId);
  }
  return on;
}

/**
 * One stat line per rostered player for a single game. Plays are replayed in the order they
 * happened, so one that reached the server late still counts for the right people. Minutes run from tip-off to the last recorded play, where tip-off is
 * the later of the game's creation time (`startMs`) and its first recorded play, so time
 * spent setting up before the first possession isn't counted as playing time.
 */
export function boxScore(roster: RosterEntry[], plays: GameEvent[], startMs: number): StatLine[] {
  const events = inTimeOrder(plays);
  const wholeGame = wholeGamePlayers(roster, events);
  const lines = new Map(roster.map((p) => [p.id, emptyLine(p)]));
  const on = new Set(roster.filter((p) => p.starter).map((p) => p.id));
  // Minutes are playing time on the game clock: paused time and timeouts don't count.
  const clock = buildClock(events, startMs, roster);
  const since = new Map<number, number>([...on].map((id) => [id, 0]));
  const endAt = events.length ? Math.max(...events.map((e) => e.at)) : startMs;

  const leave = (id: number, at: number) => {
    const line = lines.get(id);
    const from = since.get(id);
    if (line && from !== undefined) line.sec += Math.max(0, (clock.gameMs(at) - from) / 1000);
    on.delete(id);
    since.delete(id);
  };

  for (const e of events) {
    const line = lines.get(e.playerId);
    if (!line) continue;

    if (e.type === "SUB_OUT") {
      if (on.has(e.playerId)) leave(e.playerId, e.at);
    } else if (e.type === "SUB_IN") {
      if (!on.has(e.playerId)) {
        on.add(e.playerId);
        since.set(e.playerId, clock.gameMs(e.at));
      }
    } else {
      applyEvent(line, e.type);
      const pts = POINTS[e.type];
      if (pts) {
        for (const id of isEditedPlay(e) ? wholeGame : on) {
          const l = lines.get(id)!;
          l.plusMinus += l.team === line.team ? pts : -pts;
        }
      }
    }
  }
  for (const id of [...on]) leave(id, endAt);
  return [...lines.values()];
}

export function teamScores(lines: StatLine[]): Record<Team, number> {
  const score: Record<Team, number> = { A: 0, B: 0 };
  for (const l of lines) score[l.team] += l.pts;
  return score;
}

export type GameRules = {
  target: number;
  winBy: number;
  gameType?: "target" | "timed";
  quarterMinutes?: number;
  quarterCount?: number;
};

/** A game ends when a team has reached the target and leads by the win-by margin, or when time expires in a timed game and teams are not tied. */
export function gameResult(
  score: Record<Team, number>,
  rules: GameRules,
  timedOver?: boolean,
): { over: boolean; winner: Team | null } {
  const leader: Team = score.A >= score.B ? "A" : "B";
  const lead = Math.abs(score.A - score.B);
  if (rules.gameType === "timed") {
    const over = Boolean(timedOver && score.A !== score.B);
    return { over, winner: over ? leader : null };
  }
  const over = score[leader] >= rules.target && lead >= rules.winBy;
  return { over, winner: over ? leader : null };
}

export function fmtPct(made: number, att: number): string {
  return att === 0 ? "–" : `${((made / att) * 100).toFixed(0)}%`;
}

/** Effective FG%: gives 3-pointers their extra 50% weight. */
export function fmtEfg(l: Pick<StatLine, "fgm" | "fg3m" | "fga">): string {
  if (l.fga === 0) return "–";
  return `${(((l.fgm + 0.5 * l.fg3m) / l.fga) * 100).toFixed(0)}%`;
}

/** True shooting %: scoring efficiency including free throws. */
export function fmtTs(l: Pick<StatLine, "pts" | "fga" | "fta">): string {
  const denom = 2 * (l.fga + 0.44 * l.fta);
  return denom === 0 ? "–" : `${((l.pts / denom) * 100).toFixed(0)}%`;
}

export function fmtAvg(total: number, games: number, digits = 1): string {
  return games === 0 ? "–" : (total / games).toFixed(digits);
}

export function fmtSigned(n: number, digits = 0): string {
  const s = n.toFixed(digits);
  return n > 0 ? `+${s}` : s;
}

export function fmtMinutes(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function describeGroup(events: GameEvent[], nameOf: (id: number) => string): string {
  const find = (...types: EventType[]) => events.find((e) => types.includes(e.type));
  const main = events[0];
  if (!main) return "";

  const clockPlay = events.find((e) => (CLOCK_TYPES as readonly string[]).includes(e.type));
  if (clockPlay) {
    if (clockPlay.type === "PAUSE") return "Clock paused";
    if (clockPlay.type === "RESUME") return "Play resumed";
    if (clockPlay.type === "POSS") return clockPlay.team ? `Ball to Team ${clockPlay.team}` : "Possession set";
    const who = clockPlay.playerId ? `called by ${nameOf(clockPlay.playerId)}` : "";
    const team = clockPlay.team ? `Team ${clockPlay.team}` : "";
    return ["Timeout", [team, who].filter(Boolean).join(", ")].filter(Boolean).join(": ");
  }

  const foul = find("FOUL");
  const tech = find("TECH");
  const subIn = find("SUB_IN");
  const subOut = find("SUB_OUT");
  if ((foul || tech) && subOut) {
    const p = foul ?? tech!;
    return tech
      ? `${nameOf(p.playerId)} technical foul (disqualified · subbed out)`
      : `${nameOf(p.playerId)} fouled out (subbed out)`;
  }
  if (subIn || subOut) {
    if (subIn && subOut) return `${nameOf(subIn.playerId)} in for ${nameOf(subOut.playerId)}`;
    return subIn ? `${nameOf(subIn.playerId)} subbed in` : `${nameOf(subOut!.playerId)} subbed out`;
  }

  const make = find("MAKE2", "MAKE3");
  const miss = find("MISS2", "MISS3");
  const blk = find("BLK");
  const stl = find("STL");
  const reb = find("OREB", "DREB");
  const ast = find("AST");
  const tov = find("TOV");

  if (make) {
    const n = make.type === "MAKE3" ? 3 : 2;
    return `${nameOf(make.playerId)} hit a ${n}${ast ? ` (ast ${nameOf(ast.playerId)})` : ""}`;
  }
  if (miss) {
    const n = miss.type === "MISS3" ? 3 : 2;
    let s = `${nameOf(miss.playerId)} missed a ${n}`;
    if (blk) s += `, blocked by ${nameOf(blk.playerId)}`;
    if (reb) s += `, ${reb.type === "OREB" ? "off" : "def"} reb ${nameOf(reb.playerId)}`;
    else if (find("OOB")) s += ", out of bounds";
    return s;
  }
  if (stl) return `${nameOf(stl.playerId)} steal${tov ? ` from ${nameOf(tov.playerId)}` : ""}`;

  const missedFt = find("MISS_FT");
  if (missedFt && (reb || find("OOB")))
    return `${nameOf(missedFt.playerId)} missed a free throw, ${
      reb ? `${reb.type === "OREB" ? "off" : "def"} reb ${nameOf(reb.playerId)}` : "out of bounds"
    }`;

  const labels: Partial<Record<EventType, string>> = {
    MAKE_FT: "made a free throw",
    MISS_FT: "missed a free throw",
    OREB: "offensive rebound",
    DREB: "defensive rebound",
    AST: "assist",
    PASS: "pass",
    BLK: "block",
    TOV: "turnover",
    FOUL: "foul",
    TECH: "technical foul",
    DEFL: "deflection",
    OOB: "ball out of bounds",
  };
  return `${nameOf(main.playerId)} ${labels[main.type] ?? main.type.toLowerCase()}`;
}
