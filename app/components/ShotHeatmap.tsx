"use client";

import { useState } from "react";
import {
  COURT_VIEWBOX,
  COURT_ZONE_SHAPES,
  type ShotProfile,
  type ShotZoneId,
} from "@/lib/shotZones";

/**
 * Half-court shot chart. It draws only what the play log actually recorded: `taggedFga` counts
 * the shots that carry a real zone. Until someone charts shots (🗺️ Court Shot on the scorekeeper)
 * the card says so instead of showing an invented chart.
 */
export function ShotHeatmap({
  profile,
  label = "Shooting Efficiency",
  title = "Shot Chart & Heatmap",
  subtitle,
}: {
  profile: ShotProfile;
  label?: string;
  title?: string;
  subtitle?: string;
}) {
  const [selectedZone, setSelectedZone] = useState<ShotZoneId>("paint");
  const activeZone = profile.zones[selectedZone];
  const estimated = profile.totalFga - profile.taggedFga;

  const zoneColor = (zoneId: ShotZoneId) => {
    const z = profile.zones[zoneId];
    if (z.fga === 0) return "fill-black/[0.03] stroke-black/15";
    if (z.status === "hot") return "fill-amber-500/30 stroke-amber-500 hover:fill-amber-500/40";
    if (z.status === "cold") return "fill-sky-500/25 stroke-sky-400 hover:fill-sky-500/35";
    return "fill-black/[0.07] stroke-black/20 hover:fill-black/[0.12]";
  };

  if (profile.taggedFga === 0) {
    return (
      <div className="glass-1 space-y-3 rounded-3xl p-5">
        <div>
          <div className="label text-court-ink">{label}</div>
          <h2 className="text-base font-extrabold tracking-tight">{title}</h2>
        </div>
        <div className="rounded-2xl border border-dashed border-black/15 bg-white/40 px-4 py-6 text-center">
          <div className="text-2xl" aria-hidden>
            🗺️
          </div>
          <p className="mt-2 text-sm font-semibold">
            {profile.totalFga === 0
              ? "No shots recorded yet."
              : "No shot locations recorded yet."}
          </p>
          <p className="mx-auto mt-1 max-w-xs text-xs font-medium text-muted">
            {profile.totalFga === 0
              ? "Chart a shot and its spot on the court will appear here."
              : "On the scorekeeper, open Court Shot and tap the spot a shot came from. Every charted shot is then broken down by zone here."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="glass-1 space-y-4 rounded-3xl p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="label text-court-ink">{label}</div>
          <h2 className="text-base font-extrabold tracking-tight">{title}</h2>
          {subtitle && (
            <p className="mt-0.5 text-xs font-medium text-muted">{subtitle}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[11px] font-bold">
          <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-700">
            🔥 Hot
          </span>
          <span className="flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-sky-700">
            ❄️ Cold
          </span>
        </div>
      </div>

      {/* SVG Court Canvas */}
      <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-2xl bg-paper/90 border border-black/10 p-2 shadow-inner">
        <svg viewBox={COURT_VIEWBOX} className="w-full h-auto select-none">
          {/* Court Perimeter */}
          <rect
            x="5"
            y="5"
            width="290"
            height="255"
            rx="10"
            className="fill-none stroke-black/25 stroke-[2]"
          />

          {/* Three-point arc */}
          <line x1="25" y1="5" x2="25" y2="70" className="stroke-black/25 stroke-[2]" />
          <line x1="275" y1="5" x2="275" y2="70" className="stroke-black/25 stroke-[2]" />
          <path
            d="M 25 70 A 125 110 0 0 0 275 70"
            className="fill-none stroke-black/25 stroke-[2]"
          />

          {/* Key / Paint area & Basket */}
          <rect
            x="105"
            y="5"
            width="90"
            height="107"
            className="fill-none stroke-black/25 stroke-[2]"
          />
          <circle
            cx="150"
            cy="32"
            r="10"
            className="fill-none stroke-court-soft stroke-[2.5]"
          />
          <line x1="135" y1="18" x2="165" y2="18" className="stroke-black/40 stroke-[3]" />

          {COURT_ZONE_SHAPES.map((shape) => {
            const stat = profile.zones[shape.id];
            const selected = selectedZone === shape.id;
            return (
              <g
                key={shape.id}
                className="cursor-pointer transition-transform active:scale-[0.99]"
                onClick={() => setSelectedZone(shape.id)}
              >
                <path
                  d={shape.path}
                  className={`${zoneColor(shape.id)} transition-colors duration-200 stroke-[1.75] ${
                    selected ? "stroke-court-ink stroke-[3]" : ""
                  }`}
                />
                <text
                  x={shape.labelX}
                  y={shape.labelY}
                  textAnchor="middle"
                  className="fill-ink text-[10.5px] font-black pointer-events-none"
                >
                  {stat.pct}%
                </text>
                <text
                  x={shape.labelX}
                  y={shape.subY}
                  textAnchor="middle"
                  className="fill-muted text-[8px] font-bold pointer-events-none"
                >
                  {stat.fgm}/{stat.fga}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Zone Detail Card */}
      {activeZone && (
        <div className="rounded-2xl bg-white/70 border border-black/5 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-sm font-black">{activeZone.label}</span>
              <span className="rounded-md bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-bold text-muted">
                {activeZone.pts} PTS
              </span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-black ${
                activeZone.status === "hot"
                  ? "bg-amber-500/20 text-amber-800"
                  : activeZone.status === "cold"
                  ? "bg-sky-500/20 text-sky-800"
                  : "bg-black/[0.06] text-muted"
              }`}
            >
              {activeZone.status === "hot" ? "🔥 Hot Zone" : activeZone.status === "cold" ? "❄️ Cold Zone" : "Average"}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center pt-1 border-t border-black/5 text-xs">
            <div>
              <div className="text-[10px] text-muted font-bold">EFFICIENCY</div>
              <div className="tabular font-black text-base">{activeZone.pct}%</div>
            </div>
            <div>
              <div className="text-[10px] text-muted font-bold">MADE / ATT</div>
              <div className="tabular font-extrabold text-base">
                {activeZone.fgm} / {activeZone.fga}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted font-bold">FREQUENCY</div>
              <div className="tabular font-black text-base">{activeZone.frequency}%</div>
            </div>
          </div>
        </div>
      )}

      {/* Shot Distribution Bar */}
      <div className="space-y-1.5 pt-1">
        <div className="flex justify-between text-xs font-bold text-muted">
          <span>Shot Breakdown</span>
          <span>{profile.totalFga} total shots</span>
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-black/[0.06]">
          <div
            style={{ width: `${profile.distribution.paint}%` }}
            className="bg-court-ink transition-all"
            title={`Paint: ${profile.distribution.paint}%`}
          />
          <div
            style={{ width: `${profile.distribution.midRange}%` }}
            className="bg-court-soft transition-all"
            title={`Mid-Range: ${profile.distribution.midRange}%`}
          />
          <div
            style={{ width: `${profile.distribution.three}%` }}
            className="bg-zinc-700 transition-all"
            title={`3PT: ${profile.distribution.three}%`}
          />
        </div>
        <div className="flex justify-between text-[11px] font-semibold text-muted">
          <span>Paint {profile.distribution.paint}%</span>
          <span>Mid-Range {profile.distribution.midRange}%</span>
          <span>3-Point {profile.distribution.three}%</span>
        </div>
      </div>

      <p className="text-[11px] font-medium text-muted">
        {estimated > 0
          ? `${profile.taggedFga} of ${profile.totalFga} shots charted; the rest are estimated from the league's usual mix.`
          : `All ${profile.taggedFga} shots charted from the floor.`}
      </p>
    </div>
  );
}

/** A compact zone-by-zone split, for comparing two teams (or a team and the league). */
export function ShotZoneTable({
  columns,
}: {
  columns: { label: string; profile: ShotProfile }[];
}) {
  const zones = Object.values(columns[0]?.profile.zones ?? {});
  if (columns.length === 0) return null;
  return (
    <div className="glass-1 space-y-2 rounded-3xl p-4">
      <div className="overflow-x-auto">
        <table className="w-full text-center text-xs">
          <thead>
            <tr className="text-[10px] font-bold uppercase tracking-wider text-muted">
              <th className="py-1 text-left">Zone</th>
              {columns.map((c) => (
                <th key={c.label} className="px-2 py-1">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.04]">
            {zones.map((z) => (
              <tr key={z.id}>
                <td className="py-1.5 text-left font-semibold">{z.label}</td>
                {columns.map((c) => {
                  const zz = c.profile.zones[z.id];
                  return (
                    <td key={c.label} className="tabular px-2 py-1.5 font-bold">
                      {zz.fga === 0 ? (
                        <span className="text-muted">–</span>
                      ) : (
                        <>
                          {zz.pct}%
                          <span className="ml-1 font-medium text-muted">
                            {zz.fgm}/{zz.fga}
                          </span>
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
