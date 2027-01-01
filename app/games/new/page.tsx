import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccess } from "@/lib/access";
import {
  computePlayerAttributeProfiles,
  computeTodayFatigue,
} from "@/lib/attributes";
import { playerStrengths, recentTeammateCounts } from "@/lib/balance";
import { leagueTimeZone } from "@/lib/format";
import { careerTotals, listGames, listPlayers } from "@/lib/queries";
import { isPlayable, teamById } from "@/lib/tournaments";
import { getTournament } from "@/lib/tournamentStore";
import { MatchGameForm } from "./MatchGameForm";
import NewGameForm from "./NewGameForm";
import { AdminUnlockCard } from "./AdminUnlockCard";
import { PageHeader } from "@/app/components/PageHeader";

export const dynamic = "force-dynamic";
export const metadata = { title: "New game" };

export default async function NewGamePage({
  searchParams,
}: {
  searchParams?: Promise<{ teamA?: string; teamB?: string; event?: string; match?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const initialA = params.teamA ? params.teamA.split(",").map(Number).filter(Boolean) : [];
  const initialB = params.teamB ? params.teamB.split(",").map(Number).filter(Boolean) : [];

  const access = await getAccess();
  if (!access.canPlay) {
    const query = new URLSearchParams({
      ...(params.teamA ? { teamA: params.teamA } : {}),
      ...(params.teamB ? { teamB: params.teamB } : {}),
      ...(params.event ? { event: params.event } : {}),
      ...(params.match ? { match: params.match } : {}),
    }).toString();
    const returnTo = "/games/new" + (query ? `?${query}` : "");

    return (
      <AdminUnlockCard
        returnTo={returnTo}
        opensAt={access.opensAt}
        windowLabel={access.windowLabel}
        serverNow={access.now}
        adminConfigured={access.adminConfigured}
      />
    );
  }

  // A tournament match: the squads and target are set, and the result goes back to the tournament.
  if (params.event) {
    const t = await getTournament(params.event);
    const m = t?.matches.find((x) => x.id === params.match);
    const a = t && teamById(t, m?.teamAId);
    const b = t && teamById(t, m?.teamBId);
    if (!t || !m || !a || !b || !isPlayable(t, m)) redirect(t ? `/tournaments/${t.id}` : "/tournaments");
    const names = new Map((await listPlayers()).map((p) => [p.id, p.name]));
    const squad = (s: typeof a) => ({
      name: s.name,
      players: s.playerIds.flatMap((id) => {
        const name = names.get(id);
        return name ? [{ id, name }] : [];
      }),
    });
    return (
      <div className="space-y-4">
        <PageHeader
          back={{ href: `/tournaments/${t.id}`, label: t.name }}
          title={`${a.name} vs ${b.name}`}
          description={m.label}
        />
        <MatchGameForm
          tournamentId={t.id}
          matchId={m.id}
          target={t.targetScore}
          squads={{ A: squad(a), B: squad(b) }}
        />
      </div>
    );
  }

  const [allPlayers, games] = await Promise.all([listPlayers(), listGames()]);
  const players = allPlayers.filter((p) => !p.archived);
  const tz = leagueTimeZone();
  const attributeProfiles = computePlayerAttributeProfiles(allPlayers, games, tz);
  const todayFatigue = computeTodayFatigue(allPlayers, games, attributeProfiles, access.now, tz);
  const strengths = Object.fromEntries(
    playerStrengths(careerTotals(games, allPlayers), attributeProfiles, todayFatigue),
  );
  const pillars = Object.fromEntries(
    [...attributeProfiles.entries()].map(([id, prof]) => [id, prof.pillars]),
  );
  const teammateRepeats = recentTeammateCounts(games, access.now, tz);

  if (players.length < 2) {
    return (
      <div className="glass-1 rounded-2xl p-6 text-center">
        <p className="font-semibold">Add at least two players first.</p>
        <Link
          href="/players"
          className="mt-3 inline-block rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper"
        >
          Go to roster
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ href: "/play", label: "Play" }}
        title="New game"
      />

      {access.isAdmin && !access.windowOpen && (
        <p className="rounded-2xl bg-amber-500/15 px-4 py-3 text-sm font-medium text-amber-950">
          Outside league hours ({access.windowLabel}). You can start this game because you&apos;re the admin.
        </p>
      )}

      <NewGameForm
        players={players.map((p) => ({ id: p.id, name: p.name, injured: p.injured }))}
        strengths={strengths}
        pillars={pillars}
        initialTeammateRepeats={teammateRepeats}
        initialA={initialA}
        initialB={initialB}
        isAdmin={access.isAdmin}
        windowOpen={access.windowOpen}
      />
    </div>
  );
}
