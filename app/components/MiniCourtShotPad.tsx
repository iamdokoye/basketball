"use client";

import { useState } from "react";
import {
  COURT_VIEWBOX,
  COURT_ZONE_SHAPES,
  type ShotZoneId,
} from "@/lib/shotZones";
import { playClang, playSwish } from "@/lib/courtAudio";

export function MiniCourtShotPad({
  shooterName,
  onRecordShot,
}: {
  shooterName: string;
  onRecordShot: (zone: ShotZoneId, made: boolean, pts: 2 | 3) => void;
}) {
  const [shotOutcome, setShotOutcome] = useState<"make" | "miss">("make");

  function handleZoneTap(zone: ShotZoneId, pts: 2 | 3) {
    const isMade = shotOutcome === "make";
    if (isMade) playSwish();
    else playClang();
    onRecordShot(zone, isMade, pts);
  }

  return (
    <div className="glass-2 space-y-3 rounded-3xl p-4">
      {/* Header & Outcome Toggle */}
      <div className="flex items-center justify-between">
        <div>
          <div className="label text-court-ink">Shot Zone Tracker</div>
          <div className="text-xs font-black truncate">{shooterName}</div>
        </div>

        {/* Make / Miss Toggle Buttons */}
        <div className="flex rounded-full bg-black/[0.08] p-1 text-xs font-black">
          <button
            type="button"
            onClick={() => setShotOutcome("make")}
            className={`rounded-full px-3 py-1 transition ${
              shotOutcome === "make"
                ? "bg-win text-white shadow-xs"
                : "text-muted hover:text-ink"
            }`}
          >
            ✓ Make
          </button>
          <button
            type="button"
            onClick={() => setShotOutcome("miss")}
            className={`rounded-full px-3 py-1 transition ${
              shotOutcome === "miss"
                ? "bg-loss text-white shadow-xs"
                : "text-muted hover:text-ink"
            }`}
          >
            ✗ Miss
          </button>
        </div>
      </div>

      {/* Tappable Mini Court Diagram */}
      <div className="relative mx-auto w-full max-w-xs overflow-hidden rounded-2xl bg-paper border border-black/15 p-2">
        <svg viewBox={COURT_VIEWBOX} className="w-full h-auto select-none">
          {/* Court Perimeter */}
          <rect
            x="5"
            y="5"
            width="290"
            height="255"
            rx="8"
            className="fill-none stroke-black/20 stroke-[2]"
          />

          {/* Three-point arc boundaries */}
          <line x1="25" y1="5" x2="25" y2="70" className="stroke-black/20 stroke-[2]" />
          <line x1="275" y1="5" x2="275" y2="70" className="stroke-black/20 stroke-[2]" />
          <path
            d="M 25 70 A 125 110 0 0 0 275 70"
            className="fill-none stroke-black/20 stroke-[2]"
          />

          {/* Key & Basket */}
          <rect
            x="105"
            y="5"
            width="90"
            height="107"
            className="fill-none stroke-black/20 stroke-[2]"
          />
          <circle
            cx="150"
            cy="32"
            r="9"
            className="fill-none stroke-court-soft stroke-[2]"
          />

          {/* TAPPABLE ZONES */}
          {COURT_ZONE_SHAPES.map((z) => {
            const isThree = z.pts === 3;
            const hoverFill = isThree
              ? "group-hover:fill-amber-500/25"
              : z.id === "layup"
                ? "group-hover:fill-win/25"
                : "group-hover:fill-court-soft/30";
            const ptsColor = isThree ? "fill-amber-700" : "fill-court-ink";
            return (
              <g
                key={z.id}
                className="cursor-pointer group"
                onClick={() => handleZoneTap(z.id, z.pts)}
              >
                <path
                  d={z.path}
                  className={`fill-black/[0.03] stroke-black/20 transition stroke-[1.5] ${hoverFill}`}
                />
                <text
                  x={z.labelX}
                  y={z.labelY}
                  textAnchor="middle"
                  className="fill-ink text-[9.5px] font-black pointer-events-none"
                >
                  {z.shortLabel}
                </text>
                <text
                  x={z.labelX}
                  y={z.subY}
                  textAnchor="middle"
                  className={`${ptsColor} text-[8px] font-black pointer-events-none`}
                >
                  +{z.pts}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-center text-[11px] text-muted font-medium">
        Tap court zone to record {shotOutcome === "make" ? "made bucket" : "miss"} from spot.
      </p>
    </div>
  );
}
