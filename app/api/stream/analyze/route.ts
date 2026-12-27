import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { isShotZone } from "@/lib/shotZones";
import {
  buildVisionPrompt,
  inferPassAssists,
  STREAM_EVENT_TYPES,
  type ConfidenceTier,
  type DetectedEvent,
  type DetectedPlay,
  type RecentPassMarker,
  type StreamFrameInput,
  type StreamRosterPlayer,
} from "@/lib/streamVision";
import type { EventType } from "@/lib/stats";

export const dynamic = "force-dynamic";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    plays: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          confidence: {
            type: "STRING",
            enum: ["high", "medium", "low"],
          },
          confidenceScore: { type: "NUMBER" },
          summary: { type: "STRING" },
          reason: { type: "STRING" },
          events: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                playerId: { type: "INTEGER" },
                type: {
                  type: "STRING",
                  enum: [...STREAM_EVENT_TYPES],
                },
                zone: {
                  type: "STRING",
                  enum: [
                    "paint",
                    "mid_left",
                    "mid_right",
                    "three_left",
                    "three_right",
                    "three_top",
                  ],
                },
              },
              required: ["playerId", "type"],
            },
          },
        },
        required: ["confidence", "confidenceScore", "summary", "reason", "events"],
      },
    },
  },
  required: ["plays"],
};

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  return { mimeType: m[1] === "image/jpg" ? "image/jpeg" : m[1], data: m[2] };
}

export async function POST(req: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({
      ok: false,
      configured: false,
      error: "Gemini Vision API is not configured.",
      setup:
        "Add GEMINI_API_KEY (and optional GEMINI_VISION_MODEL) to .env.local or your host environment variables to enable AI camera play detection.",
    });
  }

  let body: {
    gameId?: number;
    frames?: StreamFrameInput[];
    roster?: StreamRosterPlayer[];
    teamColors?: { A?: string; B?: string };
    recentPlays?: string[];
    recentPasses?: RecentPassMarker[];
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const gameId = Number(body.gameId);
  const frames = Array.isArray(body.frames) ? body.frames.slice(0, 12) : [];
  const roster = Array.isArray(body.roster) ? body.roster : [];

  if (!Number.isSafeInteger(gameId) || gameId <= 0 || frames.length === 0 || roster.length === 0) {
    return NextResponse.json(
      { ok: false, configured: true, error: "Missing gameId, frames, or roster." },
      { status: 400 },
    );
  }

  // Verify the game exists and is live
  const { data: game } = await db()
    .from("games")
    .select("status")
    .eq("id", gameId)
    .maybeSingle();
  if (!game || game.status !== "live") {
    return NextResponse.json(
      { ok: false, configured: true, error: "Game is not live." },
      { status: 409 },
    );
  }

  const validPlayerIds = new Set(roster.map((p) => p.id));
  const cameraLabels = [...new Set(frames.map((f) => f.cameraLabel || f.cameraId))];
  const sortedFrames = [...frames].sort((a, b) => a.capturedAtMs - b.capturedAtMs);
  const t0 = sortedFrames[0]?.capturedAtMs ?? Date.now();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: buildVisionPrompt({
        roster,
        teamColors: {
          A: body.teamColors?.A ?? "",
          B: body.teamColors?.B ?? "",
        },
        recentPlays: Array.isArray(body.recentPlays) ? body.recentPlays.slice(0, 6) : [],
        recentPasses: Array.isArray(body.recentPasses) ? body.recentPasses.slice(0, 6) : [],
        cameraLabels,
      }),
    },
  ];

  let attachedFrames = 0;
  for (const frame of sortedFrames) {
    const parsed = parseDataUrl(frame.dataUrl);
    if (!parsed) continue;
    const offsetSec = ((frame.capturedAtMs - t0) / 1000).toFixed(1);
    parts.push({
      text: `Frame [Camera: ${frame.cameraLabel || frame.cameraId}, t=+${offsetSec}s]`,
    });
    parts.push({ inlineData: parsed });
    attachedFrames++;
  }

  if (attachedFrames === 0) {
    return NextResponse.json(
      { ok: false, configured: true, error: "No valid JPEG/PNG frames in request." },
      { status: 400 },
    );
  }

  const model = process.env.GEMINI_VISION_MODEL || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  try {
    const tStart = Date.now();
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => "");
      return NextResponse.json({
        ok: false,
        configured: true,
        error: `Gemini API error (${upstream.status}): ${errText.slice(0, 240) || upstream.statusText}`,
      });
    }

    const raw = (await upstream.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = raw.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    let parsedJson: { plays?: unknown[] } = {};
    try {
      parsedJson = JSON.parse(text) as { plays?: unknown[] };
    } catch {
      parsedJson = { plays: [] };
    }

    const allowedSet = new Set<string>(STREAM_EVENT_TYPES);
    const previewDataUrl = sortedFrames[sortedFrames.length - 1]?.dataUrl;
    const capturedAtMs = sortedFrames[sortedFrames.length - 1]?.capturedAtMs ?? Date.now();

    const cleaned: DetectedPlay[] = [];
    for (const item of Array.isArray(parsedJson.plays) ? parsedJson.plays : []) {
      if (!item || typeof item !== "object") continue;
      const p = item as Record<string, unknown>;
      const rawEvents = Array.isArray(p.events) ? p.events : [];
      const validEvents: DetectedEvent[] = [];

      for (const ev of rawEvents) {
        if (!ev || typeof ev !== "object") continue;
        const e = ev as Record<string, unknown>;
        const playerId = Number(e.playerId);
        const type = typeof e.type === "string" ? e.type : "";
        if (!validPlayerIds.has(playerId) || !allowedSet.has(type)) continue;
        const zone = typeof e.zone === "string" && isShotZone(e.zone) ? e.zone : undefined;

        // If Gemini attached zone directly to a shot event, split out the ZONE event as Scorekeeper expects
        if (zone && (type === "MAKE2" || type === "MISS2" || type === "MAKE3" || type === "MISS3")) {
          validEvents.push({ playerId, type: type as EventType });
          validEvents.push({ playerId, type: "ZONE", zone });
        } else if (type === "ZONE" && zone) {
          validEvents.push({ playerId, type: "ZONE", zone });
        } else if (type !== "ZONE") {
          validEvents.push({ playerId, type: type as EventType });
        }
      }

      if (validEvents.length === 0) continue;
      // Avoid empty ZONE-only plays
      if (validEvents.every((e) => e.type === "ZONE")) continue;

      const score = Math.max(0, Math.min(1, Number(p.confidenceScore) || 0.5));
      const conf: ConfidenceTier =
        p.confidence === "high" || p.confidence === "medium" || p.confidence === "low"
          ? p.confidence
          : score >= 0.8
            ? "high"
            : score >= 0.5
              ? "medium"
              : "low";

      cleaned.push({
        id: crypto.randomUUID(),
        confidence: conf,
        confidenceScore: score,
        summary: String(p.summary ?? "Detected play").slice(0, 140),
        reason: String(p.reason ?? "").slice(0, 220),
        events: validEvents.slice(0, 8),
        capturedAtMs,
        previewDataUrl,
      });
    }

    const withAssists = inferPassAssists(
      cleaned,
      roster,
      Array.isArray(body.recentPasses) ? body.recentPasses : [],
    );

    return NextResponse.json({
      ok: true,
      configured: true,
      model,
      ms: Date.now() - tStart,
      plays: withAssists,
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      configured: true,
      error:
        err instanceof Error ? err.message : "Could not reach Gemini Vision API.",
    });
  }
}
