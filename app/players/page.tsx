import Link from "next/link";
import { getAccess } from "@/lib/access";
import { leagueTimeZone } from "@/lib/format";
import { careerTotals, listGames, listPlayers } from "@/lib/queries";
import {
  groupBySeason,
  pickSeason,
  seasonKey,
  seasonMode,
  seasonOptions,
} from "@/lib/seasons";
import { fmtAvg } from "@/lib/stats";
import { PlayerRoster } from "./PlayerRoster";
import { PageHeader } from "@/app/components/PageHeader";

export const dynamic = "force-dynamic";
export const metadata = { title: "Players" };

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<{ season?: string }>;
}) {
  const { season: requestedSeason } = await searchParams;
  const [players, games, access] = await Promise.all([
    listPlayers(),
    listGames(),
    getAccess(),
  ]);
  const tz = leagueTimeZone();
  const mode = seasonMode();
  const currentKey = seasonKey(access.now, tz, mode);
  const seasons = groupBySeason(games, tz, mode);
  const picked = pickSeason(seasons, games, requestedSeason, currentKey);
  const options = [
    ...seasonOptions(seasons, currentKey),
    { key: "all", label: "All time" },
  ];

  const totals = new Map(
    careerTotals(picked.games, players).map((c) => [c.playerId, c]),
  );

  const emptyText =
    picked.key === "all" ? "No games yet" : `No games in ${picked.label} yet`;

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
          : emptyText,
    };
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Players"
        description={
          picked.key === "all"
            ? "All-time stats across every season. Tap a name for full profile."
            : `${picked.label} season stats. Resets every year — pick All time for career totals.`
        }
      />

      <nav
        aria-label="Season stats filter"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {options.map((o) =>
          o.key === picked.key ? (
            <span
              key={o.key}
              aria-current="page"
              className="shrink-0 rounded-full bg-court-ink px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              {o.label}
            </span>
          ) : (
            <Link
              key={o.key}
              href={`/players?season=${encodeURIComponent(o.key)}`}
              className="glass-1 shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold text-muted"
            >
              {o.label}
            </Link>
          ),
        )}
      </nav>

      <PlayerRoster
        players={roster}
        canAdd={access.canPlay}
        isAdmin={access.isAdmin}
      />
    </div>
  );
}
