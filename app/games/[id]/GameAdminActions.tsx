"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { deleteGame, reopenGame } from "@/lib/actions";

/** Admin-only controls for a finished game. The server re-checks the admin session. */
export default function GameAdminActions({ gameId }: { gameId: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function reopen() {
    setError(null);
    startTransition(async () => {
      const res = await reopenGame(gameId);
      if (!res.ok) setError(res.error);
      else router.refresh();
    });
  }

  function remove() {
    if (!confirm("Delete this game and all of its stats? This can't be undone.")) return;
    setError(null);
    startTransition(async () => {
      // On success this redirects to /games; it only returns when it fails.
      try {
        const res = await deleteGame(gameId);
        if (res && !res.ok) setError(res.error);
      } catch (e) {
        if (typeof e === "object" && e !== null && "digest" in e) throw e;
        setError("Couldn't delete the game. Try again.");
      }
    });
  }

  return (
    <div className="glass-1 space-y-2.5 rounded-2xl p-3.5 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="label text-muted">Game controls</span>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/games/${gameId}/edit`}
            className="rounded-full bg-white/80 px-4 py-1.5 text-sm font-semibold text-ink ring-1 ring-black/10 transition hover:bg-white active:scale-95"
          >
            Edit box score
          </Link>
          <button
            type="button"
            onClick={reopen}
            disabled={pending}
            className="cursor-pointer rounded-full bg-white/80 px-4 py-1.5 text-sm font-semibold text-ink ring-1 ring-black/10 transition hover:bg-white active:scale-95 disabled:opacity-50"
          >
            Reopen to fix stats
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="cursor-pointer rounded-full px-3.5 py-1.5 text-sm font-semibold text-loss transition hover:bg-loss/10 active:bg-loss/15 disabled:opacity-50"
          >
            Delete game
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-loss/10 p-3 text-sm font-semibold text-loss">
          {error}
        </p>
      )}
    </div>
  );
}
