import Link from "next/link";
import { formatDate } from "@/lib/format";
import {
  computeStandings,
  FORMATS,
  teamById,
  type TournamentFormat,
  type TournamentState,
} from "@/lib/tournaments";
import { listTournaments } from "@/lib/tournamentStore";
import { PageHeader, SectionHeader } from "@/app/components/PageHeader";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Tournaments",
  description: "King of the Court, round robin and knockout events, scored live.",
};

/** One line on where an event stands. */
function standing(t: TournamentState): string {
  const champion = teamById(t, t.championTeamId);
  if (champion) return `${champion.name} won${t.stopped ? " by technicality" : ""}`;
  const played = t.matches.filter((m) => m.winnerTeamId).length;
  if (t.format === "king_of_court") {
    const king = teamById(t, t.currentKingTeamId);
    return king ? `${king.name} hold the court, ${t.kingStreak} in a row` : "No king yet";
  }
  if (played === 0) return "Not started";
  const lead = t.format === "round_robin" ? `, ${computeStandings(t)[0].team.name} lead` : "";
  return `${played} of ${t.matches.length} games played${lead}`;
}

function EventList({ items }: { items: TournamentState[] }) {
  return (
    <ul className="glass-1 divide-y divide-black/[0.06] overflow-hidden rounded-2xl">
      {items.map((t) => (
        <li key={t.id}>
          <Link
            href={`/tournaments/${t.id}`}
            className="flex items-center gap-3.5 p-4 hover:bg-white/60 active:bg-black/[0.03]"
          >
            <span aria-hidden className="text-2xl">
              {FORMATS[t.format].emoji}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{t.name}</span>
              <span className="block truncate text-sm text-muted">
                {standing(t)} · {formatDate(t.createdAt)}
              </span>
            </span>
            <span aria-hidden className="text-muted">
              →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function TournamentsPage() {
  const all = await listTournaments();
  const active = all.filter((t) => t.status === "active");
  const finished = all.filter((t) => t.status === "finished");

  return (
    <div className="space-y-7">
      <PageHeader
        title="Tournaments"
        description="Start each game from here and score it as usual. The result fills itself in when you finish."
      />

      {active.length > 0 && (
        <section className="space-y-3">
          <SectionHeader title="In progress" />
          <EventList items={active} />
        </section>
      )}

      <section className="space-y-3">
        <SectionHeader title="Start a new one" />
        <ul className="grid gap-3 sm:grid-cols-3">
          {(Object.keys(FORMATS) as TournamentFormat[]).map((id) => (
            <li key={id}>
              <Link
                href={`/tournaments/new?format=${id}`}
                className="glass-1 flex h-full flex-col gap-1.5 rounded-2xl p-4 transition-transform active:scale-[0.99]"
              >
                <span aria-hidden className="text-2xl">
                  {FORMATS[id].emoji}
                </span>
                <span className="font-extrabold">{FORMATS[id].label}</span>
                <span className="text-sm text-muted">{FORMATS[id].summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {finished.length > 0 && (
        <section className="space-y-3">
          <SectionHeader title="Finished" />
          <EventList items={finished} />
        </section>
      )}
    </div>
  );
}
