"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  awardWalkover,
  carryOnTournament,
  deleteTournament,
  endTournamentEarly,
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

const Problem = ({ error }: { error: string | null }) =>
  error && (
    <p role="alert" className="text-sm font-semibold text-loss">
      {error}
    </p>
  );

/** Ends a tournament nobody has won yet. Waits for the game that is on, if there is one. */
export function StopTournament({
  id,
  leaders,
  reason,
  liveGameId,
}: {
  id: string;
  /** Who would take it. More than one when they are exactly level. */
  leaders: { id: string; name: string }[];
  /** Why they would, e.g. "they hold the court". */
  reason: string;
  liveGameId?: number;
}) {
  const { error, pending, run } = useAction();
  const level = leaders.length > 1;
  return (
    <section className="glass-1 space-y-3 rounded-2xl p-4">
      <div>
        <h2 className="font-extrabold">Need to stop here?</h2>
        <p className="text-sm text-muted">
          {liveGameId
            ? "A game is on. Finish it, or use End game early on its scoring screen, then you can stop the tournament."
            : level
              ? `${leaders.map((t) => t.name).join(" and ")} are exactly level. Pick who takes it.`
              : `${leaders[0].name} would win by technicality: ${reason}.`}
        </p>
      </div>
      {liveGameId ? (
        <Link href={`/games/${liveGameId}`} className={`${quiet} inline-grid place-items-center`}>
          Go to the game
        </Link>
      ) : (
        <div className="flex flex-wrap gap-2">
          {leaders.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm(`Stop the tournament now? ${t.name} will win by technicality.`))
                  run(() => endTournamentEarly(id, t.id));
              }}
              className={quiet}
            >
              {pending ? "Stopping…" : level ? `Stop, ${t.name} win` : "Stop tournament"}
            </button>
          ))}
        </div>
      )}
      <Problem error={error} />
    </section>
  );
}

/** Takes back stopping early. */
export function CarryOn({ id }: { id: string }) {
  const { error, pending, run } = useAction();
  return (
    <div className="space-y-2 pt-3">
      <button type="button" disabled={pending} onClick={() => run(() => carryOnTournament(id))} className={quiet}>
        {pending ? "Resuming…" : "Resume tournament"}
      </button>
      <Problem error={error} />
    </div>
  );
}

export function DeleteTournament({ id, name, games }: { id: string; name: string; games: number }) {
  const { error, pending, run } = useAction();
  const what =
    games === 0
      ? `Delete ${name}?`
      : `Delete ${name} and its ${games === 1 ? "game" : `${games} games`}? The results and everyone's stats from ${games === 1 ? "it" : "them"} go too.`;
  return (
    <div className="space-y-2 text-center">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (confirm(`${what} This can't be undone.`)) run(() => deleteTournament(id, games));
        }}
        className="min-h-11 rounded-full px-4 text-sm font-semibold text-loss active:bg-loss/10 disabled:opacity-50"
      >
        {pending ? "Deleting…" : games > 0 ? "Delete tournament and its games" : "Delete tournament"}
      </button>
      <Problem error={error} />
    </div>
  );
}
