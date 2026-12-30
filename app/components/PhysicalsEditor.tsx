"use client";

import { useState, useTransition } from "react";
import { updatePlayerPhysicals } from "@/lib/actions";
import {
  cmToFeetInches,
  feetInchesToCmKeeping,
  formatHeight,
  formatWeight,
  kgToLbs,
  lbsToKg,
} from "@/lib/attributes";

type HeightUnit = "ft" | "cm";
type WeightUnit = "kg" | "lbs";

export function PhysicalsEditor({
  playerId,
  currentHeightCm,
  currentWeightKg,
  currentWingspanCm,
  canEdit = true,
  compact = false,
}: {
  playerId: number;
  currentHeightCm?: number | null;
  currentWeightKg?: number | null;
  currentWingspanCm?: number | null;
  canEdit?: boolean;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [heightUnit, setHeightUnit] = useState<HeightUnit>("ft");
  const [weightUnit, setWeightUnit] = useState<WeightUnit>("kg");

  const initFt = currentHeightCm ? cmToFeetInches(currentHeightCm) : { feet: 6, inches: 0 };
  const [feet, setFeet] = useState(currentHeightCm ? String(initFt.feet) : "");
  const [inches, setInches] = useState(currentHeightCm ? String(initFt.inches) : "");
  const [cmInput, setCmInput] = useState(currentHeightCm ? String(currentHeightCm) : "");

  const initWs = currentWingspanCm ? cmToFeetInches(currentWingspanCm) : null;
  const [wsFeet, setWsFeet] = useState(initWs ? String(initWs.feet) : "");
  const [wsInches, setWsInches] = useState(initWs ? String(initWs.inches) : "");
  const [wsCmInput, setWsCmInput] = useState(
    currentWingspanCm ? String(currentWingspanCm) : "",
  );

  const [kgInput, setKgInput] = useState(currentWeightKg ? String(currentWeightKg) : "");
  const [lbsInput, setLbsInput] = useState(
    currentWeightKg ? String(kgToLbs(currentWeightKg)) : "",
  );

  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function openEditor() {
    const ft = currentHeightCm ? cmToFeetInches(currentHeightCm) : null;
    setFeet(ft ? String(ft.feet) : "");
    setInches(ft ? String(ft.inches) : "");
    setCmInput(currentHeightCm ? String(currentHeightCm) : "");
    const ws = currentWingspanCm ? cmToFeetInches(currentWingspanCm) : null;
    setWsFeet(ws ? String(ws.feet) : "");
    setWsInches(ws ? String(ws.inches) : "");
    setWsCmInput(currentWingspanCm ? String(currentWingspanCm) : "");
    setKgInput(currentWeightKg ? String(currentWeightKg) : "");
    setLbsInput(currentWeightKg ? String(kgToLbs(currentWeightKg)) : "");
    setError(null);
    setEditing(true);
  }

  function switchHeightUnit(next: HeightUnit) {
    if (next === heightUnit) return;
    if (next === "cm") {
      const f = Number(feet);
      const i = Number(inches || 0);
      if (feet.trim() !== "" && Number.isFinite(f) && Number.isFinite(i)) {
        setCmInput(String(feetInchesToCmKeeping(f, i, currentHeightCm)));
      }
      const wf = Number(wsFeet);
      const wi = Number(wsInches || 0);
      if (wsFeet.trim() !== "" && Number.isFinite(wf) && Number.isFinite(wi)) {
        setWsCmInput(String(feetInchesToCmKeeping(wf, wi, currentWingspanCm)));
      }
    } else {
      const cm = Number(cmInput);
      if (cmInput.trim() !== "" && Number.isFinite(cm) && cm > 0) {
        const fi = cmToFeetInches(cm);
        setFeet(String(fi.feet));
        setInches(String(fi.inches));
      }
      const wcm = Number(wsCmInput);
      if (wsCmInput.trim() !== "" && Number.isFinite(wcm) && wcm > 0) {
        const wfi = cmToFeetInches(wcm);
        setWsFeet(String(wfi.feet));
        setWsInches(String(wfi.inches));
      }
    }
    setHeightUnit(next);
  }

  function switchWeightUnit(next: WeightUnit) {
    if (next === weightUnit) return;
    if (next === "lbs") {
      const kg = Number(kgInput);
      if (kgInput.trim() !== "" && Number.isFinite(kg) && kg > 0) {
        setLbsInput(String(kgToLbs(kg)));
      }
    } else {
      const lbs = Number(lbsInput);
      if (lbsInput.trim() !== "" && Number.isFinite(lbs) && lbs > 0) {
        setKgInput(String(lbsToKg(lbs)));
      }
    }
    setWeightUnit(next);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    let nextHeightCm: number | null = null;
    if (heightUnit === "ft") {
      if (feet.trim() !== "" || inches.trim() !== "") {
        const f = Number(feet);
        const i = inches.trim() === "" ? 0 : Number(inches);
        if (!Number.isInteger(f) || !Number.isInteger(i) || f < 4 || f > 7 || i < 0 || i > 11) {
          setError("Enter valid feet (4–7) and inches (0–11).");
          return;
        }
        nextHeightCm = feetInchesToCmKeeping(f, i, currentHeightCm);
      }
    } else if (cmInput.trim() !== "") {
      const cm = Math.round(Number(cmInput));
      if (!Number.isFinite(cm) || cm < 120 || cm > 240) {
        setError("Height must be between 120 and 240 cm.");
        return;
      }
      nextHeightCm = cm;
    }

    let nextWeightKg: number | null = null;
    if (weightUnit === "kg") {
      if (kgInput.trim() !== "") {
        const kg = Number(kgInput);
        if (!Number.isFinite(kg) || kg < 35 || kg > 220) {
          setError("Weight must be between 35 and 220 kg.");
          return;
        }
        nextWeightKg = Math.round(kg * 10) / 10;
      }
    } else if (lbsInput.trim() !== "") {
      const lbs = Number(lbsInput);
      if (!Number.isFinite(lbs) || lbs < 77 || lbs > 485) {
        setError("Weight must be between 77 and 485 lbs.");
        return;
      }
      nextWeightKg = lbsToKg(lbs);
    }

    let nextWingspanCm: number | null = null;
    if (heightUnit === "ft") {
      if (wsFeet.trim() !== "" || wsInches.trim() !== "") {
        const wf = Number(wsFeet);
        const wi = wsInches.trim() === "" ? 0 : Number(wsInches);
        if (!Number.isInteger(wf) || !Number.isInteger(wi) || wf < 4 || wf > 8 || wi < 0 || wi > 11) {
          setError("Enter valid wingspan feet (4–8) and inches (0–11), or leave blank.");
          return;
        }
        nextWingspanCm = feetInchesToCmKeeping(wf, wi, currentWingspanCm);
      }
    } else if (wsCmInput.trim() !== "") {
      const wcm = Math.round(Number(wsCmInput));
      if (!Number.isFinite(wcm) || wcm < 120 || wcm > 255) {
        setError("Wingspan must be between 120 and 255 cm (or blank).");
        return;
      }
      nextWingspanCm = wcm;
    }

    startTransition(async () => {
      const res = await updatePlayerPhysicals(
        playerId,
        nextHeightCm,
        nextWeightKg,
        nextWingspanCm,
      );
      if (res.ok) {
        setEditing(false);
      } else {
        setError(res.error);
      }
    });
  }

  if (!editing) {
    const wsDisplay =
      currentWingspanCm && currentWingspanCm !== currentHeightCm
        ? `WS ${formatHeight(currentWingspanCm)}`
        : currentHeightCm
          ? "WS = height"
          : null;
    return (
      <div
        className={`glass-1 flex items-center justify-between gap-3 rounded-2xl ${
          compact ? "p-3 px-3.5" : "p-3.5 px-4"
        }`}
      >
        <div className="flex items-center gap-2.5">
          <span className="text-xl" aria-hidden>
            📏
          </span>
          <div>
            <div className="text-xs font-semibold text-muted">
              Height, Weight &amp; Wingspan
            </div>
            <div className="text-sm font-bold text-ink">
              {currentHeightCm || currentWeightKg ? (
                <span className="tabular">
                  {currentHeightCm ? formatHeight(currentHeightCm) : "Height unset"}
                  <span className="mx-1.5 text-muted/60">·</span>
                  {currentWeightKg ? formatWeight(currentWeightKg) : "Weight unset"}
                  {wsDisplay && (
                    <>
                      <span className="mx-1.5 text-muted/60">·</span>
                      <span className="text-xs font-semibold text-muted">{wsDisplay}</span>
                    </>
                  )}
                </span>
              ) : (
                <span className="text-muted">Not set yet</span>
              )}
            </div>
          </div>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openEditor}
            className="shrink-0 rounded-full bg-black/[0.05] px-3 py-1 text-xs font-bold text-ink transition hover:bg-black/[0.08] active:scale-95"
          >
            {currentHeightCm || currentWeightKg ? "Edit" : "Add"}
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="glass-1 space-y-3.5 rounded-2xl p-4 ring-1 ring-court-ink/20"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-muted">
          Height, Weight &amp; Wingspan
        </span>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="text-xs font-semibold text-muted hover:text-ink"
        >
          Cancel
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {/* Height */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-ink">Height</label>
            <div className="flex rounded-lg bg-black/[0.05] p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => switchHeightUnit("ft")}
                className={`rounded-md px-2 py-0.5 transition ${
                  heightUnit === "ft" ? "bg-white text-ink shadow-2xs" : "text-muted"
                }`}
              >
                ft / in
              </button>
              <button
                type="button"
                onClick={() => switchHeightUnit("cm")}
                className={`rounded-md px-2 py-0.5 transition ${
                  heightUnit === "cm" ? "bg-white text-ink shadow-2xs" : "text-muted"
                }`}
              >
                cm
              </button>
            </div>
          </div>

          {heightUnit === "ft" ? (
            <div className="flex items-center gap-2">
              <div className="flex flex-1 items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5">
                <input
                  type="number"
                  inputMode="numeric"
                  min={4}
                  max={7}
                  value={feet}
                  onChange={(e) => setFeet(e.target.value)}
                  placeholder="6"
                  className="w-full bg-transparent text-sm font-bold text-ink outline-none"
                />
                <span className="text-xs font-semibold text-muted">ft</span>
              </div>
              <div className="flex flex-1 items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={11}
                  value={inches}
                  onChange={(e) => setInches(e.target.value)}
                  placeholder="3"
                  className="w-full bg-transparent text-sm font-bold text-ink outline-none"
                />
                <span className="text-xs font-semibold text-muted">in</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5">
              <input
                type="number"
                inputMode="numeric"
                min={120}
                max={240}
                value={cmInput}
                onChange={(e) => setCmInput(e.target.value)}
                placeholder="191"
                className="w-full bg-transparent text-sm font-bold text-ink outline-none"
              />
              <span className="text-xs font-semibold text-muted">cm</span>
            </div>
          )}
        </div>

        {/* Weight */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-ink">Weight</label>
            <div className="flex rounded-lg bg-black/[0.05] p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => switchWeightUnit("kg")}
                className={`rounded-md px-2 py-0.5 transition ${
                  weightUnit === "kg" ? "bg-white text-ink shadow-2xs" : "text-muted"
                }`}
              >
                kg
              </button>
              <button
                type="button"
                onClick={() => switchWeightUnit("lbs")}
                className={`rounded-md px-2 py-0.5 transition ${
                  weightUnit === "lbs" ? "bg-white text-ink shadow-2xs" : "text-muted"
                }`}
              >
                lbs
              </button>
            </div>
          </div>

          {weightUnit === "kg" ? (
            <div className="flex items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5">
              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                min={35}
                max={220}
                value={kgInput}
                onChange={(e) => setKgInput(e.target.value)}
                placeholder="90"
                className="w-full bg-transparent text-sm font-bold text-ink outline-none"
              />
              <span className="text-xs font-semibold text-muted">kg</span>
            </div>
          ) : (
            <div className="flex items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5">
              <input
                type="number"
                inputMode="numeric"
                min={77}
                max={485}
                value={lbsInput}
                onChange={(e) => setLbsInput(e.target.value)}
                placeholder="198"
                className="w-full bg-transparent text-sm font-bold text-ink outline-none"
              />
              <span className="text-xs font-semibold text-muted">lbs</span>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-semibold text-ink">
            Wingspan{" "}
            <span className="font-normal text-muted">
              (optional — defaults to height)
            </span>
          </label>
        </div>

        {heightUnit === "ft" ? (
          <div className="flex items-center gap-2 sm:max-w-xs">
            <div className="flex flex-1 items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5">
              <input
                type="number"
                inputMode="numeric"
                min={4}
                max={8}
                value={wsFeet}
                onChange={(e) => setWsFeet(e.target.value)}
                placeholder={feet || "same"}
                className="w-full bg-transparent text-sm font-bold text-ink outline-none"
              />
              <span className="text-xs font-semibold text-muted">ft</span>
            </div>
            <div className="flex flex-1 items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={11}
                value={wsInches}
                onChange={(e) => setWsInches(e.target.value)}
                placeholder={inches || "0"}
                className="w-full bg-transparent text-sm font-bold text-ink outline-none"
              />
              <span className="text-xs font-semibold text-muted">in</span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-1 rounded-xl border border-black/10 bg-white/80 px-3 py-1.5 sm:max-w-xs">
            <input
              type="number"
              inputMode="numeric"
              min={120}
              max={255}
              value={wsCmInput}
              onChange={(e) => setWsCmInput(e.target.value)}
              placeholder={cmInput ? `Same (${cmInput})` : "Same as height"}
              className="w-full bg-transparent text-sm font-bold text-ink outline-none"
            />
            <span className="text-xs font-semibold text-muted">cm</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted">Used to balance size and matchups fairly.</p>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-xl bg-court-ink px-4 py-1.5 text-xs font-bold text-white shadow-xs transition active:scale-95 disabled:opacity-50"
        >
          {isPending ? "Saving..." : "Save"}
        </button>
      </div>

      {error && <p className="text-xs font-semibold text-loss">{error}</p>}
    </form>
  );
}
