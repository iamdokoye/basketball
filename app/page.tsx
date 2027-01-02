import Link from "next/link";
import { getAccess } from "@/lib/access";
import { leagueGameDay, leagueTimeZone } from "@/lib/format";
import { getMe } from "@/lib/identity";
import { computeMvp, groupByPeriod, localDate, monthKey, weekKey } from "@/lib/mvp";
import { groupBySeason, seasonKey, seasonLabel, seasonMode } from "@/lib/seasons";
import { careerTotals, listGames, listPlayers } from "@/lib/queries";
import { rankPlayers, type Ranked } from "@/lib/rankings";
import { GameRow } from "@/app/components/GameRow";
import { Avatar, shortName } from "@/app/components/Avatar";
import { InjuredBadge } from "@/app/components/InjuredBadge";
import { InstallHint } from "@/app/components/InstallHint";
import { LiveGames } from "@/app/components/LiveGames";
import { MvpCard } from "@/app/components/MvpCard";
import { SectionHeader } from "@/app/components/PageHeader";
import { SessionStatus } from "@/app/components/SessionStatus";
import { Countdown } from "@/app/components/Countdown";
import { buildCards, cardsLock, groupByYear, yearKey } from "@/lib/cards";

export const dynamic = "force-dynamic";

/** Newest games shown on Home; the rest are under Games. */
const LATEST_GAMES = 3;

export default async function Home() {
  const [games, players, access, me] = await Promise.all([
    listGames(),
    listPlayers(),
    getAccess(),
    getMe(),
  ]);
  const final = games
    .filter((g) => g.status === "final")
    .sort((a, b) => b.startMs - a.startMs || b.id - a.id);

  // The latest week with games: its MVP, results and title cards belong together.
  const tz = leagueTimeZone();
  const day = leagueGameDay();
  const sMode = seasonMode();
  const currentSeasonKey = seasonKey(access.now, tz, sMode);
  const currentSeasonLabel = seasonLabel(currentSeasonKey);
  const seasons = groupBySeason(games, tz, sMode);
  const seasonGames = seasons.find((s) => s.key === currentSeasonKey)?.games ?? [];
  const prevSeason = seasons.find((s) => s.key < currentSeasonKey);

  const seasonCareer = careerTotals(seasonGames, players);
  const { rows: ranked } = rankPlayers(seasonCareer, "rating", seasonGames.length);
  const top3 = ranked.filter((r) => r.rank !== null).slice(0, 3);
  const mine = me ? ranked.find((r) => r.playerId === me.playerId) : undefined;
  const allTimeMine = me
    ? rankPlayers(careerTotals(games, players), "rating", final.length).rows.find(
        (r) => r.playerId === me.playerId,
      )
    : undefined;
  const week = groupByPeriod(games, "week", tz, day)[0];
  const isThisWeek = week?.key === weekKey(access.now, tz, day);
  const weekMvp = week ? computeMvp(week.games) : null;
  // The current week's cards stay face-down until the session is over.
  const lock = cardsLock(access.now, games, tz);
  const cardsHidden = lock.locked && isThisWeek;

  // Last year's black-and-gold recap slideshow, on Home for the first two weeks of January.
  const { m, d } = localDate(access.now, tz);
  const thisMonth = monthKey(access.now, tz);
  const thisYear = yearKey(access.now, tz);
  const lastYearPeriod =
    m === 1 && d <= 14 ? groupByYear(games, tz).find((p) => p.key < thisYear) : undefined;
  const lastYearFinals = lastYearPeriod?.games ?? [];
  const lastYearCards = lastYearPeriod
    ? buildCards(lastYearFinals, "year", lastYearPeriod)
    : [];

  // Last month's recap slideshow, on Home for the first week of the new month.
  const lastMonthPeriod =
    d <= 7 ? groupByPeriod(games, "month", tz, day).find((p) => p.key < thisMonth) : undefined;
  const lastMonthFinals = lastMonthPeriod?.games ?? [];
  const lastMonthCards = lastMonthPeriod
    ? buildCards(lastMonthFinals, "month", lastMonthPeriod)
    : [];

  return (
    <div className="space-y-8">
      <h1 className="sr-only">Pickup League</h1>

      <LiveGames games={games} canScore={access.canPlay} />
      <SessionStatus access={access} />

      {me ? (
        <Link
          href="/me"
          className="glass-1 flex items-center gap-3.5 rounded-2xl p-4 active:scale-[0.99]"
        >
          <Avatar id={me.playerId} name={me.name} size="md" tone="ink" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-bold">{me.name}</span>
            <span className="tabular block text-sm text-muted">
              {mine
                ? `${currentSeasonLabel}: ${mine.rank ? `Ranked #${mine.rank}` : "Unranked"} · ${mine.rating.toFixed(1)} rating · ${mine.wins}-${mine.losses}`
                : allTimeMine
                  ? `${currentSeasonLabel}: No games yet · All time: ${allTimeMine.wins}-${allTimeMine.losses} (${allTimeMine.rating.toFixed(1)} rtg)`
                  : "No games yet"}
            </span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-court-ink">Your page →</span>
        </Link>
      ) : (
        <section className="glass-1 space-y-3 rounded-2xl p-4">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">New here?</h2>
            <p className="text-sm text-muted">
              Pick your name to see your own rank, games and trophies. No password needed.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/me"
              className="grid h-11 place-items-center rounded-full bg-court-ink px-5 text-sm font-semibold text-white active:scale-95"
            >
              Pick your name
            </Link>
            <Link
              href="/guide"
              className="grid h-11 place-items-center rounded-full bg-black/[0.06] px-5 text-sm font-semibold active:scale-95"
            >
              How it works
            </Link>
          </div>
        </section>
      )}

      <InstallHint />

      {lastYearPeriod && lastYearFinals.length > 0 && lastYearCards.length > 0 && (
        <section>
          {/* Yearly Showcase Hero Card (Black & Gold) */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#140e04] via-[#451a03] to-[#a16207] p-5 text-white shadow-lg ring-1 ring-amber-300/30">
            <div
              className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-amber-300/25 blur-3xl"
              aria-hidden
            />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-2 w-2 rounded-full bg-amber-300" />
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-200">
                    Yearly Showcase
                  </span>
                </div>
                <h3 className="text-2xl font-black tracking-tight text-amber-50 sm:text-3xl">
                  {lastYearPeriod.label} Recap
                </h3>
                <p className="max-w-md text-xs font-medium text-white/80">
                  The year&apos;s MVPs, gold title cards and month-by-month roll call with music.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-semibold text-white/80">
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 backdrop-blur-sm">
                    {lastYearFinals.length} {lastYearFinals.length === 1 ? "game" : "games"}
                  </span>
                  <span className="rounded-full bg-amber-300/15 px-2.5 py-0.5 text-amber-100 backdrop-blur-sm">
                    {lastYearCards.length} {lastYearCards.length === 1 ? "gold card" : "gold cards"}
                  </span>
                  <Link
                    href={`/cards?tier=year&period=${lastYearPeriod.key}`}
                    className="rounded-full bg-white/10 px-2.5 py-0.5 text-amber-100 underline-offset-2 backdrop-blur-sm hover:bg-white/20 hover:underline"
                  >
                    View gold cards →
                  </Link>
                </div>
              </div>

              <Link
                href={`/cards/show?tier=year&period=${lastYearPeriod.key}&from=home`}
                className="group flex shrink-0 items-center justify-center gap-3 rounded-2xl bg-amber-300 px-5 py-3.5 text-sm font-black text-stone-950 shadow-md transition-all hover:bg-amber-200 active:scale-[0.98] sm:self-center"
              >
                <span
                  className="grid h-8 w-8 place-items-center rounded-full bg-stone-950 text-amber-300 transition-transform group-hover:scale-105"
                  aria-hidden
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
                <span>Watch {lastYearPeriod.label} recap</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      {lastMonthPeriod && lastMonthFinals.length > 0 && lastMonthCards.length > 0 && (
        <section>
          {/* Slideshow Hero Card */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b1226] via-[#172554] to-[#1e40af] p-5 text-white shadow-lg">
            <div
              className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-blue-400/20 blur-3xl"
              aria-hidden
            />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-2 w-2 rounded-full bg-blue-400" />
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-blue-200">
                    Monthly Showcase
                  </span>
                </div>
                <h3 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
                  {lastMonthPeriod.label.split(" ")[0]} Recap
                </h3>
                <p className="max-w-md text-xs font-medium text-white/80">
                  The month&apos;s MVPs and stat leaders as a slideshow with sound.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-semibold text-white/70">
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 backdrop-blur-sm">
                    {lastMonthFinals.length} {lastMonthFinals.length === 1 ? "game" : "games"}
                  </span>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 backdrop-blur-sm">
                    {lastMonthCards.length} {lastMonthCards.length === 1 ? "title card" : "title cards"}
                  </span>
                </div>
              </div>

              <Link
                href={`/cards/show?tier=month&period=${lastMonthPeriod.key}&from=home`}
                className="group flex shrink-0 items-center justify-center gap-3 rounded-2xl bg-white px-5 py-3.5 text-sm font-black text-ink shadow-md transition-all hover:bg-white/95 active:scale-[0.98] sm:self-center"
              >
                <span
                  className="grid h-8 w-8 place-items-center rounded-full bg-ink text-white transition-transform group-hover:scale-105"
                  aria-hidden
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
                <span>Watch slideshow</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <SectionHeader title="Latest games" href="/games" link="All results" />
        {final.length === 0 ? (
          <p className="glass-1 rounded-2xl p-6 text-center text-sm text-muted">
            No games yet. Results show up here after the first one.
          </p>
        ) : (
          <ul className="space-y-3">
            {final.slice(0, LATEST_GAMES).map((g) => (
              <GameRow key={g.id} game={g} />
            ))}
          </ul>
        )}
      </section>

      {week && weekMvp && (
        <section className="space-y-3">
          <SectionHeader
            title={isThisWeek ? "This week" : "Last week played"}
            href="/mvp?tab=weekly"
            link="Past MVPs"
          />
          <MvpCard
            kind="week"
            periodLabel={week.label}
            isCurrent={isThisWeek}
            result={weekMvp}
            href={`/rankings?view=week&p=${encodeURIComponent(week.key)}`}
          />
          <div className="grid grid-cols-2 gap-3">
            <Link href="/cards" className="glass-1 rounded-2xl p-4 active:scale-[0.99]">
              <span className="block font-bold">Title cards</span>
              <span className="block text-sm text-muted">
                {cardsHidden && lock.unlockAt ? (
                  <>
                    Out in <Countdown target={lock.unlockAt} serverNow={access.now} compact />
                  </>
                ) : (
                  "See who led each stat"
                )}
              </span>
            </Link>
            <Link href="/digest" className="glass-1 rounded-2xl p-4 active:scale-[0.99]">
              <span className="block font-bold">Weekly recap</span>
              <span className="block text-sm text-muted">Share it in the group chat</span>
            </Link>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <SectionHeader
          title={`Top players · ${currentSeasonLabel}`}
          href="/rankings"
          link="Full rankings"
        />
        {top3.length === 0 ? (
          <div className="glass-1 space-y-3 rounded-2xl p-6 text-center text-sm text-muted">
            <p>
              No games in the {currentSeasonLabel} season yet. Stats reset at the start of every year.
            </p>
            {final.length > 0 && (
              <div className="flex flex-wrap justify-center gap-2">
                {prevSeason && (
                  <Link
                    href={`/rankings?view=year&p=${encodeURIComponent(prevSeason.key)}`}
                    className="rounded-full bg-court-ink px-4 py-1.5 text-xs font-bold text-white active:scale-95"
                  >
                    {prevSeason.label} rankings
                  </Link>
                )}
                <Link
                  href="/rankings?view=all"
                  className="rounded-full bg-black/[0.06] px-4 py-1.5 text-xs font-bold text-ink active:scale-95"
                >
                  All-time rankings
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 items-end gap-2.5 pt-4">
            {[2, 1, 3].map((place) => {
              const r: Ranked | undefined = top3[place - 1];
              if (!r) return <div key={place} />;
              const first = place === 1;
              return (
                <Link
                  key={place}
                  href={`/players/${r.playerId}`}
                  className={`relative flex flex-col items-center rounded-2xl p-3 text-center ${
                    first ? "glass-2 -mt-4 pt-7 shadow-md" : "glass-1 pt-6"
                  }`}
                >
                  <span
                    className={`tabular absolute -top-3 grid place-items-center rounded-full font-extrabold shadow-sm ${
                      first
                        ? "h-7 w-7 bg-court-soft text-sm text-white"
                        : "h-6 w-6 bg-white text-xs text-ink ring-1 ring-black/10"
                    }`}
                  >
                    {place}
                  </span>
                  <Avatar
                    id={r.playerId}
                    name={r.name}
                    size={first ? "lg" : "md"}
                    tone={first ? "ink" : "soft"}
                  />
                  <span className="mt-2 flex w-full items-center justify-center gap-1 text-sm font-bold">
                    <span className="truncate">{shortName(r.name)}</span>
                    {r.injured && <InjuredBadge size="sm" />}
                  </span>
                  <span
                    className={`tabular text-xs font-semibold ${first ? "text-court-ink" : "text-muted"}`}
                  >
                    {r.rating.toFixed(1)} rtg
                  </span>
                  <span
                    className={`tabular mt-2 w-full rounded py-1 text-[10px] font-semibold uppercase tracking-wide ${
                      first
                        ? "bg-court-soft/10 text-court-ink"
                        : "bg-white/50 text-muted"
                    }`}
                  >
                    {r.wins}-{r.losses} rec
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

    </div>
  );
}
