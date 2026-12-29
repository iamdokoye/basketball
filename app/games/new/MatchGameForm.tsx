"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { Avatar, shortName } from "@/app/components/Avatar";
import { createGame } from "@/lib/actions";

type Role = "start" | "bench" | "out";
type Squad = { name: string; players: { id: number; name: string }[] };

const STARTERS = 3;
const LABEL: Record<Role, string> = { start: "Starts", bench: "Bench", out: "Not playing" };

/** Starting a tournament game: the squads and the target are already known, so just check who starts. */
export function MatchGameForm({
  tournamentId,
  matchId,
  target,
  squads,
}: {
  tournamentId: string;
  matchId: string;
  target: number;
  squads: { A: Squad; B: Squad };
}) {
  const [roles, setRoles] = useState<Record<number, Role>>(() =>
    Object.fromEntries(
      [squads.A, squads.B].flatMap((s) =>
        s.players.map((p, i) => [p.id, i < STARTERS ? "start" : "bench"] as const),
      ),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const starting = (s: Squad) => s.players.filter((p) => roles[p.id] === "start").length;

  function cycle(s: Squad, id: number) {
    setRoles((cur) => {
      const next: Role =
        cur[id] === "start"
          ? "bench"
          : cur[id] === "bench"
            ? "out"
            : s.players.filter((p) => cur[p.id] === "start").length < STARTERS
              ? "start"
              : "bench";
      return { ...cur, [id]: next };
    });
  }

  function start() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await createGame({
          players: (["A", "B"] as const).flatMap((team) =>
            squads[team].players
              .filter((p) => roles[p.id] !== "out")
              .map((p) => ({ id: p.id, team, starter: roles[p.id] === "start" })),
          ),
          target,
          winBy: 1,
          match: { tournamentId, matchId },
        });
        if (res && !res.ok) setError(res.error);
      } catch (e) {
        unstable_rethrow(e);
        setError("Couldn't start the game. Check the connection and try again.");
      }
    });
  }

  const ready = starting(squads.A) > 0 && starting(squads.B) > 0;

  return (
    <div className="space-y-5">
      <p className="px-1 text-sm text-muted">
        Tap a player to switch between starting, bench and not playing. Up to {STARTERS} start on each side.
      </p>
      <div className="grid grid-cols-2 gap-3">
        {(["A", "B"] as const).map((team) => (
          <section key={team} className="min-w-0 space-y-2">
            <h2 className="flex items-center gap-2 px-1 font-extrabold">
              <span
                aria-hidden
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${team === "A" ? "bg-court-soft" : "bg-away-soft"}`}
              />
              <span className="truncate">{squads[team].name}</span>
            </h2>
            {squads[team].players.map((p) => {
              const role = roles[p.id];
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => cycle(squads[team], p.id)}
                  className={`glass-1 flex min-h-14 w-full items-center gap-2 rounded-2xl px-3 py-2 text-left active:scale-[0.98] ${
                    role === "start"
                      ? team === "A"
                        ? "!border-court !bg-court/20"
                        : "!border-away !bg-away/20"
                      : role === "out"
                        ? "opacity-50"
                        : ""
                  }`}
                >
                  <Avatar id={p.id} name={p.name} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{shortName(p.name)}</span>
                    <span className="block text-xs text-muted">{LABEL[role]}</span>
                  </span>
                </button>
              );
            })}
          </section>
        ))}
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-loss/10 p-3 text-sm font-semibold text-loss">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={start}
        disabled={!ready || pending}
        className="h-14 w-full rounded-full bg-ink text-base font-semibold text-paper shadow-md transition active:scale-[0.99] disabled:opacity-40"
      >
        {pending ? "Starting…" : `Tip off · first to ${target}`}
      </button>
    </div>
  );
}
