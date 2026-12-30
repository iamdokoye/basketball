"use client";

import {
  COURT_VIEWBOX,
  COURT_ZONE_SHAPES,
  type ShotZoneId,
} from "@/lib/shotZones";

export function ShotZoneModal({
  shooterName,
  pts,
  assistedByName,
  onSelectZone,
  onSkip,
}: {
  shooterName: string;
  pts: 2 | 3;
  assistedByName?: string | null;
  onSelectZone: (zone: ShotZoneId) => void;
  onSkip: () => void;
}) {
  const matchingZones = COURT_ZONE_SHAPES.filter((z) => z.pts === pts);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/35 p-3 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onSkip}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Select ${pts}-point shot zone`}
        onClick={(e) => e.stopPropagation()}
        className="glass-3 sheet-up w-full max-w-md space-y-3 rounded-3xl !bg-paper/95 p-4 shadow-xl ring-1 ring-black/10"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="label text-court-ink">
              {pts === 2 ? "2PT Shot Location" : "3PT & Deep 3PT Location"}
            </div>
            <h3 className="text-base font-extrabold tracking-tight text-ink">
              {shooterName} · +{pts} PTS
            </h3>
            <p className="text-xs font-medium text-muted">
              {assistedByName
                ? `Assisted by ${assistedByName} · Tap where the shot was taken`
                : "Unassisted · Tap where the shot was taken"}
            </p>
          </div>
          <button
            type="button"
            onClick={onSkip}
            className="rounded-full bg-black/[0.06] px-3 py-1 text-xs font-bold text-muted hover:text-ink"
          >
            Skip ✕
          </button>
        </div>

        {/* Focused Court SVG showing active zones for 2PT or 3PT */}
        <div className="mx-auto w-full max-w-xs overflow-hidden rounded-2xl border border-black/15 bg-white/80 p-2">
          <svg viewBox={COURT_VIEWBOX} className="h-auto w-full select-none">
            <rect
              x="5"
              y="5"
              width="290"
              height="255"
              rx="8"
              className="fill-none stroke-black/20 stroke-[2]"
            />
            <line x1="25" y1="5" x2="25" y2="70" className="stroke-black/20 stroke-[2]" />
            <line x1="275" y1="5" x2="275" y2="70" className="stroke-black/20 stroke-[2]" />
            <path
              d="M 25 70 A 125 110 0 0 0 275 70"
              className="fill-none stroke-black/20 stroke-[2]"
            />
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

            {COURT_ZONE_SHAPES.map((z) => {
              const active = z.pts === pts;
              if (!active) {
                return (
                  <path
                    key={z.id}
                    d={z.path}
                    className="pointer-events-none fill-black/[0.02] stroke-black/10 opacity-30 stroke-[1]"
                  />
                );
              }
              const fillClass =
                z.id === "layup"
                  ? "fill-win/20 stroke-win/60 group-hover:fill-win/35"
                  : z.isDeep
                    ? "fill-amber-500/15 stroke-amber-500/40 group-hover:fill-amber-500/30"
                    : pts === 3
                      ? "fill-court-soft/20 stroke-court-ink/30 group-hover:fill-court-soft/40"
                      : "fill-court-soft/15 stroke-black/25 group-hover:fill-court-soft/35";
              return (
                <g
                  key={z.id}
                  className="group cursor-pointer"
                  onClick={() => onSelectZone(z.id)}
                >
                  <path
                    d={z.path}
                    className={`transition stroke-[1.75] ${fillClass}`}
                  />
                  <text
                    x={z.labelX}
                    y={z.labelY}
                    textAnchor="middle"
                    className="pointer-events-none fill-ink text-[10px] font-black"
                  >
                    {z.shortLabel}
                  </text>
                  {z.id === "layup" && (
                    <text
                      x={z.labelX}
                      y={z.subY}
                      textAnchor="middle"
                      className="pointer-events-none fill-win text-[7.5px] font-extrabold"
                    >
                      Rim
                    </text>
                  )}
                  {z.isDeep && (
                    <text
                      x={z.labelX}
                      y={z.subY}
                      textAnchor="middle"
                      className="pointer-events-none fill-amber-700 text-[7.5px] font-extrabold"
                    >
                      Deep 3
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* One-tap zone pills for fast mobile scoring */}
        <div className="grid grid-cols-3 gap-1.5">
          {matchingZones.map((z) => (
            <button
              key={z.id}
              type="button"
              onClick={() => onSelectZone(z.id)}
              className={`rounded-xl px-2 py-2 text-xs font-extrabold transition active:scale-95 ${
                z.id === "layup"
                  ? "bg-win/15 text-emerald-900 ring-1 ring-win/35"
                  : z.isDeep
                    ? "bg-amber-500/15 text-amber-900 ring-1 ring-amber-500/35"
                    : "bg-black/[0.05] text-ink ring-1 ring-black/10 hover:bg-court-soft/20"
              }`}
            >
              {z.pillLabel}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
