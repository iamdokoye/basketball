import { careerTotals, listGames, listPlayers } from "@/lib/queries";
import { getAccess } from "@/lib/access";
import {
  computePlayerAttributeProfiles,
  computeTodayFatigue,
} from "@/lib/attributes";
import { playerStrengths, recentTeammateCounts } from "@/lib/balance";
import { leagueTimeZone } from "@/lib/format";
import { pairStats } from "@/lib/chemistry";
import { TeamBuilder } from "./TeamBuilder";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Team builder",
  description: "Check in today's run, auto-balance fair 3v3 teams with chemistry synergy, or run a live captains snake draft.",
};

export default async function BuilderPage() {
  const [players, games, access] = await Promise.all([
    listPlayers(),
    listGames(),
    getAccess(),
  ]);
  const career = careerTotals(games, players);
  const tz = leagueTimeZone();
  const attributeProfiles = computePlayerAttributeProfiles(players, games, tz);
  const todayFatigue = computeTodayFatigue(players, games, attributeProfiles, access.now, tz);
  const strengths = Object.fromEntries(
    playerStrengths(career, attributeProfiles, todayFatigue),
  );
  const pillars = Object.fromEntries(
    [...attributeProfiles.entries()].map(([id, prof]) => [id, prof.pillars]),
  );
  const teammateRepeats = recentTeammateCounts(games, access.now, tz);

  // Compute synergy map for all pairs
  const pairs = pairStats(games);
  const synergies: Record<string, number> = {};
  for (const p of pairs) {
    const k = p.a.id < p.b.id ? `${p.a.id}-${p.b.id}` : `${p.b.id}-${p.a.id}`;
    const winRate = p.together.gp > 0 ? (p.together.wins / p.together.gp) * 100 : 50;
    synergies[k] = winRate;
  }

  return (
    <TeamBuilder
      players={players}
      career={career}
      strengths={strengths}
      pillars={pillars}
      synergies={synergies}
      initialTeammateRepeats={teammateRepeats}
    />
  );
}
