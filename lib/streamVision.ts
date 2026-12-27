import type { EventType, ShotZoneId, Team } from "./stats";
import { SHOT_ZONE_IDS } from "./stats";

export type StreamFrameInput = {
  cameraId: string;
  cameraLabel: string;
  capturedAtMs: number;
  dataUrl: string;
};

export type StreamRosterPlayer = {
  id: number;
  name: string;
  team: Team;
  onCourt: boolean;
  jersey?: string | null;
  nicknames?: string[];
};

export type RecentPassMarker = {
  playerId: number;
  team: Team;
  atMs: number;
};

export type RecentCommittedMarker = {
  playerId: number;
  type: EventType;
  atMs: number;
};

export type DetectedEvent = {
  playerId: number;
  type: EventType;
  zone?: ShotZoneId;
};

export type ConfidenceTier = "high" | "medium" | "low";

export type DetectedPlay = {
  id: string;
  confidence: ConfidenceTier;
  confidenceScore: number;
  summary: string;
  reason: string;
  events: DetectedEvent[];
  capturedAtMs: number;
  previewDataUrl?: string;
};

export const STREAM_EVENT_TYPES: readonly EventType[] = [
  "MAKE2",
  "MISS2",
  "MAKE3",
  "MISS3",
  "MAKE_FT",
  "MISS_FT",
  "PASS",
  "AST",
  "OREB",
  "DREB",
  "STL",
  "BLK",
  "TOV",
  "FOUL",
  "TECH",
  "DEFL",
  "OOB",
  "ZONE",
];

export const PASS_TO_ASSIST_WINDOW_MS = 4_500;

export function buildVisionPrompt(input: {
  roster: StreamRosterPlayer[];
  teamColors: { A: string; B: string };
  recentPlays: string[];
  recentPasses: RecentPassMarker[];
  cameraLabels: string[];
}): string {
  const { roster, teamColors, recentPlays, recentPasses, cameraLabels } = input;
  const formatTeam = (t: Team) => {
    const color = t === "A" ? teamColors.A.trim() : teamColors.B.trim();
    const on = roster.filter((p) => p.team === t && p.onCourt);
    const bench = roster.filter((p) => p.team === t && !p.onCourt);
    const fmtPlayer = (p: StreamRosterPlayer) => {
      const jersey = p.jersey ? `#${p.jersey}` : "no jersey#";
      const nicks = p.nicknames?.length ? ` (aka ${p.nicknames.join(", ")})` : "";
      return `  - id=${p.id}: ${p.name} [${jersey}]${nicks}`;
    };
    return [
      `Team ${t}${color ? ` (Appearance/Color: ${color})` : ""}:`,
      `  On Court:`,
      ...(on.length ? on.map(fmtPlayer) : ["  - (none listed)"]),
      ...(bench.length ? [`  Bench (unlikely unless subbed):`, ...bench.map(fmtPlayer)] : []),
    ].join("\n");
  };

  const nameById = new Map(roster.map((p) => [p.id, p.name]));
  const recentPassText = recentPasses.length
    ? recentPasses
        .map((p) => `${nameById.get(p.playerId) ?? `id=${p.playerId}`} (Team ${p.team})`)
        .join(", ")
    : "none";

  return [
    `You are an expert basketball video stat tracker analyzing sequential frames from ${cameraLabels.length} camera angle(s): ${cameraLabels.join(", ")}.`,
    `Detect ONLY clear basketball actions that actually occur in these frames. Do NOT invent plays if nothing happened or the court is idle.`,
    "",
    formatTeam("A"),
    "",
    formatTeam("B"),
    "",
    `Recently logged plays (do NOT duplicate these if they appear at the very start of the clip):`,
    recentPlays.length ? recentPlays.map((s) => `- ${s}`).join("\n") : "- (none yet)",
    "",
    `Recent passes in the last 4.5s (can trigger an assist if a teammate scores right now): ${recentPassText}`,
    "",
    `Allowed event types:`,
    `- Shots: MAKE2, MISS2, MAKE3, MISS3, MAKE_FT, MISS_FT`,
    `- Shot location (optional ZONE event in the SAME play group as a shot): zone in [${SHOT_ZONE_IDS.join(", ")}]`,
    `- Playmaking: PASS (a player passes to a teammate), AST (assist on a teammate's MAKE2 or MAKE3 in the same play group)`,
    `- Rebounds: OREB (offensive rebound), DREB (defensive rebound)`,
    `- Defense & Errors: STL (steal), BLK (block), DEFL (deflection), TOV (turnover), FOUL (personal foul), TECH (technical foul), OOB (ball out of bounds)`,
    "",
    `Rules:`,
    `1. Every event must reference a valid numeric playerId from the roster above (except OOB which can use the shooter or last toucher's playerId).`,
    `2. If you see a teammate pass the ball and the receiver immediately shoots and scores (MAKE2/MAKE3), include BOTH {playerId: passer, type: "PASS"} and {playerId: passer, type: "AST"} alongside {playerId: shooter, type: "MAKE2"|"MAKE3"}.`,
    `3. If you see a regular pass without an immediate shot, emit a standalone PASS play.`,
    `4. Set confidence="high" and confidenceScore >= 0.80 ONLY when BOTH the basketball outcome AND the specific player identity (via jersey number, position, or team color) are visually clear.`,
    `5. Set confidence="medium" (0.50-0.79) or "low" (<0.50) if the action happened but you are unsure which player on the team did it, or if the rim/ball outcome is partially obscured. State the uncertainty in "reason".`,
    `6. If no clear basketball event happened in this window, return {"plays": []}.`,
  ].join("\n");
}

/**
 * Links a recent PASS from a teammate to an unassisted MAKE2/MAKE3 in the detected plays.
 */
export function inferPassAssists(
  plays: DetectedPlay[],
  roster: StreamRosterPlayer[],
  recentPasses: RecentPassMarker[],
): DetectedPlay[] {
  const byId = new Map(roster.map((p) => [p.id, p]));
  // Track passes seen inside this same batch too
  const batchPasses: RecentPassMarker[] = [...recentPasses];

  return plays.map((play) => {
    const passEvs = play.events.filter((e) => e.type === "PASS");
    for (const pe of passEvs) {
      const passer = byId.get(pe.playerId);
      if (passer) {
        batchPasses.push({ playerId: passer.id, team: passer.team, atMs: play.capturedAtMs });
      }
    }

    const makeEv = play.events.find((e) => e.type === "MAKE2" || e.type === "MAKE3");
    if (!makeEv) return play;
    const alreadyHasAst = play.events.some((e) => e.type === "AST");
    if (alreadyHasAst) return play;

    const shooter = byId.get(makeEv.playerId);
    if (!shooter) return play;

    // Look for the most recent pass from a different player on the same team within the window
    const candidate = [...batchPasses]
      .reverse()
      .find(
        (p) =>
          p.team === shooter.team &&
          p.playerId !== shooter.id &&
          play.capturedAtMs - p.atMs <= PASS_TO_ASSIST_WINDOW_MS &&
          play.capturedAtMs - p.atMs >= -500,
      );

    if (!candidate) return play;
    const passer = byId.get(candidate.playerId);
    const passerFirst = passer?.name.split(/\s+/)[0] ?? "Teammate";

    return {
      ...play,
      events: [...play.events, { playerId: candidate.playerId, type: "AST" }],
      summary: play.summary.includes("ast")
        ? play.summary
        : `${play.summary} (ast ${passerFirst})`,
    };
  });
}

function eventBucket(t: EventType): string {
  switch (t) {
    case "MAKE2":
    case "MISS2":
    case "MAKE3":
    case "MISS3":
      return "SHOT";
    case "MAKE_FT":
    case "MISS_FT":
      return "FT";
    case "OREB":
    case "DREB":
      return "REB";
    case "FOUL":
    case "TECH":
      return "FOUL";
    default:
      return t;
  }
}

/**
 * Checks whether a candidate play duplicates an event committed recently from an overlapping clip.
 */
export function isDuplicatePlay(
  play: DetectedPlay,
  recentCommitted: RecentCommittedMarker[],
  nowMs = play.capturedAtMs,
): boolean {
  const main = play.events.find((e) => e.type !== "ZONE" && e.type !== "AST");
  if (!main) return false;
  const bucket = eventBucket(main.type);
  const windowMs = bucket === "PASS" ? 2_500 : 4_200;

  return recentCommitted.some(
    (r) =>
      r.playerId === main.playerId &&
      eventBucket(r.type) === bucket &&
      Math.abs(nowMs - r.atMs) <= windowMs,
  );
}
