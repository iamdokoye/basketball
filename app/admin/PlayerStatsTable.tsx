"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  updatePlayerAttributes,
  updatePlayerPhysicals,
  updatePlayerRole3v3,
} from "@/lib/actions";
import {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_META,
  ROLE_3V3_KEYS,
  ROLE_3V3_META,
  cmToFeetInches,
  feetInchesToCmKeeping,
  formatHeightShort,
  type AttributeKey,
  type AttributePillarKey,
  type PlayerAttributeOverrides,
  type PlayerAttributes,
  type Role3v3,
  type RoleScores,
} from "@/lib/attributes";

const PILLAR_GROUPS: { label: AttributePillarKey; short: string; count: number }[] = [
  { label: "Scoring", short: "Scoring", count: 3 },
  { label: "Playmaking", short: "Playmaking", count: 2 },
  { label: "Defense & Glass", short: "Defense & Glass", count: 3 },
  { label: "Athleticism", short: "Athleticism", count: 4 },
];

export type AdminPlayerRow = {
  id: number;
  name: string;
  archived: boolean;
  injured: boolean;
  jersey: string | null;
  gp: number;
  wins: number;
  losses: number;
  rating: number;
  strength: number;
  heightCm: number | null;
  weightKg: number | null;
  wingspanCm: number | null;
  /** False when there are no games or manual ratings yet: role and versatility show as unrated. */
  rated: boolean;
  role3v3: Role3v3;
  derivedRole3v3: Role3v3;
  role3v3Override: Role3v3 | null;
  versatility: number;
  roleScores: RoleScores;
  derived: PlayerAttributes;
  effective: PlayerAttributes;
  overrides: PlayerAttributeOverrides;
  pts: number;
  fgm: number;
  fga: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  sec: number;
};

type ViewTab = "scouting" | "box";
type SortCol =
  | "name"
  | "gp"
  | "rating"
  | "strength"
  | "height"
  | "weight"
  | "role"
  | "versatility"
  | AttributeKey
  | "ppg"
  | "pts"
  | "fgPct"
  | "fg3Pct"
  | "rpg"
  | "apg"
  | "stl"
  | "blk"
  | "tov"
  | "mpg";

/** A role worth showing: set by an admin, or worked out from real ratings. */
function hasRole(r: AdminPlayerRow): boolean {
  return r.rated || r.role3v3Override !== null;
}

function pct(m: number, a: number): number {
  return a > 0 ? (m / a) * 100 : -1;
}

function fmtPct(m: number, a: number): string {
  return a > 0 ? `${Math.round((m / a) * 100)}%` : "–";
}

function attrTone(v: number): string {
  if (v >= 7.5) return "text-win font-extrabold";
  if (v >= 6.0) return "text-court-ink font-bold";
  if (v <= 4.0) return "text-loss/80 font-semibold";
  return "text-ink font-semibold";
}

function ratingTone(v: number): string {
  if (v >= 7.8) return "text-win font-extrabold";
  if (v >= 7.0) return "text-court-ink font-bold";
  if (v < 6.4) return "text-loss/80 font-semibold";
  return "text-ink font-bold";
}

function SortHeader({
  col,
  label,
  title,
  align = "right",
  sortCol,
  sortAsc,
  onSort,
}: {
  col: SortCol;
  label: string;
  title?: string;
  align?: "left" | "right";
  sortCol: SortCol;
  sortAsc: boolean;
  onSort: (col: SortCol) => void;
}) {
  return (
    <th
      title={title}
      onClick={() => onSort(col)}
      className={`cursor-pointer select-none whitespace-nowrap px-2 py-2.5 text-[11px] font-bold uppercase tracking-wider text-muted transition hover:text-ink ${
        align === "left" ? "text-left" : "text-right"
      }`}
    >
      {label}
      {sortCol === col && (
        <span className="ml-0.5 text-court-ink">{sortAsc ? "↑" : "↓"}</span>
      )}
    </th>
  );
}

export function PlayerStatsTable({ rows }: { rows: AdminPlayerRow[] }) {
  const [tab, setTab] = useState<ViewTab>("scouting");
  const [showArchived, setShowArchived] = useState(false);
  const [sortCol, setSortCol] = useState<SortCol>("strength");
  const [sortAsc, setSortAsc] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  // Editor state for the expanded row
  const [feet, setFeet] = useState("");
  const [inches, setInches] = useState("");
  const [wsFeet, setWsFeet] = useState("");
  const [wsInches, setWsInches] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [roleOverride, setRoleOverride] = useState<string>("");
  const [draftAttrs, setDraftAttrs] = useState<Record<AttributeKey, string>>(
    {} as Record<AttributeKey, string>,
  );
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function openEdit(r: AdminPlayerRow) {
    if (editingId === r.id) {
      setEditingId(null);
      return;
    }
    const fi = r.heightCm ? cmToFeetInches(r.heightCm) : null;
    setFeet(fi ? String(fi.feet) : "");
    setInches(fi ? String(fi.inches) : "");
    const ws = r.wingspanCm ? cmToFeetInches(r.wingspanCm) : null;
    setWsFeet(ws ? String(ws.feet) : "");
    setWsInches(ws ? String(ws.inches) : "");
    setWeightKg(r.weightKg ? String(r.weightKg) : "");
    setRoleOverride(r.role3v3Override ?? "");
    const attrs = {} as Record<AttributeKey, string>;
    for (const k of ATTRIBUTE_KEYS) {
      attrs[k] = r.overrides[k] !== undefined ? String(r.overrides[k]) : "";
    }
    setDraftAttrs(attrs);
    setStatusMsg(null);
    setEditingId(r.id);
  }

  function handleSort(col: SortCol) {
    if (sortCol === col) {
      setSortAsc((a) => !a);
    } else {
      setSortCol(col);
      setSortAsc(col === "name");
    }
  }

  const visibleRows = useMemo(() => {
    const filtered = showArchived ? rows : rows.filter((r) => !r.archived);
    const val = (r: AdminPlayerRow): number | string => {
      switch (sortCol) {
        case "name":
          return r.name.toLowerCase();
        case "gp":
          return r.gp;
        case "rating":
          return r.rating;
        case "strength":
          return r.strength;
        case "height":
          return r.heightCm ?? -1;
        case "weight":
          return r.weightKg ?? -1;
        case "role":
          return hasRole(r) ? ROLE_3V3_META[r.role3v3].short : "";
        case "versatility":
          return r.rated ? r.versatility : -1;
        case "ppg":
          return r.gp > 0 ? r.pts / r.gp : -1;
        case "pts":
          return r.pts;
        case "fgPct":
          return pct(r.fgm, r.fga);
        case "fg3Pct":
          return pct(r.fg3m, r.fg3a);
        case "rpg":
          return r.gp > 0 ? r.reb / r.gp : -1;
        case "apg":
          return r.gp > 0 ? r.ast / r.gp : -1;
        case "stl":
          return r.stl;
        case "blk":
          return r.blk;
        case "tov":
          return r.tov;
        case "mpg":
          return r.gp > 0 ? r.sec / r.gp : -1;
        default:
          return r.effective[sortCol];
      }
    };

    return [...filtered].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (typeof va === "string" && typeof vb === "string") {
        return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      const diff = Number(va) - Number(vb);
      return sortAsc ? diff : -diff;
    });
  }, [rows, showArchived, sortCol, sortAsc]);

  function saveRow(r: AdminPlayerRow) {
    setStatusMsg(null);
    let nextHeight: number | null = null;
    if (feet.trim() !== "" || inches.trim() !== "") {
      const f = Number(feet);
      const i = inches.trim() === "" ? 0 : Number(inches);
      if (!Number.isInteger(f) || !Number.isInteger(i) || f < 4 || f > 7 || i < 0 || i > 11) {
        setStatusMsg({ ok: false, text: "Enter valid feet (4–7) and inches (0–11)." });
        return;
      }
      nextHeight = feetInchesToCmKeeping(f, i, r.heightCm);
    }

    let nextWingspan: number | null = null;
    if (wsFeet.trim() !== "" || wsInches.trim() !== "") {
      const wf = Number(wsFeet);
      const wi = wsInches.trim() === "" ? 0 : Number(wsInches);
      if (!Number.isInteger(wf) || !Number.isInteger(wi) || wf < 4 || wf > 8 || wi < 0 || wi > 11) {
        setStatusMsg({ ok: false, text: "Enter valid wingspan feet (4–8) and inches (0–11)." });
        return;
      }
      nextWingspan = feetInchesToCmKeeping(wf, wi, r.wingspanCm);
    }

    let nextWeight: number | null = null;
    if (weightKg.trim() !== "") {
      const w = Number(weightKg);
      if (!Number.isFinite(w) || w < 35 || w > 220) {
        setStatusMsg({ ok: false, text: "Weight must be 35–220 kg." });
        return;
      }
      nextWeight = Math.round(w * 10) / 10;
    }

    const payload: Record<string, number | null> = {};
    for (const k of ATTRIBUTE_KEYS) {
      const raw = (draftAttrs[k] ?? "").trim();
      if (raw === "") {
        payload[k] = null;
      } else {
        const num = Number(raw);
        if (!Number.isFinite(num) || num < 1 || num > 10) {
          setStatusMsg({
            ok: false,
            text: `${ATTRIBUTE_META[k].label} must be between 1 and 10 (or blank for auto).`,
          });
          return;
        }
        payload[k] = Math.round(num * 10) / 10;
      }
    }

    const nextRole = roleOverride.trim() === "" ? null : roleOverride.trim();

    startTransition(async () => {
      const [pRes, aRes, rRes] = await Promise.all([
        updatePlayerPhysicals(r.id, nextHeight, nextWeight, nextWingspan),
        updatePlayerAttributes(r.id, payload),
        updatePlayerRole3v3(r.id, nextRole),
      ]);
      if (!pRes.ok) {
        setStatusMsg({ ok: false, text: pRes.error });
        return;
      }
      if (!aRes.ok) {
        setStatusMsg({ ok: false, text: aRes.error });
        return;
      }
      if (!rRes.ok) {
        setStatusMsg({ ok: false, text: rRes.error });
        return;
      }
      setStatusMsg({ ok: true, text: `Saved ${r.name}.` });
      setEditingId(null);
    });
  }

  function clearOverrides(r: AdminPlayerRow) {
    setStatusMsg(null);
    startTransition(async () => {
      const [aRes, rRes] = await Promise.all([
        updatePlayerAttributes(r.id, null),
        updatePlayerRole3v3(r.id, null),
      ]);
      if (!aRes.ok) {
        setStatusMsg({ ok: false, text: aRes.error });
        return;
      }
      if (!rRes.ok) {
        setStatusMsg({ ok: false, text: rRes.error });
        return;
      }
      const blank = {} as Record<AttributeKey, string>;
      for (const k of ATTRIBUTE_KEYS) blank[k] = "";
      setDraftAttrs(blank);
      setRoleOverride("");
      setStatusMsg({ ok: true, text: `Reset ${r.name} to stat-derived baseline.` });
      setEditingId(null);
    });
  }

  const editingPlayer = visibleRows.find((r) => r.id === editingId) ?? null;

  return (
    <section className="glass-1 space-y-4 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="label text-muted">Admin scouting &amp; stats</div>
          <h2 className="text-lg font-extrabold tracking-tight text-ink">
            All Players ({visibleRows.length})
          </h2>
          <p className="text-xs text-muted">
            Click any column to sort. Highlighted ratings have manual overrides; others are auto-derived from a 5.0 baseline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl bg-black/[0.06] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTab("scouting")}
              className={`rounded-lg px-3 py-1.5 transition ${
                tab === "scouting" ? "bg-white text-ink shadow-2xs" : "text-muted hover:text-ink"
              }`}
            >
              Scouting &amp; Size
            </button>
            <button
              type="button"
              onClick={() => setTab("box")}
              className={`rounded-lg px-3 py-1.5 transition ${
                tab === "box" ? "bg-white text-ink shadow-2xs" : "text-muted hover:text-ink"
              }`}
            >
              Career Stats
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 rounded-full bg-black/[0.04] px-3 py-1.5 text-xs font-semibold text-muted">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-court-ink"
            />
            Archived
          </label>
        </div>
      </div>

      {statusMsg && (
        <p
          className={`rounded-xl px-3 py-2 text-xs font-semibold ${
            statusMsg.ok ? "bg-win/10 text-win" : "bg-loss/10 text-loss"
          }`}
        >
          {statusMsg.text}
        </p>
      )}

      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full border-collapse text-xs">
          <thead>
            {tab === "scouting" && (
              <tr className="border-b border-black/5 text-[10px] font-bold uppercase tracking-wider text-muted/80">
                <th colSpan={8} className="px-2 pt-1.5 text-left font-semibold">
                  Profile &amp; 3v3 Role
                </th>
                {PILLAR_GROUPS.map((pg) => (
                  <th
                    key={pg.label}
                    colSpan={pg.count}
                    className="border-l border-black/10 px-2 pt-1.5 text-center text-court-ink"
                  >
                    {pg.short}
                  </th>
                ))}
                <th />
              </tr>
            )}
            <tr className="border-b border-black/10">
              <SortHeader col="name" label="Player" align="left" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
              <SortHeader col="gp" label="GP" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
              <SortHeader col="rating" label="RTG" title="Average game rating" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
              {tab === "scouting" ? (
                <>
                  <SortHeader col="strength" label="STR" title="Blended team-balancer strength (before same-day fatigue, which the team builder adds)" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="role" label="ROLE" title="3v3 pickup role (HDL / WNG / BIG / ANY)" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="versatility" label="VRS" title="Versatility metric (1–10): multi-role floor, pillar balance & switchability" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="height" label="HT" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="weight" label="WT" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  {ATTRIBUTE_KEYS.map((k) => (
                    <SortHeader
                      key={k}
                      col={k}
                      label={ATTRIBUTE_META[k].short}
                      title={ATTRIBUTE_META[k].label}
                      sortCol={sortCol}
                      sortAsc={sortAsc}
                      onSort={handleSort}
                    />
                  ))}
                  <th className="px-2 py-2.5 text-right text-[11px] font-bold uppercase tracking-wider text-muted">
                    Edit
                  </th>
                </>
              ) : (
                <>
                  <th className="px-2 py-2.5 text-right text-[11px] font-bold uppercase tracking-wider text-muted">
                    W-L
                  </th>
                  <SortHeader col="pts" label="PTS" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="ppg" label="PPG" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="fgPct" label="FG%" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="fg3Pct" label="3P%" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="rpg" label="RPG" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="apg" label="APG" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="stl" label="STL" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="blk" label="BLK" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="tov" label="TOV" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                  <SortHeader col="mpg" label="MIN/G" sortCol={sortCol} sortAsc={sortAsc} onSort={handleSort} />
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5">
            {visibleRows.map((r) => (
              <tr
                key={r.id}
                className={`transition hover:bg-black/[0.02] ${
                  editingId === r.id ? "bg-court-soft/15" : ""
                }`}
              >
                <td className="whitespace-nowrap py-2.5 pr-3 text-left font-bold">
                  <Link
                    href={`/players/${r.id}`}
                    className="text-ink hover:text-court-ink hover:underline"
                  >
                    {r.name}
                  </Link>
                  {r.jersey && (
                    <span className="ml-1 text-[10px] font-extrabold text-court-ink">
                      #{r.jersey}
                    </span>
                  )}
                  {r.injured && (
                    <span className="ml-1 rounded bg-rose-500/15 px-1 text-[10px] font-bold text-rose-700">
                      INJ
                    </span>
                  )}
                  {r.archived && (
                    <span className="ml-1 rounded bg-black/10 px-1 text-[10px] font-semibold text-muted">
                      ARC
                    </span>
                  )}
                </td>
                <td className="tabular px-2 py-2.5 text-right text-muted">{r.gp}</td>
                <td
                  className={`tabular px-2 py-2.5 text-right ${
                    r.gp > 0 ? ratingTone(r.rating) : "text-muted"
                  }`}
                >
                  {r.gp > 0 ? r.rating.toFixed(1) : "–"}
                </td>

                {tab === "scouting" ? (
                  <>
                    <td
                      className={`tabular px-2 py-2.5 text-right ${ratingTone(r.strength)}`}
                    >
                      {r.strength.toFixed(2)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right">
                      {hasRole(r) ? (
                      <span
                        title={`${ROLE_3V3_META[r.role3v3].label}${r.role3v3Override ? " (manual override)" : " (auto)"} — ${ROLE_3V3_META[r.role3v3].hint}`}
                        className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ring-1 ${ROLE_3V3_META[r.role3v3].badgeClass} ${
                          r.role3v3Override ? "underline decoration-dotted" : ""
                        }`}
                      >
                        {ROLE_3V3_META[r.role3v3].short}
                      </span>
                      ) : (
                        <span title="Unrated: no games yet" className="text-muted">
                          –
                        </span>
                      )}
                    </td>
                    <td
                      title={!r.rated ? "Unrated: no games yet" : `Versatility ${r.versatility.toFixed(1)} · Fit: HDL ${r.roleScores.handler.toFixed(1)}, WNG ${r.roleScores.wing.toFixed(1)}, BIG ${r.roleScores.big.toFixed(1)}`}
                      className={`tabular px-2 py-2.5 text-right ${r.rated ? attrTone(r.versatility) : "text-muted"}`}
                    >
                      {r.rated ? r.versatility.toFixed(1) : "–"}
                    </td>
                    <td
                      className="tabular whitespace-nowrap px-2 py-2.5 text-right text-muted"
                      title={
                        r.wingspanCm && r.wingspanCm !== r.heightCm
                          ? `Wingspan: ${formatHeightShort(r.wingspanCm)}`
                          : "Wingspan = height"
                      }
                    >
                      {r.heightCm ? formatHeightShort(r.heightCm) : "—"}
                    </td>
                    <td className="tabular whitespace-nowrap px-2 py-2.5 text-right text-muted">
                      {r.weightKg ? `${Number(r.weightKg.toFixed(1))}kg` : "—"}
                    </td>
                    {ATTRIBUTE_KEYS.map((k) => {
                      const val = r.effective[k];
                      const isOverride = r.overrides[k] !== undefined;
                      return (
                        <td
                          key={k}
                          title={`${ATTRIBUTE_META[k].label}: ${val.toFixed(1)} (auto: ${r.derived[k].toFixed(1)})`}
                          className={`tabular px-2 py-2.5 text-right ${attrTone(val)}`}
                        >
                          <span
                            className={
                              isOverride
                                ? "rounded bg-court-soft/25 px-1 py-0.5 ring-1 ring-court-ink/20"
                                : ""
                            }
                          >
                            {val.toFixed(1)}
                          </span>
                        </td>
                      );
                    })}
                    <td className="px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(r)}
                        className="rounded-full bg-black/[0.05] px-2.5 py-1 text-[11px] font-bold text-ink transition hover:bg-black/[0.1]"
                      >
                        {editingId === r.id ? "Close" : "Edit"}
                      </button>
                    </td>
                  </>
                ) : (
                  <>
                    <td className="tabular whitespace-nowrap px-2 py-2.5 text-right text-muted">
                      {r.wins}-{r.losses}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right font-bold">{r.pts}</td>
                    <td className="tabular px-2 py-2.5 text-right font-semibold">
                      {r.gp > 0 ? (r.pts / r.gp).toFixed(1) : "–"}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right">
                      {fmtPct(r.fgm, r.fga)}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right">
                      {fmtPct(r.fg3m, r.fg3a)}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right">
                      {r.gp > 0 ? (r.reb / r.gp).toFixed(1) : "–"}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right">
                      {r.gp > 0 ? (r.ast / r.gp).toFixed(1) : "–"}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right">{r.stl}</td>
                    <td className="tabular px-2 py-2.5 text-right">{r.blk}</td>
                    <td className="tabular px-2 py-2.5 text-right">{r.tov}</td>
                    <td className="tabular px-2 py-2.5 text-right text-muted">
                      {r.gp > 0 ? (r.sec / r.gp / 60).toFixed(1) : "–"}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Inline editor drawer for the selected player */}
      {editingPlayer && tab === "scouting" && (
        <div className="space-y-4 rounded-2xl border border-court-ink/20 bg-white/60 p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-court-ink">
                Edit Scouting &amp; Physicals
              </div>
              <div className="text-base font-extrabold text-ink">
                {editingPlayer.name}
              </div>
            </div>
            <button
              type="button"
              onClick={() => clearOverrides(editingPlayer)}
              disabled={isPending}
              className="rounded-full bg-black/[0.05] px-3 py-1 text-xs font-semibold text-muted hover:text-ink disabled:opacity-50"
            >
              Reset overrides to auto
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-muted">
                Height (ft / in)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={4}
                  max={7}
                  value={feet}
                  onChange={(e) => setFeet(e.target.value)}
                  placeholder="ft"
                  className="w-full rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-sm font-bold outline-none focus:border-court-ink"
                />
                <input
                  type="number"
                  min={0}
                  max={11}
                  value={inches}
                  onChange={(e) => setInches(e.target.value)}
                  placeholder="in"
                  className="w-full rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-sm font-bold outline-none focus:border-court-ink"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-muted">
                Wingspan (optional)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={4}
                  max={8}
                  value={wsFeet}
                  onChange={(e) => setWsFeet(e.target.value)}
                  placeholder="same"
                  className="w-full rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-sm font-bold outline-none focus:border-court-ink"
                />
                <input
                  type="number"
                  min={0}
                  max={11}
                  value={wsInches}
                  onChange={(e) => setWsInches(e.target.value)}
                  placeholder="in"
                  className="w-full rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-sm font-bold outline-none focus:border-court-ink"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-muted">
                Weight (kg)
              </label>
              <input
                type="number"
                step="0.5"
                min={35}
                max={220}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="e.g. 90"
                className="w-full rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-sm font-bold outline-none focus:border-court-ink"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-muted">
                3v3 Role
              </label>
              <select
                value={roleOverride}
                onChange={(e) => setRoleOverride(e.target.value)}
                className="w-full rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-sm font-bold outline-none focus:border-court-ink"
              >
                <option value="">
                  Auto ({editingPlayer.rated
                    ? ROLE_3V3_META[editingPlayer.derivedRole3v3].label
                    : "unrated"})
                </option>
                {ROLE_3V3_KEYS.map((rk) => (
                  <option key={rk} value={rk}>
                    {ROLE_3V3_META[rk].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {PILLAR_GROUPS.map((pg) => (
              <div
                key={pg.label}
                className="space-y-2 rounded-xl bg-black/[0.03] p-3 ring-1 ring-black/5"
              >
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-court-ink">
                  {pg.label}
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {ATTRIBUTE_KEYS.filter(
                    (k) => ATTRIBUTE_META[k].category === pg.label,
                  ).map((k) => (
                    <div key={k} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-1">
                        <label className="text-[11px] font-bold text-ink">
                          {ATTRIBUTE_META[k].label}
                        </label>
                        <span className="tabular text-[10px] font-semibold text-muted">
                          auto {editingPlayer.derived[k].toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.1"
                        min={1}
                        max={10}
                        value={draftAttrs[k] ?? ""}
                        onChange={(e) =>
                          setDraftAttrs((prev) => ({
                            ...prev,
                            [k]: e.target.value,
                          }))
                        }
                        placeholder={`Auto (${editingPlayer.derived[k].toFixed(1)})`}
                        className="w-full rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-sm font-bold outline-none focus:border-court-ink"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="rounded-xl px-4 py-1.5 text-xs font-bold text-muted hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => saveRow(editingPlayer)}
              className="rounded-xl bg-court-ink px-4 py-1.5 text-xs font-bold text-white shadow-xs transition active:scale-95 disabled:opacity-50"
            >
              {isPending ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
