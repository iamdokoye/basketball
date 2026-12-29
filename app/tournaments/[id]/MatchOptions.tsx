"use client";

import { useState, useTransition } from "react";
import {
  awardWalkover,
  deleteTournament,
  takePlayedGame,
  undoWalkover,
  type ActionResult,
} from "@/lib/tournamentActions";
import { unstable_rethrow } from "next/navigation";

function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>) => {
    setError(null);
    start(async () => {
      try {
        const res = await fn();
        if (res && !res.ok) setError(res.error);
      } catch (e) {
        unstable_rethrow(e);
        setError("Couldn't save that. Check the connection and try again.");
      }
    });
  };
  return { error, pending, run };
}

const quiet =
  "min-h-11 rounded-full bg-black/[0.05] px-4 text-sm font-semibold active:scale-95 disabled:opacity-50";

/** The less common ways to settle a match: a game already scored elsewhere, or a squad that can't play. */
export function MatchOptions({
  tournamentId,
  matchId,
  teams,
  played,
  undo = false,
}: {
  tournamentId: string;
  matchId: string;
  teams: { id: string; name: string }[];
  played: { id: number; text: string; winner: string }[];
  /** Only offers to take a walkover back. */
  undo?: boolean;
}) {
  const { error, pending, run } = useAction();
  const problem = error && (
    <p role="alert" className="text-sm font-semibold text-loss">
      {error}
    </p>
  );
  if (undo)
    return (
      <div className="space-y-1 text-right">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => undoWalkover(tournamentId, matchId))}
          className={quiet}
        >
          Undo
        </button>
        {problem}
      </div>
    );
  return (
    <div className="space-y-3">
      {played.map((g) => (
        <div key={g.id} className="flex items-center justify-between gap-3 rounded-2xl bg-white/60 p-3">
          <p className="min-w-0 text-sm">
            <b>Already played?</b> These squads finished {g.text}, won by {g.winner}.
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => takePlayedGame(tournamentId, matchId, g.id))}
            className="min-h-11 shrink-0 rounded-full bg-ink px-4 text-sm font-semibold text-paper active:scale-95 disabled:opacity-50"
          >
            Use it
          </button>
        </div>
      ))}
      <details className="text-sm">
        <summary className="cursor-pointer py-1 font-semibold text-muted">A squad can&apos;t play?</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          {teams.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm(`Give this one to ${t.name} without playing?`))
                  run(() => awardWalkover(tournamentId, matchId, t.id));
              }}
              className={quiet}
            >
              Give the win to {t.name}
            </button>
          ))}
        </div>
      </details>
      {problem}
    </div>
  );
}

export function DeleteTournament({ id, name }: { id: string; name: string }) {
  const { error, pending, run } = useAction();
  return (
    <div className="space-y-2 text-center">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (confirm(`Delete ${name}? Its games stay in Results, but the tournament can't be brought back.`))
            run(() => deleteTournament(id));
        }}
        className="min-h-11 rounded-full px-4 text-sm font-semibold text-loss active:bg-loss/10 disabled:opacity-50"
      >
        {pending ? "Deleting…" : "Delete tournament"}
      </button>
      {error && (
        <p role="alert" className="text-sm font-semibold text-loss">
          {error}
        </p>
      )}
    </div>
  );
}
