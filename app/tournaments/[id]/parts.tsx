import Link from "next/link";
import { shortName } from "@/app/components/Avatar";
import type { Game } from "@/lib/queries";
import {
  computeStandings,
  isPlayable,
  teamById,
  type TournamentMatch,
  type TournamentState,
} from "@/lib/tournaments";
import { MatchOptions } from "./MatchOptions";

/** Everything the event screens need besides the tournament itself. */
export type EventData = {
  t: TournamentState;
  names: Map<number, string>;
  /** Games of matches that have no result yet, by game id. */
  games: Map<number, Game>;
  /** Finished games between a match's squads that weren't started from here, by match id. */
  played: Map<string, Game[]>;
  canPlay: boolean;
};

export const squadLine = (d: EventData, teamId: string) =>
  (teamById(d.t, teamId)?.playerIds ?? []).map((id) => shortName(d.names.get(id) ?? "?")).join(", ");

const startHref = (t: TournamentState, m: TournamentMatch) =>
  `/games/new?${new URLSearchParams({ event: t.id, match: m.id })}`;

/** The state of a match that has no result yet. */
export function progress(d: EventData, m: TournamentMatch) {
  const game = m.gameId ? d.games.get(m.gameId) : undefined;
  const live = game?.status === "live" ? game : undefined;
  return { live, level: Boolean(game && !live) };
}

function MatchButton({ d, m, small = false }: { d: EventData; m: TournamentMatch; small?: boolean }) {
  const { live, level } = progress(d, m);
  const cls = small
    ? "grid h-11 shrink-0 place-items-center rounded-full px-5 text-sm font-semibold active:scale-95"
    : "grid h-14 w-full place-items-center rounded-full text-base font-semibold active:scale-[0.99]";
  if (live)
    return (
      <Link href={`/games/${live.id}`} className={`${cls} bg-court-soft text-white`}>
        {small ? "Open" : "Open live game"}
      </Link>
    );
  if (!d.canPlay || !isPlayable(d.t, m)) return null;
  return (
    <Link href={startHref(d.t, m)} className={`${cls} bg-ink text-paper`}>
      {level ? "Play again" : small ? "Start" : "Start this game"}
    </Link>
  );
}

/** The match to play now: both squads, the live score, and one button. */
export function MatchCard({ d, m, title }: { d: EventData; m: TournamentMatch; title: string }) {
  const { live, level } = progress(d, m);
  const a = teamById(d.t, m.teamAId);
  const b = teamById(d.t, m.teamBId);
  if (!a || !b) return null;
  const side = (at: "A" | "B") => live?.score[m.swapped ? (at === "A" ? "B" : "A") : at];
  return (
    <section className="glass-2 space-y-4 rounded-3xl p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
        {live && (
          <span className="flex items-center gap-1.5 rounded-full bg-court-soft/15 px-2.5 py-1 text-xs font-bold text-court-ink">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-court-soft" />
            Live
          </span>
        )}
      </div>
      <div className="space-y-3">
        {(
          [
            [a, side("A"), "bg-court-soft"],
            [b, side("B"), "bg-away-soft"],
          ] as const
        ).map(([team, score, dot]) => (
          <div key={team.id} className="flex items-center gap-3">
            <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${dot}`} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xl font-extrabold leading-7 tracking-tight">{team.name}</div>
              <p className="truncate text-xs text-muted">{squadLine(d, team.id)}</p>
            </div>
            {score !== undefined && (
              <span className="tabular text-4xl font-extrabold tracking-tighter">{score}</span>
            )}
          </div>
        ))}
      </div>
      {level && (
        <p className="rounded-xl bg-amber-500/15 px-3 py-2 text-sm font-medium text-amber-950">
          That game ended level, so nobody has won yet.
        </p>
      )}
      <MatchButton d={d} m={m} />
      {d.canPlay && !d.t.stopped && !m.gameId && (
        <MatchOptions
          tournamentId={d.t.id}
          matchId={m.id}
          teams={[a, b].map((t) => ({ id: t.id, name: t.name }))}
          played={(d.played.get(m.id) ?? []).map((g) => ({
            id: g.id,
            text: `${g.score.A}–${g.score.B}`,
            winner: g.roster
              .filter((p) => p.team === g.winner)
              .map((p) => p.name.split(" ")[0])
              .join(", "),
          }))}
        />
      )}
    </section>
  );
}

/** One match in a list: the result (links to its box score), or a button to start it. */
export function MatchRow({ d, m }: { d: EventData; m: TournamentMatch }) {
  const { live } = progress(d, m);
  const line = (id: string, score: number | null | undefined, from?: string) => {
    const won = m.winnerTeamId === id && id !== "";
    const feeder = d.t.matches.find((x) => x.id === from);
    return (
      <span className={`flex items-center justify-between gap-3 ${won ? "font-extrabold" : "font-semibold"}`}>
        <span className={`truncate ${m.winnerTeamId && !won ? "text-muted" : ""}`}>
          {teamById(d.t, id)?.name ?? (feeder ? `Winner of ${feeder.label.toLowerCase()}` : "To be decided")}
        </span>
        {score != null && <span className="tabular">{score}</span>}
      </span>
    );
  };
  const score = (at: "A" | "B") => live?.score[m.swapped ? (at === "A" ? "B" : "A") : at];
  const body = (
    <>
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="block text-xs font-semibold text-muted">
          {m.label}
          {m.walkover && " · Walkover"}
          {live && <span className="text-court-ink"> · Live</span>}
        </span>
        {line(m.teamAId, m.scoreA ?? score("A"), m.fromA)}
        {line(m.teamBId, m.scoreB ?? score("B"), m.fromB)}
      </span>
    </>
  );
  return (
    <li>
      {m.winnerTeamId && m.gameId ? (
        <Link
          href={`/games/${m.gameId}`}
          className="flex items-center gap-3 p-4 hover:bg-white/60 active:bg-black/[0.03]"
        >
          {body}
          <span aria-hidden className="text-muted">
            →
          </span>
        </Link>
      ) : (
        <div className="flex items-center gap-4 p-4">
          {body}
          {m.winnerTeamId ? (
            m.walkover &&
            d.canPlay &&
            !d.t.stopped && <MatchOptions tournamentId={d.t.id} matchId={m.id} teams={[]} played={[]} undo />
          ) : (
            <MatchButton d={d} m={m} small />
          )}
        </div>
      )}
    </li>
  );
}

export function MatchList({ d, matches }: { d: EventData; matches: TournamentMatch[] }) {
  return (
    <ul className="glass-1 divide-y divide-black/[0.06] overflow-hidden rounded-2xl">
      {matches.map((m) => (
        <MatchRow key={m.id} d={d} m={m} />
      ))}
    </ul>
  );
}

/** Wins, losses and points. `qualify` marks how many go through to the final. */
export function Table({ d, qualify = 0 }: { d: EventData; qualify?: number }) {
  return (
    <div className="glass-1 overflow-hidden rounded-2xl">
      <table className="w-full text-sm">
        <thead>
          <tr className="label text-left text-muted">
            <th className="py-3 pl-4 font-semibold">Squad</th>
            <th className="px-2 text-center font-semibold">Played</th>
            <th className="px-2 text-center font-semibold">W–L</th>
            <th className="py-3 pl-2 pr-4 text-right font-semibold">+/−</th>
          </tr>
        </thead>
        <tbody>
          {computeStandings(d.t).map((s, i) => (
            <tr
              key={s.team.id}
              className={`border-t ${i === qualify && qualify > 0 ? "border-t-2 border-court-soft/60" : "border-black/[0.06]"}`}
            >
              <td className="max-w-0 py-3 pl-4">
                <div className="flex items-center gap-2.5">
                  <span className="tabular w-4 shrink-0 font-extrabold text-muted">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="truncate font-bold">{s.team.name}</div>
                    <div className="truncate text-xs text-muted">{squadLine(d, s.team.id)}</div>
                  </div>
                </div>
              </td>
              <td className="tabular w-16 px-2 text-center">{s.played}</td>
              <td className="tabular w-14 px-2 text-center font-bold">
                {s.wins}–{s.losses}
              </td>
              <td className="tabular w-14 pl-2 pr-4 text-right">{s.diff > 0 ? `+${s.diff}` : s.diff}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
