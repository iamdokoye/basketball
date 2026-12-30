"use client";

import { useEffect } from "react";

export type Chip = {
  key: string;
  label: string;
  tone?: "good" | "bad" | "neutral";
  /** Set on a chip that stays up after it is tapped (true = picked). */
  selected?: boolean;
  onPick: () => void;
};
export type ChipGroup = { heading?: string; chips: Chip[] };

/** How long the chips stay up. Ignoring them leaves the play as it was recorded. */
export const FOLLOW_UP_MS = 10_000;

const TONE = {
  good: "bg-win/15 text-emerald-800 ring-1 ring-win/30 active:bg-win/25",
  bad: "bg-white/70 text-loss ring-1 ring-black/5 active:bg-loss/10",
  neutral: "bg-white/70 text-ink ring-1 ring-black/5 active:bg-white",
};

/**
 * The "annotate after" strip. The play is already saved; these chips add the detail (who assisted,
 * who rebounded...) to it with one tap, or the strip fades away and the play stays as recorded.
 * `stamp` changes with every new play so the countdown restarts.
 */
export function FollowUp({
  stamp,
  title,
  groups,
  sticky = false,
  onDismiss,
}: {
  stamp: string;
  title: string;
  groups: ChipGroup[];
  /** Stays up until a chip is picked, Skip is tapped, or the next play is recorded (no countdown). */
  sticky?: boolean;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (sticky) return;
    const t = setTimeout(onDismiss, FOLLOW_UP_MS);
    return () => clearTimeout(t);
  }, [stamp, sticky, onDismiss]);

  return (
    <div
      role="group"
      aria-label={title}
      className="glass-3 sheet-up overflow-hidden rounded-3xl !bg-paper/95 shadow-lg"
    >
      <div className="space-y-1.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="label text-court-ink">{title}</div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Skip"
            className="-mr-1 rounded-full px-2.5 py-1 text-xs font-semibold text-muted active:bg-black/5"
          >
            Skip ✕
          </button>
        </div>
        {groups.map((g, i) => (
          <div key={i} className="flex items-start gap-2">
            {g.heading && (
              <span
                className={`label shrink-0 truncate pt-3 text-[10px] text-muted ${g.heading.length <= 3 ? "w-7" : "w-[4.5rem]"}`}
              >
                {g.heading}
              </span>
            )}
            <div className="flex flex-1 flex-wrap gap-1.5">
              {g.chips.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={c.selected}
                  onClick={c.onPick}
                  className={`min-h-10 rounded-full px-3 text-sm font-semibold transition-transform active:scale-95 ${c.selected ? "bg-ink text-paper" : TONE[c.tone ?? "neutral"]}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {/* Time left: shrinks to nothing, then the strip goes away by itself. A sticky strip waits for an answer. */}
      {sticky ? (
        <div className="h-1 bg-court-soft/40" />
      ) : (
        <div className="h-1 bg-black/[0.05]">
          <div
            key={stamp}
            className="h-full origin-left bg-court-soft/70"
            style={{
              animation: `follow-up-drain ${FOLLOW_UP_MS}ms linear forwards`,
            }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Free throws owed after a bonus or technical foul. Stays up until they are shot, waved off, or play
 * goes on, so it can't be lost to a paused clock or a sub.
 */
export function FreeThrowCard({
  title,
  detail,
  shots,
  taken,
  players,
  shooter,
  onShooter,
  onShots,
  onShot,
  onSkip,
}: {
  title: string;
  detail: string;
  shots: number;
  taken: number;
  players: { id: number; name: string }[];
  shooter: { id: number; name: string } | null;
  onShooter: (id: number | null) => void;
  onShots: (n: number) => void;
  onShot: (made: boolean) => void;
  onSkip: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={title}
      className="glass-3 sheet-up space-y-3 rounded-3xl !bg-paper/95 p-4 shadow-lg ring-2 ring-win/40"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-base font-extrabold leading-tight">{title}</div>
          <div className="text-xs font-medium text-muted">{detail}</div>
        </div>
        <button
          type="button"
          onClick={onSkip}
          className="-mr-1 -mt-1 h-10 shrink-0 rounded-full px-3 text-xs font-semibold text-muted active:bg-black/5"
        >
          {taken > 0 ? "End trip" : "No free throws"}
        </button>
      </div>

      {shooter ? (
        <>
          <div className="flex items-center justify-between gap-2 text-sm font-bold">
            <span className="min-w-0 truncate">
              {shooter.name} · shot {taken + 1} of {shots}
            </span>
            {taken === 0 && (
              <button
                type="button"
                onClick={() => onShooter(null)}
                className="h-9 shrink-0 rounded-full px-3 text-xs font-semibold text-court-ink active:bg-black/5"
              >
                Change shooter
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onShot(true)}
              className={`h-14 rounded-2xl text-base font-extrabold active:scale-95 ${TONE.good}`}
            >
              Made +1
            </button>
            <button
              type="button"
              onClick={() => onShot(false)}
              className={`h-14 rounded-2xl text-base font-extrabold active:scale-95 ${TONE.bad}`}
            >
              Missed
            </button>
          </div>
        </>
      ) : (
        <div className="space-y-1.5">
          <div className="label text-muted">Who shoots?</div>
          <div className="grid grid-cols-2 gap-2">
            {players.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onShooter(p.id)}
                className={`h-12 truncate rounded-2xl px-3 text-sm font-bold active:scale-95 ${TONE.good}`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {taken === 0 && (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <span className="mr-1">Shots</span>
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={shots === n}
              onClick={() => onShots(n)}
              className={`h-9 w-11 rounded-full font-bold ${
                shots === n ? "bg-ink text-paper" : "bg-black/[0.05] text-ink"
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** How long the "Saved" message (with its Undo) stays up. */
export const SAVED_MS = 5_000;

/**
 * Shown after a voice or typed play was saved without asking. The plays are already in the log; this is
 * the one-tap way out if it heard something wrong. It goes away by itself.
 */
export function SavedToast({
  stamp,
  text,
  onUndo,
  onDismiss,
}: {
  stamp: string;
  text: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onDismiss, SAVED_MS);
    return () => clearTimeout(t);
  }, [stamp, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="glass-3 sheet-up overflow-hidden rounded-3xl !bg-paper/95 shadow-lg"
    >
      <div className="flex items-center gap-3 p-3">
        <span
          aria-hidden
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-win/15 font-extrabold text-win"
        >
          ✓
        </span>
        <div className="min-w-0 flex-1">
          <div className="label text-[10px] text-muted">Saved</div>
          <div className="text-sm font-bold leading-snug">{text}</div>
        </div>
        <button
          type="button"
          onClick={onUndo}
          className="h-10 shrink-0 rounded-full bg-ink px-4 text-sm font-semibold text-paper active:scale-95"
        >
          Undo
        </button>
      </div>
      <div className="h-1 bg-black/[0.05]">
        <div
          key={stamp}
          className="h-full origin-left bg-win/60"
          style={{ animation: `follow-up-drain ${SAVED_MS}ms linear forwards` }}
        />
      </div>
    </div>
  );
}
