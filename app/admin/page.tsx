import Link from "next/link";
import { getAccess } from "@/lib/access";
import { adminLogout } from "@/lib/actions";
import { Countdown } from "@/app/components/Countdown";
import { LoginForm } from "./LoginForm";
import { AwardVoteForm } from "./AwardVoteForm";
import { ExportGames } from "./ExportGames";
import { PlayerStatsTable, type AdminPlayerRow } from "./PlayerStatsTable";
import { computePlayerAttributeProfiles } from "@/lib/attributes";
import { playerStrengths } from "@/lib/balance";
import { careerTotals, listGames, listPlayers, listVotedAwards } from "@/lib/queries";
import { averageRating } from "@/lib/rating";
import { groupByPeriod, quarterKey, yearKey } from "@/lib/mvp";
import { formatGameDateTime, leagueGameDay, leagueTimeZone } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { returnTo: rawReturnTo } = await searchParams;
  const returnTo =
    typeof rawReturnTo === "string" &&
    rawReturnTo.startsWith("/") &&
    !rawReturnTo.startsWith("//")
      ? rawReturnTo
      : undefined;
  const [a, players, games, votedAwards] = await Promise.all([
    getAccess(),
    listPlayers(),
    listGames(),
    listVotedAwards(),
  ]);

  const tz = leagueTimeZone();
  const day = leagueGameDay();
  const years = groupByPeriod(games, "year", tz, day);
  const quarters = groupByPeriod(games, "quarter", tz, day);
  const thisYear = yearKey(a.now, tz);
  const thisQuarter = quarterKey(a.now, tz);

  const career = careerTotals(games, players);
  const careerMap = new Map(career.map((c) => [c.playerId, c]));
  const attrProfiles = computePlayerAttributeProfiles(players, games, tz);
  const strengths = playerStrengths(career, attrProfiles);
  const adminPlayerRows: AdminPlayerRow[] = players.map((p) => {
    const c = careerMap.get(p.id);
    const prof = attrProfiles.get(p.id)!;
    return {
      id: p.id,
      name: p.name,
      archived: p.archived,
      injured: p.injured,
      jersey: p.jersey ?? null,
      gp: c?.gp ?? 0,
      wins: c?.wins ?? 0,
      losses: c?.losses ?? 0,
      rating: c && c.gp > 0 ? averageRating(c.ratingSum, c.ratingW) : 0,
      strength: strengths.get(p.id) ?? 6.5,
      heightCm: p.heightCm ?? null,
      weightKg: p.weightKg ?? null,
      wingspanCm: p.wingspanCm ?? null,
      rated: prof.rated,
      role3v3: prof.role3v3,
      derivedRole3v3: prof.derivedRole3v3,
      role3v3Override: prof.role3v3Override,
      versatility: prof.versatility,
      roleScores: prof.roleScores,
      derived: prof.derived,
      effective: prof.effective,
      overrides: prof.overrides,
      pts: c?.pts ?? 0,
      fgm: c?.fgm ?? 0,
      fga: c?.fga ?? 0,
      fg3m: c?.fg3m ?? 0,
      fg3a: c?.fg3a ?? 0,
      ftm: c?.ftm ?? 0,
      fta: c?.fta ?? 0,
      reb: c?.reb ?? 0,
      ast: c?.ast ?? 0,
      stl: c?.stl ?? 0,
      blk: c?.blk ?? 0,
      tov: c?.tov ?? 0,
      sec: c?.sec ?? 0,
    };
  });

  const periodList = [
    ...years.map((y) => ({ key: y.key, label: `Year ${y.label}` })),
    ...quarters.map((q) => ({ key: q.key, label: `Quarter ${q.label}` })),
  ];
  if (!periodList.some((p) => p.key === thisYear)) {
    periodList.unshift({ key: thisYear, label: `Year ${thisYear}` });
  }
  if (!periodList.some((p) => p.key === thisQuarter)) {
    periodList.unshift({ key: thisQuarter, label: `Quarter ${thisQuarter}` });
  }

  return (
    <div className="space-y-5">
      <h1 className="px-1 text-[28px] font-extrabold leading-9 tracking-tight">Admin</h1>

      <div className="glass-1 space-y-2 rounded-2xl p-4">
        <div className="label text-muted">Who can edit</div>
        <p className="text-sm">
          <b>Everyone</b> can view stats at any time. During <b>{a.windowLabel}</b> anyone can score games and add
          players. Everything else needs the admin password.
        </p>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span className={`h-2 w-2 rounded-full ${a.windowOpen ? "animate-pulse bg-win" : "bg-stone-400"}`} />
          {a.windowOpen ? (
            <span>
              Scoring is open, closes in{" "}
              {a.closesAt ? <Countdown target={a.closesAt} serverNow={a.now} /> : `at ${a.windowEnds}`}
            </span>
          ) : (
            <span>
              Scoring is closed, opens in{" "}
              {a.opensAt ? <Countdown target={a.opensAt} serverNow={a.now} /> : "the next window"}
            </span>
          )}
        </p>
      </div>

      {a.isAdmin ? (
        <div className="space-y-5">
          <div className="glass-2 space-y-3 rounded-2xl p-4">
            <p className="text-sm font-semibold">You&apos;re signed in as admin on this device.</p>
            <p className="text-sm text-muted">
              You can edit at any time, rename or archive players, reopen finished games, delete games, and award peer honors.
            </p>
            <form action={adminLogout}>
              <button className="h-11 rounded-full bg-ink px-6 text-sm font-semibold text-paper active:scale-95">
                Sign out
              </button>
            </form>
          </div>

          <div className="glass-1 flex items-center justify-between gap-4 rounded-2xl border border-amber-500/20 p-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl">🏀</span>
                <span className="font-extrabold text-ink">
                  {a.windowOpen ? "Start a Game" : "Start Late / Off-Hours Game"}
                </span>
                {!a.windowOpen && (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                    Off-hours
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">
                {a.windowOpen
                  ? "Tip off a new pickup game, King of the Court tournament, or timed match."
                  : `Window is currently closed (${a.windowLabel}). As admin, you can tip off late games, makeup games, or weeknight runs anytime.`}
              </p>
            </div>
            <Link
              href="/games/new"
              className="shrink-0 rounded-full bg-ink px-4 py-2 text-xs font-bold text-paper shadow-xs transition active:scale-95"
            >
              + Tip Off
            </Link>
          </div>

          {/* Admin player scouting attributes & career stats table */}
          <PlayerStatsTable rows={adminPlayerRows} />

          {/* Record peer-voted awards (e.g. Most Spectacular Player) */}
          <AwardVoteForm
            players={players}
            periods={periodList}
            votedAwards={votedAwards}
          />

          <ExportGames
            games={[...games]
              .sort((x, y) => y.startMs - x.startMs || y.id - x.id)
              .map((g) => ({
                id: g.id,
                label: `#${g.id} · ${formatGameDateTime(g.playedAt, tz)}`,
                score: `${g.score.A}–${g.score.B}${g.status === "live" ? " (live)" : ""}`,
              }))}
          />
        </div>
      ) : a.adminConfigured ? (
        <LoginForm returnTo={returnTo} />
      ) : (
        <p className="rounded-2xl bg-loss/10 p-4 text-sm font-semibold text-loss">
          Admin sign-in isn&apos;t set up yet. Add ADMIN_PASSWORD to the server environment.
        </p>
      )}
    </div>
  );
}
