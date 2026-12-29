import { SectionHeader } from "@/app/components/PageHeader";
import { CROWN_AT, kingQueue, teamById } from "@/lib/tournaments";
import { MatchCard, MatchList, progress, squadLine, Table, type EventData } from "./parts";

/** King of the Court: who holds it, the game on now, and who is waiting. */
export function KingView({ d }: { d: EventData }) {
  const { t } = d;
  const king = teamById(t, t.currentKingTeamId);
  // Once stopped, only a game reopened to fix something still shows here.
  const now = t.matches.find((m) => !m.winnerTeamId && (!t.stopped || progress(d, m).live));
  const done = t.matches.filter((m) => m.winnerTeamId).reverse();
  const queue = kingQueue(t);
  const streak = t.kingStreak ?? 0;

  return (
    <>
      {king && !t.championTeamId && (
        <section className="glass-1 flex items-center gap-4 rounded-3xl p-5">
          <span aria-hidden className="text-4xl">
            👑
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted">Holding the court</p>
            <p className="truncate text-xl font-extrabold tracking-tight">{king.name}</p>
          </div>
          <div className="text-right">
            <div className="flex justify-end gap-1.5" aria-hidden>
              {Array.from({ length: CROWN_AT }, (_, i) => (
                <span
                  key={i}
                  className={`h-3 w-3 rounded-full ${i < streak ? "bg-court-soft" : "bg-black/10"}`}
                />
              ))}
            </div>
            <p className="mt-1.5 text-xs font-semibold text-muted">
              {streak} of {CROWN_AT} wins
            </p>
          </div>
        </section>
      )}

      {now && <MatchCard d={d} m={now} title={now.gameId ? now.label : `Next: ${now.label}`} />}

      {!t.championTeamId && !t.stopped && queue.length > 0 && (
        <section className="space-y-3">
          <SectionHeader title="Waiting" />
          <ol className="glass-1 divide-y divide-black/[0.06] rounded-2xl px-4">
            {queue.map((q, i) => (
              <li key={q.id} className="flex items-center gap-3 py-3">
                <span className="tabular w-5 font-extrabold text-muted">{i + 1}</span>
                <div className="min-w-0">
                  <div className="truncate font-bold">{q.name}</div>
                  <div className="truncate text-xs text-muted">{squadLine(d, q.id)}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {done.length > 0 && (
        <section className="space-y-3">
          <SectionHeader title="Results" />
          <MatchList d={d} matches={done} />
        </section>
      )}
      <section className="space-y-3">
        <SectionHeader title="Table" />
        <Table d={d} />
      </section>
    </>
  );
}
