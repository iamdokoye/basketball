import { getAccess } from "@/lib/access";
import { leagueTimeZone } from "@/lib/format";
import { listGames, listPlayers, careerTotals, listVotedAwards } from "@/lib/queries";
import { comparePlayers } from "@/lib/compare";
import { CompareView } from "./CompareView";
import { rankPlayers } from "@/lib/rankings";
import {
  groupBySeason,
  pickSeason,
  seasonKey,
  seasonMode,
  seasonOptions,
} from "@/lib/seasons";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Compare players",
  description: "Compare any two pickup basketball players head-to-head with direct matchup records, season and all-time stats, and trophy shelves.",
};

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ p1?: string; p2?: string; season?: string }>;
}) {
  const params = await searchParams;
  const [players, games, votedAwards, access] = await Promise.all([
    listPlayers(),
    listGames(),
    listVotedAwards(),
    getAccess(),
  ]);

  const tz = leagueTimeZone();
  const mode = seasonMode();
  const currentKey = seasonKey(access.now, tz, mode);
  const seasons = groupBySeason(games, tz, mode);
  const picked = pickSeason(seasons, games, params.season, currentKey);
  const options = [
    ...seasonOptions(seasons, currentKey),
    { key: "all", label: "All time" },
  ];

  const activePlayers = players.filter((p) => !p.archived);
  const seasonCareer = careerTotals(picked.games, players);
  const allTimeCareer = careerTotals(games, players);
  const rankBase = picked.games.length > 0 ? seasonCareer : allTimeCareer;
  const rankFinals =
    picked.games.length > 0
      ? picked.games.length
      : games.filter((g) => g.status === "final").length;
  const { rows: ranked } = rankPlayers(rankBase, "rating", rankFinals);

  // Default to the top 2 ranked active players if params not provided
  const defaultP1 = activePlayers.find((p) => p.id === ranked[0]?.playerId)?.id ?? activePlayers[0]?.id ?? 1;
  const defaultP2 = activePlayers.find((p) => p.id === ranked[1]?.playerId)?.id ?? activePlayers[1]?.id ?? 2;

  const p1Id = params.p1 ? Number(params.p1) : defaultP1;
  const p2Id = params.p2 ? Number(params.p2) : defaultP2;

  const data = comparePlayers(p1Id, p2Id, players, picked.games, seasonCareer, votedAwards);

  return (
    <CompareView
      players={players}
      p1Id={p1Id}
      p2Id={p2Id}
      data={data}
      seasonKey={picked.key}
      seasonLabel={picked.key === "all" ? "All time" : `${picked.label} season`}
      seasonOptions={options}
    />
  );
}
