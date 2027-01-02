"use client";

import { useState } from "react";
import type { CareerLine } from "@/lib/queries";
import {
  fmtAvg,
  fmtEfg,
  fmtMinutes,
  fmtPct,
  fmtSigned,
  fmtTs,
} from "@/lib/stats";

export type PlayerStatsScope = {
  key: string;
  label: string;
  career: CareerLine;
  pickupCareer?: CareerLine;
  timedCareer?: CareerLine;
};

export type SeasonSplitRow = {
  key: string;
  label: string;
  gp: number;
  wins: number;
  losses: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  fgm: number;
  fga: number;
  plusMinus: number;
  rating: number;
  isCurrent?: boolean;
};

export function PlayerStatsView({
  career,
  pickupCareer,
  timedCareer,
  scopes,
  defaultScopeKey,
  seasonRows,
}: {
  career: CareerLine;
  pickupCareer?: CareerLine;
  timedCareer?: CareerLine;
  scopes?: PlayerStatsScope[];
  defaultScopeKey?: string;
  seasonRows?: SeasonSplitRow[];
}) {
  const [scopeKey, setScopeKey] = useState<string>(
    defaultScopeKey ?? scopes?.[0]?.key ?? "all",
  );
  const [format, setFormat] = useState<"all" | "target" | "timed">("all");
  const [mode, setMode] = useState<"averages" | "totals">("averages");
  const [showAllFields, setShowAllFields] = useState(false);

  const activeScope = scopes?.find((s) => s.key === scopeKey);
  const activeCareer = activeScope?.career ?? career;
  const activePickup = activeScope ? activeScope.pickupCareer : pickupCareer;
  const activeTimed = activeScope ? activeScope.timedCareer : timedCareer;
  const isAllTime = !activeScope || activeScope.key === "all";
  const prevSeasonScope = scopes?.find((s) => s.key !== "all" && s.key !== activeScope?.key && s.career.gp > 0);
  const allTimeScope = scopes?.find((s) => s.key === "all");

  const hasBothFormats = Boolean(
    activePickup &&
      activeTimed &&
      activePickup.gp > 0 &&
      activeTimed.gp > 0,
  );

  const c =
    hasBothFormats && format === "target" && activePickup
      ? activePickup
      : hasBothFormats && format === "timed" && activeTimed
        ? activeTimed
        : activeCareer;

  const gp = c.gp;

  // 12 Standard Per-Game Averages
  const averageCards: { label: string; value: string; sub?: string }[] = [
    { label: "PPG", value: fmtAvg(c.pts, gp), sub: `${c.pts} total pts` },
    { label: "RPG", value: fmtAvg(c.reb, gp), sub: `${c.reb} total reb` },
    { label: "APG", value: fmtAvg(c.ast, gp), sub: `${c.ast} total ast` },
    { label: "SPG", value: fmtAvg(c.stl, gp), sub: `${c.stl} total stl` },
    { label: "BPG", value: fmtAvg(c.blk, gp), sub: `${c.blk} total blk` },
    { label: "TOPG", value: fmtAvg(c.tov, gp), sub: `${c.tov} total tov` },
    { label: "FG%", value: fmtPct(c.fgm, c.fga), sub: `${c.fgm}/${c.fga} FGM` },
    { label: "3P%", value: fmtPct(c.fg3m, c.fg3a), sub: `${c.fg3m}/${c.fg3a} 3PM` },
    { label: "FT%", value: fmtPct(c.ftm, c.fta), sub: `${c.ftm}/${c.fta} FTM` },
    { label: "eFG%", value: fmtEfg(c), sub: "effective FG%" },
    { label: "TS%", value: fmtTs(c), sub: "true shooting" },
    { label: "+/-", value: gp ? fmtSigned(c.plusMinus / gp, 1) : "–", sub: `${fmtSigned(c.plusMinus)} total` },
  ];

  // Comprehensive Total Career / Season Stats for Each Field
  const totalCards: { label: string; value: string; sub?: string }[] = [
    { label: "Total Points", value: c.pts.toLocaleString(), sub: `${fmtAvg(c.pts, gp)} PPG` },
    { label: "Total Rebounds", value: c.reb.toLocaleString(), sub: `${c.oreb} OFF · ${c.dreb} DEF` },
    { label: "Total Assists", value: c.ast.toLocaleString(), sub: `${fmtAvg(c.ast, gp)} APG` },
    { label: "Total Steals", value: c.stl.toLocaleString(), sub: `${fmtAvg(c.stl, gp)} SPG` },
    { label: "Total Blocks", value: c.blk.toLocaleString(), sub: `${fmtAvg(c.blk, gp)} BPG` },
    { label: "Total FGM/FGA", value: `${c.fgm}/${c.fga}`, sub: `${fmtPct(c.fgm, c.fga)} FG%` },
    { label: "Total 3PM/3PA", value: `${c.fg3m}/${c.fg3a}`, sub: `${fmtPct(c.fg3m, c.fg3a)} 3P%` },
    { label: "Total 2PM/2PA", value: `${c.fg2m}/${c.fg2a}`, sub: `${fmtPct(c.fg2m, c.fg2a)} 2P%` },
    { label: "Total FTM/FTA", value: `${c.ftm}/${c.fta}`, sub: `${fmtPct(c.ftm, c.fta)} FT%` },
    { label: "Total Turnovers", value: c.tov.toLocaleString(), sub: `A/TO: ${c.tov ? (c.ast / c.tov).toFixed(2) : c.ast}` },
    { label: "Deflections", value: c.defl.toLocaleString(), sub: `${fmtAvg(c.defl, gp)} DEFL/G` },
    { label: "Personal Fouls", value: (c.pf + (c.tf ?? 0)).toLocaleString(), sub: `${fmtAvg(c.pf + (c.tf ?? 0), gp)} PF/G${(c.tf ?? 0) > 0 ? ` · ${c.tf} tech` : ""}` },
    { label: "Court Minutes", value: fmtMinutes(c.sec), sub: `${gp ? fmtMinutes(c.sec / gp) : "–"} /g` },
    { label: "Cumulative +/-", value: fmtSigned(c.plusMinus), sub: `${gp ? fmtSigned(c.plusMinus / gp, 1) : "–"} /g` },
    { label: "Games Played", value: String(c.gp), sub: `${c.wins}W - ${c.losses}L` },
    { label: "Win Rate", value: `${gp ? Math.round((c.wins / gp) * 100) : 0}%`, sub: `${c.wins} Wins` },
  ];

  const cardsToDisplay = mode === "totals" ? totalCards : averageCards;

  // Breakdown rows grouped by category for the full fields table
  const allFields = [
    {
      category: "Scoring Fields",
      rows: [
        { field: "Points (PTS)", total: c.pts, avg: fmtAvg(c.pts, gp), efficiency: "–" },
        { field: "Field Goals (FGM / FGA)", total: `${c.fgm} / ${c.fga}`, avg: `${fmtAvg(c.fgm, gp)} / ${fmtAvg(c.fga, gp)}`, efficiency: fmtPct(c.fgm, c.fga) },
        { field: "2-Point Shots (2PM / 2PA)", total: `${c.fg2m} / ${c.fg2a}`, avg: `${fmtAvg(c.fg2m, gp)} / ${fmtAvg(c.fg2a, gp)}`, efficiency: fmtPct(c.fg2m, c.fg2a) },
        { field: "3-Point Shots (3PM / 3PA)", total: `${c.fg3m} / ${c.fg3a}`, avg: `${fmtAvg(c.fg3m, gp)} / ${fmtAvg(c.fg3a, gp)}`, efficiency: fmtPct(c.fg3m, c.fg3a) },
        { field: "Free Throws (FTM / FTA)", total: `${c.ftm} / ${c.fta}`, avg: `${fmtAvg(c.ftm, gp)} / ${fmtAvg(c.fta, gp)}`, efficiency: fmtPct(c.ftm, c.fta) },
        { field: "Effective Field Goal % (eFG%)", total: "–", avg: "–", efficiency: fmtEfg(c) },
        { field: "True Shooting % (TS%)", total: "–", avg: "–", efficiency: fmtTs(c) },
      ],
    },
    {
      category: "Rebounding Fields",
      rows: [
        { field: "Total Rebounds (REB)", total: c.reb, avg: fmtAvg(c.reb, gp), efficiency: "–" },
        { field: "Offensive Rebounds (OREB)", total: c.oreb, avg: fmtAvg(c.oreb, gp), efficiency: c.reb ? `${Math.round((c.oreb / c.reb) * 100)}% of reb` : "–" },
        { field: "Defensive Rebounds (DREB)", total: c.dreb, avg: fmtAvg(c.dreb, gp), efficiency: c.reb ? `${Math.round((c.dreb / c.reb) * 100)}% of reb` : "–" },
      ],
    },
    {
      category: "Playmaking & Ball Control",
      rows: [
        { field: "Assists (AST)", total: c.ast, avg: fmtAvg(c.ast, gp), efficiency: "–" },
        { field: "Passes (PASS)", total: c.pass ?? 0, avg: fmtAvg(c.pass ?? 0, gp), efficiency: "–" },
        { field: "Turnovers (TOV)", total: c.tov, avg: fmtAvg(c.tov, gp), efficiency: "–" },
        { field: "Assist / Turnover Ratio", total: c.tov ? (c.ast / c.tov).toFixed(2) : String(c.ast), avg: "–", efficiency: c.tov && c.ast / c.tov >= 2 ? "Elite" : "Standard" },
      ],
    },
    {
      category: "Defense & Hustle Fields",
      rows: [
        { field: "Steals (STL)", total: c.stl, avg: fmtAvg(c.stl, gp), efficiency: "–" },
        { field: "Blocks (BLK)", total: c.blk, avg: fmtAvg(c.blk, gp), efficiency: "–" },
        { field: "Deflections (DEFL)", total: c.defl, avg: fmtAvg(c.defl, gp), efficiency: "–" },
        { field: "Personal Fouls (PF)", total: c.pf, avg: fmtAvg(c.pf, gp), efficiency: "–" },
        { field: "Technical Fouls (TF)", total: c.tf ?? 0, avg: fmtAvg(c.tf ?? 0, gp), efficiency: "–" },
      ],
    },
    {
      category: "Participation & Impact",
      rows: [
        { field: "Games Played (GP)", total: c.gp, avg: "–", efficiency: "–" },
        { field: "Win - Loss Record (W-L)", total: `${c.wins} - ${c.losses}`, avg: "–", efficiency: `${gp ? Math.round((c.wins / gp) * 100) : 0}% Win Rate` },
        { field: "Total Court Time", total: fmtMinutes(c.sec), avg: gp ? fmtMinutes(c.sec / gp) : "–", efficiency: "–" },
        { field: "Cumulative Plus/Minus (+/-)", total: fmtSigned(c.plusMinus), avg: gp ? fmtSigned(c.plusMinus / gp, 1) : "–", efficiency: c.plusMinus > 0 ? "Positive Net" : "–" },
      ],
    },
  ];

  return (
    <div className="space-y-3.5">
      {/* Season / All-time Switcher */}
      {scopes && scopes.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <nav
            aria-label="Season stats filter"
            className="flex flex-wrap gap-1.5"
          >
            {scopes.map((s) => {
              const selected = s.key === (activeScope?.key ?? "all");
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => {
                    setScopeKey(s.key);
                    setFormat("all");
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition active:scale-95 ${
                    selected
                      ? "bg-court-ink text-white shadow-xs"
                      : "glass-1 text-muted hover:text-ink"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>
          <span className="text-[11px] font-semibold text-muted">
            {isAllTime
              ? "All-time totals & averages"
              : `${activeScope.label} season · resets Jan 1`}
          </span>
        </div>
      )}

      {/* Format & Mode Switchers */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="label text-xs">
          {isAllTime ? "All-Time Stats" : `${activeScope.label} Season Stats`}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Format Switcher (Only visible when player has participated in multiple formats) */}
          {hasBothFormats && (
            <div className="flex rounded-full bg-black/[0.06] p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setFormat("all")}
                className={`rounded-full px-2.5 py-1 transition-all ${
                  format === "all"
                    ? "bg-ink text-paper shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                All ({activeCareer.gp})
              </button>
              <button
                type="button"
                onClick={() => setFormat("target")}
                className={`rounded-full px-2.5 py-1 transition-all ${
                  format === "target"
                    ? "bg-court-ink text-white shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                First to 20 ({activePickup?.gp})
              </button>
              <button
                type="button"
                onClick={() => setFormat("timed")}
                className={`rounded-full px-2.5 py-1 transition-all ${
                  format === "timed"
                    ? "bg-amber-600 text-white shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                Timed ({activeTimed?.gp})
              </button>
            </div>
          )}

          {/* Segmented Switcher (Avg vs Totals) */}
          <div className="flex rounded-full bg-black/[0.06] p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMode("averages")}
              className={`rounded-full px-3 py-1 transition-all ${
                mode === "averages"
                  ? "bg-ink text-paper shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              Per Game (Avg)
            </button>
            <button
              type="button"
              onClick={() => setMode("totals")}
              className={`rounded-full px-3 py-1 transition-all ${
                mode === "totals"
                  ? "bg-court-ink text-white shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              Totals (All Fields)
            </button>
          </div>

          {/* Toggle Full Fields Table */}
          <button
            type="button"
            onClick={() => setShowAllFields(!showAllFields)}
            className="rounded-full bg-black/[0.05] px-3 py-1 text-xs font-bold text-muted hover:bg-black/10 hover:text-ink transition"
          >
            {showAllFields ? "Hide Breakdown" : "All Fields Breakdown"}
          </button>
        </div>
      </div>

      {hasBothFormats && (
        <p className="px-1 text-[11px] text-muted">
          {format === "target" && (
            <span>Showing stats from <strong>First to 20 pickup games only</strong> ({activePickup?.gp} games).</span>
          )}
          {format === "timed" && (
            <span>Showing stats from <strong>Timed regulation games only</strong> ({activeTimed?.gp} games).</span>
          )}
          {format === "all" && (
            <span>Combined {isAllTime ? "career" : `${activeScope.label} season`} across all formats ({activePickup?.gp} pickup games, {activeTimed?.gp} timed games).</span>
          )}
        </p>
      )}

      {!isAllTime && activeCareer.gp === 0 && (
        <div className="glass-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs text-muted">
          <span>
            No games played in <strong className="text-ink">{activeScope.label}</strong> yet. Season stats reset on Jan 1.
          </span>
          <div className="flex flex-wrap gap-1.5">
            {prevSeasonScope && (
              <button
                type="button"
                onClick={() => {
                  setScopeKey(prevSeasonScope.key);
                  setFormat("all");
                }}
                className="rounded-full bg-court-ink px-3 py-1 text-[11px] font-bold text-white active:scale-95"
              >
                View {prevSeasonScope.label}
              </button>
            )}
            {allTimeScope && allTimeScope.career.gp > 0 && (
              <button
                type="button"
                onClick={() => {
                  setScopeKey("all");
                  setFormat("all");
                }}
                className="rounded-full bg-black/[0.06] px-3 py-1 text-[11px] font-bold text-ink active:scale-95"
              >
                View All time
              </button>
            )}
          </div>
        </div>
      )}

      {/* Dynamic Stat Cards Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
        {cardsToDisplay.map((card) => (
          <div
            key={card.label}
            className={`glass-1 flex flex-col justify-between rounded-2xl p-3 text-center transition-all ${
              mode === "totals" ? "border border-court-soft/30 hover:border-court-ink/40" : ""
            }`}
          >
            <div className="tabular text-2xl font-black tracking-tight text-ink">
              {card.value}
            </div>
            <div className="mt-0.5">
              <div className="label text-muted text-[10px] sm:text-xs">
                {card.label}
              </div>
              {card.sub && (
                <div className="text-[10px] font-semibold text-court-ink truncate">
                  {card.sub}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Comprehensive All-Fields Breakdown Table */}
      {showAllFields && (
        <div className="glass-1 space-y-4 rounded-3xl p-4 sm:p-6 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center justify-between border-b border-black/5 pb-2">
            <div>
              <h3 className="text-base font-extrabold text-ink">
                Complete Statistical Fields Breakdown
              </h3>
              <p className="text-xs text-muted">
                {isAllTime ? "All-time" : `${activeScope.label} season`} totals, per-game averages, and shooting splits for every tracked metric.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            {allFields.map((group) => (
              <div key={group.category} className="space-y-1.5">
                <div className="label text-[11px] text-court-ink">{group.category}</div>
                <div className="overflow-x-auto rounded-2xl border border-black/5 bg-white/60">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-black/5 bg-black/[0.02] text-muted">
                        <th className="px-3 py-2 font-bold">Field Metric</th>
                        <th className="px-3 py-2 text-right font-bold text-ink">Total Stat</th>
                        <th className="px-3 py-2 text-right font-bold text-muted">Per Game</th>
                        <th className="px-3 py-2 text-right font-bold text-muted">Efficiency / Split</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/5">
                      {group.rows.map((row) => (
                        <tr key={row.field} className="hover:bg-black/[0.02] transition-colors">
                          <td className="px-3 py-2 font-semibold text-ink">{row.field}</td>
                          <td className="px-3 py-2 text-right font-black tabular text-court-ink">
                            {row.total}
                          </td>
                          <td className="px-3 py-2 text-right font-medium tabular text-muted">
                            {row.avg}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular text-muted">
                            {row.efficiency}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Season-by-season splits + All-time row (NBA / FIBA style) */}
      {seasonRows && seasonRows.length > 0 && (
        <section className="space-y-2 pt-2">
          <div className="flex items-baseline justify-between px-1">
            <h3 className="label">Season by season</h3>
            <span className="text-[11px] font-semibold text-muted">
              Tap a row to view details
            </span>
          </div>
          <div className="glass-2 overflow-hidden rounded-2xl">
            <div className="overflow-x-auto">
              <table className="tabular w-full whitespace-nowrap text-xs">
                <thead>
                  <tr className="label text-muted">
                    <th className="sticky-cell px-3 py-2.5 text-left font-semibold">
                      Season
                    </th>
                    <th className="px-2 py-2.5 text-right font-semibold">GP</th>
                    <th className="px-2 py-2.5 text-right font-semibold">W-L</th>
                    <th className="px-2 py-2.5 text-right font-semibold">PPG</th>
                    <th className="px-2 py-2.5 text-right font-semibold">RPG</th>
                    <th className="px-2 py-2.5 text-right font-semibold">APG</th>
                    <th className="px-2 py-2.5 text-right font-semibold">SPG</th>
                    <th className="px-2 py-2.5 text-right font-semibold">BPG</th>
                    <th className="px-2 py-2.5 text-right font-semibold">FG%</th>
                    <th className="px-2 py-2.5 text-right font-semibold">+/-</th>
                    <th className="px-3 py-2.5 text-right font-semibold">RTG</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06]">
                  {seasonRows.map((row) => {
                    const selected = row.key === (activeScope?.key ?? "all");
                    const isAll = row.key === "all";
                    return (
                      <tr
                        key={row.key}
                        onClick={() => {
                          if (scopes?.some((s) => s.key === row.key)) {
                            setScopeKey(row.key);
                            setFormat("all");
                          }
                        }}
                        className={`cursor-pointer transition-colors hover:bg-black/[0.03] ${
                          isAll
                            ? "border-t-2 border-black/10 bg-black/[0.025] font-bold"
                            : selected
                              ? "bg-court-soft/10"
                              : ""
                        }`}
                      >
                        <td className="sticky-cell px-3 py-2.5 font-bold text-ink">
                          <span className="inline-flex items-center gap-1.5">
                            <span>{row.label}</span>
                            {row.isCurrent && (
                              <span className="rounded-full bg-court-ink/10 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-court-ink">
                                now
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right">{row.gp}</td>
                        <td className="px-2 py-2.5 text-right">
                          {row.wins}-{row.losses}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold">
                          {fmtAvg(row.pts, row.gp)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtAvg(row.reb, row.gp)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtAvg(row.ast, row.gp)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtAvg(row.stl, row.gp)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtAvg(row.blk, row.gp)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtPct(row.fgm, row.fga)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {row.gp > 0 ? fmtSigned(row.plusMinus / row.gp, 1) : "–"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-court-ink">
                          {row.gp > 0 ? row.rating.toFixed(1) : "–"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
