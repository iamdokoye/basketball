"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adjustBoxScore } from "@/lib/actions";
import { PlayerStatCard, ScoreBar } from "@/app/components/StatEditor";
import { pointsOf, type Totals } from "@/lib/import";

type P = { id: number; name: string; team: "A" | "B"; totals: Totals };

export default function EditBoxScore({
  gameId,
  initialTarget = 20,
  initialWinBy = 1,
  gameType = "target",
  players,
}: {
  gameId: number;
  initialTarget?: number;
  initialWinBy?: number;
  gameType?: "target" | "timed";
  players: P[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(players);
  const [target, setTarget] = useState(initialTarget);
  const [winBy, setWinBy] = useState(initialWinBy);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const score = { A: 0, B: 0 };
  for (const r of rows) score[r.team] += pointsOf(r.totals);
  const statsChanged = rows.some(
    (r, i) => JSON.stringify(r.totals) !== JSON.stringify(players[i].totals),
  );
  const rulesChanged =
    gameType !== "timed" &&
    (target !== initialTarget || winBy !== initialWinBy);
  const changed = statsChanged || rulesChanged;

  function save() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await adjustBoxScore(
          gameId,
          rows.map((r) => ({ playerId: r.id, totals: r.totals })),
          gameType !== "timed" ? { target, winBy } : undefined,
        );
        if (!res.ok) return setError(res.error);
        router.push(`/games/${gameId}`);
        router.refresh();
      } catch {
        setError("Couldn't save the changes. Try again.");
      }
    });
  }

  return (
    <div className="space-y-5">
      <p className="px-1 text-sm text-muted">
        Change any number and save. A higher number adds plays at the end of the
        game, a lower one removes that player&apos;s latest plays of that kind.
        Added points only change plus/minus for players who were on court all game.
      </p>
      {gameType !== "timed" && (
        <div className="glass-1 space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="label text-muted">Target score</div>
              <div className="text-xs font-medium text-muted">
                Adjust if you played to a different target (e.g. 30 or 40).
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {[20, 30, 40].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTarget(preset)}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    target === preset
                      ? "bg-ink text-paper"
                      : "bg-black/[0.06] text-ink hover:bg-black/10"
                  }`}
                >
                  {preset}
                </button>
              ))}
              <input
                type="number"
                inputMode="numeric"
                aria-label="Target score"
                min={1}
                max={100}
                value={target}
                onChange={(e) =>
                  setTarget(Math.max(1, Math.min(100, Math.floor(Number(e.target.value)) || 1)))
                }
                className="h-8 w-16 rounded-xl border border-black/10 bg-white/80 px-2 text-center text-sm font-bold text-ink outline-none focus:ring-2 focus:ring-court"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] pt-2.5">
            <span className="label text-muted">Win rule</span>
            <div className="flex gap-1.5">
              {[
                { v: 1, label: `First to ${target}` },
                { v: 2, label: "Win by 2" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setWinBy(opt.v)}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    winBy === opt.v
                      ? "bg-court-ink text-white"
                      : "bg-black/[0.06] text-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <ScoreBar a={score.A} b={score.B} />
      {(["A", "B"] as const).map((team) => (
        <section key={team} className="space-y-2">
          <h2
            className={`label px-1 ${team === "A" ? "text-court-ink" : "text-away-dark"}`}
          >
            Team {team}
          </h2>
          <ul className="space-y-2">
            {rows
              .filter((r) => r.team === team)
              .map((r) => (
                <PlayerStatCard
                  key={r.id}
                  name={r.name}
                  team={team}
                  totals={r.totals}
                  onChange={(t) =>
                    setRows((cur) =>
                      cur.map((x) => (x.id === r.id ? { ...x, totals: t } : x)),
                    )
                  }
                />
              ))}
          </ul>
        </section>
      ))}
      {error && (
        <p
          role="alert"
          className="rounded-xl bg-loss/10 p-3 text-sm font-semibold text-loss"
        >
          {error}
        </p>
      )}
      <button
        onClick={save}
        disabled={!changed || pending}
        className="h-14 w-full rounded-full bg-ink text-base font-semibold text-paper shadow-md transition active:scale-[0.99] disabled:opacity-40"
      >
        {pending ? "Saving…" : changed ? "Save changes" : "No changes yet"}
      </button>
    </div>
  );
}
