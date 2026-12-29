import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAccess } from "@/lib/access";
import { listGames, listPlayers } from "@/lib/queries";
import { FORMATS, gamesOf, leaders, teamById } from "@/lib/tournaments";
import { getTournament, listTournaments, syncTournamentGame, unlinkedGames } from "@/lib/tournamentStore";
import { AutoRefresh } from "@/app/components/AutoRefresh";
import { PageHeader } from "@/app/components/PageHeader";
import { KingView } from "./KingView";
import { KnockoutView } from "./KnockoutView";
import { CarryOn, DeleteTournament, StopTournament } from "./MatchOptions";
import { squadLine, type EventData } from "./parts";
import { RoundRobinView } from "./RoundRobinView";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTournament(decodeURIComponent((await params).id));
  return { title: t?.name ?? "Tournament not found" };
}

export default async function TournamentPage({ params }: Props) {
  const id = decodeURIComponent((await params).id);
  const [stored, access, players, games, all] = await Promise.all([
    getTournament(id),
    getAccess(),
    listPlayers(),
    listGames(),
    listTournaments(),
  ]);
  if (!stored) notFound();
  let t = stored;

  // Normally the result arrives when the game is finished. If that save was missed, catch up now.
  const byId = new Map(games.map((g) => [g.id, g]));
  const missed = t.matches.filter((m) => !m.winnerTeamId && m.gameId && byId.get(m.gameId)?.winner);
  if (missed.length > 0) {
    for (const m of missed) await syncTournamentGame(m.gameId!);
    t = (await getTournament(id)) ?? t;
  }

  const waiting = t.matches.flatMap((m) => (m.gameId && !m.winnerTeamId ? [byId.get(m.gameId)] : []));
  const used = new Set([t, ...all].flatMap(gamesOf));
  const d: EventData = {
    t,
    names: new Map(players.map((p) => [p.id, p.name])),
    games: new Map(waiting.flatMap((g) => (g ? [[g.id, g]] : []))),
    played: new Map(t.matches.map((m) => [m.id, unlinkedGames(t, m, games, used)])),
    canPlay: access.canPlay,
  };
  const champion = teamById(t, t.championTeamId);
  const gameIds = gamesOf(t);
  const played = t.matches.filter((m) => m.winnerTeamId).length;
  const front = leaders(t);
  const live = waiting.find((g) => g?.status === "live");
  const View =
    t.format === "king_of_court" ? KingView : t.format === "round_robin" ? RoundRobinView : KnockoutView;

  return (
    <div className="space-y-6">
      {t.status === "active" && <AutoRefresh />}
      <PageHeader
        back={{ href: "/tournaments", label: "Tournaments" }}
        title={t.name}
        description={`${FORMATS[t.format].label} · ${t.teams.length} squads · first to ${t.targetScore}`}
      />
      {champion && (
        <section className="glass-2 space-y-1 rounded-3xl p-6 text-center">
          <div aria-hidden className="text-4xl">
            🏆
          </div>
          <p className="text-sm text-muted">{t.stopped ? "Winners by technicality" : "Champions"}</p>
          <p className="text-[28px] font-extrabold leading-9 tracking-tight">{champion.name}</p>
          <p className="text-sm text-muted">{squadLine(d, champion.id)}</p>
          {t.stopped && (
            <p className="text-sm text-muted">
              Stopped early after {played} {played === 1 ? "game" : "games"}
            </p>
          )}
          {t.stopped && access.canPlay && <CarryOn id={t.id} />}
        </section>
      )}
      <View d={d} />
      {!access.canPlay && t.status === "active" && (
        <p className="px-1 text-sm text-muted">
          You can follow along here. Games can be started {access.windowLabel}, or by the admin.
        </p>
      )}
      {access.canPlay && t.status === "active" && !t.stopped && front.length > 0 && (
        <StopTournament
          id={t.id}
          leaders={front.map((x) => ({ id: x.id, name: x.name }))}
          reason={
            t.format === "king_of_court"
              ? "they hold the court"
              : t.format === "round_robin"
                ? "they lead the table"
                : "they have the best record of the squads still in"
          }
          liveGameId={live?.id}
        />
      )}
      {(access.isAdmin || (access.canPlay && gameIds.length === 0)) && (
        <DeleteTournament id={t.id} name={t.name} games={gameIds.length} />
      )}
    </div>
  );
}
