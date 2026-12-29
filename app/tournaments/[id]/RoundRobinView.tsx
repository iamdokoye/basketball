import { SectionHeader } from "@/app/components/PageHeader";
import { isPlayable, type TournamentMatch } from "@/lib/tournaments";
import { MatchCard, MatchList, progress, Table, type EventData } from "./parts";

/** Round robin: how far along it is, the table, every fixture by round, and the final. */
export function RoundRobinView({ d }: { d: EventData }) {
  const { t } = d;
  const league = t.matches.filter((m) => !m.isChampionship);
  const final = t.matches.find((m) => m.isChampionship)!;
  const played = league.filter((m) => m.winnerTeamId).length;
  const open = (m: TournamentMatch) => isPlayable(t, m) || Boolean(progress(d, m).live);
  const allPlayed = played === league.length;
  // A game that is on comes first, otherwise the next fixture. Any fixture can be started from the list.
  const next = allPlayed
    ? open(final)
      ? final
      : undefined
    : (league.find((m) => open(m) && m.gameId) ?? league.find(open));

  const rounds = new Map<number, TournamentMatch[]>();
  for (const m of league) rounds.set(m.round ?? 1, [...(rounds.get(m.round ?? 1) ?? []), m]);

  return (
    <>
      <div className="space-y-2 px-1">
        <div className="flex justify-between text-sm font-semibold">
          <span>
            {t.stopped ? "Stopped early" : t.championTeamId ? "All games played" : allPlayed ? "League done. The final is next" : "League stage"}
          </span>
          <span className="tabular text-muted">
            {played} of {league.length}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-black/[0.06]">
          <div
            className="h-full rounded-full bg-court-soft"
            style={{ width: `${(played / league.length) * 100}%` }}
          />
        </div>
      </div>

      {next && <MatchCard d={d} m={next} title={next.isChampionship ? "The final" : `Next: ${next.label}`} />}

      <section className="space-y-3">
        <SectionHeader title="Table" />
        <Table d={d} qualify={2} />
        <p className="px-1 text-sm text-muted">
          The top two play the final. Level on wins is split by point difference, then points scored.
        </p>
      </section>

      <section className="space-y-4">
        <SectionHeader title="Fixtures" />
        {[...rounds].map(([round, matches]) => (
          <div key={round} className="space-y-2">
            <h3 className="label px-1 text-muted">Round {round}</h3>
            <MatchList d={d} matches={matches} />
          </div>
        ))}
        <div className="space-y-2">
          <h3 className="label px-1 text-muted">Final</h3>
          {final.teamAId ? (
            <MatchList d={d} matches={[final]} />
          ) : (
            <p className="glass-1 rounded-2xl p-4 text-sm text-muted">
              {t.stopped
                ? "Not played: the tournament was stopped early."
                : "First against second in the table, once every league game is played."}
            </p>
          )}
        </div>
      </section>
    </>
  );
}
