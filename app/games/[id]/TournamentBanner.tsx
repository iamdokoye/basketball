import Link from "next/link";
import { getAccess } from "@/lib/access";
import {
  isPlayable,
  teamById,
  type TournamentMatch,
  type TournamentState,
} from "@/lib/tournaments";

/** On a finished tournament game: who won it, what comes next, and the way back. */
export async function TournamentBanner({
  tournament: t,
  match: m,
}: {
  tournament: TournamentState;
  match: TournamentMatch;
}) {
  const { canPlay } = await getAccess();
  const winner = teamById(t, m.winnerTeamId);
  const next = t.matches.find((x) => isPlayable(t, x) && !x.gameId);
  const a = teamById(t, next?.teamAId);
  const b = teamById(t, next?.teamBId);
  return (
    <section className="glass-1 space-y-3 rounded-2xl p-4">
      <div>
        <p className="text-sm text-muted">
          {t.name} · {m.label}
        </p>
        <p className="font-extrabold">
          {winner
            ? t.championTeamId === winner.id && m.isChampionship
              ? `${winner.name} are the champions`
              : `${winner.name} won`
            : "Ended level, so this one still needs a winner"}
        </p>
        {t.stopped && t.championTeamId && (
          <p className="text-sm text-muted">
            Tournament stopped early. {teamById(t, t.championTeamId)?.name} took it by technicality.
          </p>
        )}
        {a && b && (
          <p className="text-sm text-muted">
            Next: {a.name} vs {b.name}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {next && a && b && canPlay && (
          <Link
            href={`/games/new?${new URLSearchParams({ event: t.id, match: next.id })}`}
            className="grid h-12 flex-1 place-items-center rounded-full bg-ink px-5 text-sm font-semibold text-paper active:scale-95"
          >
            Start next game
          </Link>
        )}
        <Link
          href={`/tournaments/${t.id}`}
          className="grid h-12 flex-1 place-items-center whitespace-nowrap rounded-full bg-black/[0.06] px-5 text-sm font-semibold active:scale-95"
        >
          Back to tournament
        </Link>
      </div>
    </section>
  );
}
