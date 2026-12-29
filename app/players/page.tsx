import { getAccess } from "@/lib/access";
import { careerTotals, listGames, listPlayers } from "@/lib/queries";
import { fmtAvg } from "@/lib/stats";
import { PlayerRoster } from "./PlayerRoster";
import { PageHeader } from "@/app/components/PageHeader";

export const dynamic = "force-dynamic";
export const metadata = { title: "Players" };

export default async function PlayersPage() {
  const [players, games, access] = await Promise.all([
    listPlayers(),
    listGames(),
    getAccess(),
  ]);
  const totals = new Map(
    careerTotals(games, players).map((c) => [c.playerId, c]),
  );

  const roster = players.map((p) => {
    const c = totals.get(p.id);
    return {
      id: p.id,
      name: p.name,
      archived: p.archived,
      injured: p.injured,
      nicknames: p.nicknames,
      stats:
        c && c.gp > 0
          ? `${c.gp} GP · ${fmtAvg(c.pts, c.gp)} pts · ${fmtAvg(c.reb, c.gp)} reb · ${fmtAvg(c.ast, c.gp)} ast`
          : "No games yet",
    };
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Players" description="Tap a name for stats, playstyle and game history." />
      <PlayerRoster
        players={roster}
        canAdd={access.canPlay}
        isAdmin={access.isAdmin}
      />
    </div>
  );
}
