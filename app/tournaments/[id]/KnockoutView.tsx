import { SectionHeader } from "@/app/components/PageHeader";
import { isOpen } from "@/lib/tournaments";
import { MatchCard, MatchList, type EventData } from "./parts";

/** Knockout: the next game, then the bracket in playing order. */
export function KnockoutView({ d }: { d: EventData }) {
  const open = d.t.matches.filter(isOpen);
  const next = open.find((m) => m.gameId) ?? open[0];
  return (
    <>
      {next && (
        <MatchCard d={d} m={next} title={next.isChampionship ? "The final" : `Next: ${next.label.toLowerCase()}`} />
      )}
      <section className="space-y-3">
        <SectionHeader title="Bracket" />
        <MatchList d={d} matches={d.t.matches} />
      </section>
    </>
  );
}
