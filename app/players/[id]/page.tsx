import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAccess } from "@/lib/access";
import {
  ROLE_3V3_META,
  computePlayerAttributeProfiles,
  formatHeightShort,
} from "@/lib/attributes";
import { readMe } from "@/lib/identity";
import { averageRating, gameContext, rateLine } from "@/lib/rating";
import { pairStats, relationsFor, type Mate } from "@/lib/chemistry";
import { formatShortDay, leagueGameDay, leagueTimeZone } from "@/lib/format";
import { groupBySeason, seasonKey, seasonLabel, seasonMode, seasonOptions } from "@/lib/seasons";
import { clutchTotals } from "@/lib/clutch";
import { singleGameRecords, winStreaks } from "@/lib/records";
import { shelfEntries, trophyShelf } from "@/lib/trophies";
import { careerTotals, listGames, listPlayers, listVotedAwards, type CareerLine } from "@/lib/queries";
import { rankPlayers } from "@/lib/rankings";
import {
  emptyLine,
  fmtMinutes,
} from "@/lib/stats";
import { Avatar } from "@/app/components/Avatar";
import { BackLink } from "@/app/components/PageHeader";
import { ViewTabs } from "@/app/components/ViewTabs";
import { InjuredBadge } from "@/app/components/InjuredBadge";
import { InjuryToggle } from "@/app/components/InjuryToggle";
import { NicknamesButton } from "@/app/components/NicknamesEditor";
import { PhysicalsEditor } from "@/app/components/PhysicalsEditor";
import { RenamePlayerButton } from "@/app/components/RenamePlayer";
import { RatingTrend, type TrendPoint } from "@/app/components/RatingTrend";
import { computePlayerArchetype } from "@/lib/badges";
import { getPlayerMilestones } from "@/lib/milestones";
import { PlayerBadges } from "@/app/components/PlayerBadges";
import { PlayerMilestonesCard } from "@/app/components/PlayerMilestonesCard";
import { PlayerStatsView, type PlayerStatsScope, type SeasonSplitRow } from "@/app/components/PlayerStatsView";
import { computePlayerShotProfile, zoneRecordsFromGames } from "@/lib/shotZones";
import { ShotHeatmap } from "@/app/components/ShotHeatmap";
import { generateScoutingReport } from "@/lib/scouting";
import { PlayerScoutingReport } from "@/app/components/PlayerScoutingReport";
import { ScoutingProfileCard } from "@/app/components/ScoutingProfileCard";
import { buildPlayerGameInsights } from "@/lib/playerHistory";
import { PlayerGameHistory } from "@/app/components/PlayerGameHistory";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const playerId = Number(id);
  const [players, games] = await Promise.all([listPlayers(), listGames()]);
  const player = players.find((p) => p.id === playerId);
  if (!player) return { title: "Player not found" };

  const tz = leagueTimeZone();
  const mode = seasonMode();
  const currentKey = seasonKey(Date.now(), tz, mode);
  const currentLabel = seasonLabel(currentKey);
  const seasonGames = groupBySeason(games, tz, mode).find((s) => s.key === currentKey)?.games ?? [];

  const seasonCareer = careerTotals(seasonGames, players);
  const seasonRow = rankPlayers(seasonCareer, "rating", seasonGames.length).rows.find(
    (r) => r.playerId === playerId,
  );
  const allCareer = careerTotals(games, players);
  const allFinals = games.filter((g) => g.status === "final").length;
  const allRow = rankPlayers(allCareer, "rating", allFinals).rows.find(
    (r) => r.playerId === playerId,
  );
  const row = seasonRow && seasonRow.gp > 0 ? seasonRow : allRow;
  const scopePrefix = seasonRow && seasonRow.gp > 0 ? `${currentLabel}: ` : "All time: ";
  const gp = row?.gp ?? 0;
  const per = (n: number) => (gp > 0 ? (n / gp).toFixed(1) : "–");
  const title = player.name;
  const description =
    gp > 0
      ? `${scopePrefix}${row?.rank ? `Rank #${row.rank} · ` : ""}${(row?.rating ?? 0).toFixed(1)} rating · ${per(row?.pts ?? 0)} PPG · ${per(row?.reb ?? 0)} RPG · ${per(row?.ast ?? 0)} APG in ${gp} games`
      : "Pickup League player profile";
  return {
    title,
    description,
    openGraph: { title, description, type: "profile" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function PlayerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const playerId = Number(id);
  const [players, games, access, votedAwards, me] = await Promise.all([
    listPlayers(),
    listGames(),
    getAccess(),
    listVotedAwards(),
    readMe(),
  ]);
  const player = players.find((p) => p.id === playerId);
  if (!player) notFound();

  const career = careerTotals(games, players);
  const c = career.find((x) => x.playerId === playerId)!;
  const finalGames = games.filter((g) => g.status === "final");
  const { rows: allTimeRankedRows } = rankPlayers(career, "rating", finalGames.length);
  const allTimeRanked = allTimeRankedRows.find((r) => r.playerId === playerId);
  const log = games
    .filter((g) => g.status === "final")
    .flatMap((g) => {
      const line = g.lines.find((l) => l.playerId === playerId);
      return line ? [{ game: g, line }] : [];
    });

  const playerNames = new Map<number, string>(players.map((p) => [p.id, p.name]));
  const shelf = shelfEntries(
    trophyShelf(
      games,
      leagueTimeZone(),
      leagueGameDay(),
      access.now,
      votedAwards,
      playerNames,
    ).get(playerId),
  );
  const relations = relationsFor(playerId, pairStats(games));
  // Real shot locations live on the ZONE plays; games recorded before the court pad have none,
  // and the card says so rather than inventing a chart.
  const shotProfile = computePlayerShotProfile(
    playerId,
    games,
    zoneRecordsFromGames(games),
  );

  // Rating trend: the latest 15 rated games, oldest to newest.
  const TREND_GAMES = 15;
  const trend: TrendPoint[] = [...log]
    .sort((a, b) => a.game.startMs - b.game.startMs || a.game.id - b.game.id)
    .flatMap(({ game, line }) => {
      const r = rateLine(line, gameContext(game.lines, game.target, game));
      if (!r) return [];
      const mine = game.score[line.team];
      const theirs = game.score[line.team === "A" ? "B" : "A"];
      return [
        {
          gameId: game.id,
          date: formatShortDay(game.playedAt),
          rating: r.rating,
          result: mine > theirs ? "W" : mine < theirs ? "L" : "T",
          score: `${mine}–${theirs}`,
        } satisfies TrendPoint,
      ];
    })
    .slice(-TREND_GAMES);

  // Personal bests, game-winners and clutch points.
  const BEST_LABELS: Record<string, string> = {
    pts: "Points",
    reb: "Rebounds",
    ast: "Assists",
    stl: "Steals",
    blk: "Blocks",
    fg3m: "Threes",
    rating: "Rating",
  };
  const timeZone = leagueTimeZone();
  const sMode = seasonMode();
  const currentSeasonKey = seasonKey(access.now, timeZone, sMode);
  const sLabel = seasonLabel(currentSeasonKey);
  const seasons = groupBySeason(games, timeZone, sMode);
  const currentSeason = seasons.find((s) => s.key === currentSeasonKey);
  const seasonGames = currentSeason ? currentSeason.games : [];

  const pickupGames = games.filter((g) => g.gameType !== "timed");
  const timedGames = games.filter((g) => g.gameType === "timed");
  const pickupCareer = careerTotals(pickupGames, players).find((x) => x.playerId === playerId);
  const timedCareer = careerTotals(timedGames, players).find((x) => x.playerId === playerId);

  const blankSeasonLine = (): CareerLine => ({
    ...emptyLine({ id: playerId, name: player.name, team: "A" }),
    gp: 0,
    wins: 0,
    losses: 0,
    ratingSum: 0,
    ratingW: 0,
    injured: player.injured,
  });

  const seasonCareer = careerTotals(seasonGames, players);
  const seasonC = seasonCareer.find((x) => x.playerId === playerId) ?? blankSeasonLine();
  const {
    rows: seasonRankedRows,
    qualifyAt,
    totalGames,
  } = rankPlayers(seasonCareer, "rating", seasonGames.length);
  const seasonRanked = seasonRankedRows.find((r) => r.playerId === playerId);

  // Build season-by-season + All time scopes for PlayerStatsView
  const sOpts = seasonOptions(seasons, currentSeasonKey);
  const statsScopes: PlayerStatsScope[] = [
    ...sOpts.map((opt) => {
      const sGames = seasons.find((s) => s.key === opt.key)?.games ?? [];
      const sCareer = careerTotals(sGames, players).find((x) => x.playerId === playerId) ?? blankSeasonLine();
      const sPickup = careerTotals(sGames.filter((g) => g.gameType !== "timed"), players).find((x) => x.playerId === playerId);
      const sTimed = careerTotals(sGames.filter((g) => g.gameType === "timed"), players).find((x) => x.playerId === playerId);
      return {
        key: opt.key,
        label: opt.label,
        career: sCareer,
        pickupCareer: sPickup,
        timedCareer: sTimed,
      };
    }),
    {
      key: "all",
      label: "All time",
      career: c,
      pickupCareer,
      timedCareer,
    },
  ];
  const seasonRows: SeasonSplitRow[] = [
    ...sOpts.map((opt) => {
      const sGames = seasons.find((s) => s.key === opt.key)?.games ?? [];
      const sc = careerTotals(sGames, players).find((x) => x.playerId === playerId) ?? blankSeasonLine();
      return {
        key: opt.key,
        label: opt.label,
        gp: sc.gp,
        wins: sc.wins,
        losses: sc.losses,
        pts: sc.pts,
        reb: sc.reb,
        ast: sc.ast,
        stl: sc.stl,
        blk: sc.blk,
        fgm: sc.fgm,
        fga: sc.fga,
        plusMinus: sc.plusMinus,
        rating: sc.gp > 0 ? averageRating(sc.ratingSum, sc.ratingW) : 0,
        isCurrent: opt.key === currentSeasonKey,
      };
    }),
    {
      key: "all",
      label: "All time",
      gp: c.gp,
      wins: c.wins,
      losses: c.losses,
      pts: c.pts,
      reb: c.reb,
      ast: c.ast,
      stl: c.stl,
      blk: c.blk,
      fgm: c.fgm,
      fga: c.fga,
      plusMinus: c.plusMinus,
      rating: c.gp > 0 ? averageRating(c.ratingSum, c.ratingW) : 0,
    },
  ];

  const pickupBests = singleGameRecords(games, playerId, "target");
  const timedBests = singleGameRecords(games, playerId, "timed");
  const streak = winStreaks(games).find((x) => x.playerId === playerId);
  const clutch = clutchTotals(games).find((x) => x.playerId === playerId);
  // Archetypes compare against fixed bars, so feed them stats standardized to a game to 20.
  const standardAllTime =
    careerTotals(games, players, { standardize: true }).find((x) => x.playerId === playerId) ?? c;
  const allTimeArchetype = computePlayerArchetype(standardAllTime, clutch, finalGames.length);

  const seasonClutch = clutchTotals(seasonGames).find((x) => x.playerId === playerId);
  const standardSeason =
    careerTotals(seasonGames, players, { standardize: true }).find((x) => x.playerId === playerId) ??
    seasonC;
  const seasonArchetype = computePlayerArchetype(standardSeason, seasonClutch, seasonGames.length);

  const archetypeView = {
    seasonLabel: `${sLabel} Season`,
    season: seasonArchetype,
    allTime: allTimeArchetype,
    defaultView: (seasonC.gp >= 2 ? "season" : c.gp >= 2 ? "allTime" : "season") as "season" | "allTime",
  };
  const milestones = getPlayerMilestones(c);
  const scoutingReport = generateScoutingReport({
    playerId,
    playerName: player.name,
    career: c,
    games,
    clutch,
  });
  const attributeProfile = computePlayerAttributeProfiles(
    players,
    games,
    leagueTimeZone(),
  ).get(playerId)!;
  const historySummary = buildPlayerGameInsights(playerId, games, players);

  return (
    <div className="space-y-5">
      <BackLink href="/players" label="Players" />

      <div className="flex items-center gap-4">
        <Avatar
          id={player.id}
          name={player.name}
          size="lg"
          tone="ink"
          jersey={player.jersey}
        />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-[28px] font-extrabold leading-9 tracking-tight">
              {player.name}
            </h1>
            {player.jersey && (
              <span className="rounded-full bg-court-ink/10 ring-1 ring-court-ink/20 px-2 py-0.5 text-xs font-black text-court-ink">
                #{player.jersey}
              </span>
            )}
            {player.injured && <InjuredBadge />}
          </div>
          <p className="tabular text-sm font-semibold text-muted">
            {sLabel}: {seasonC.gp} {seasonC.gp === 1 ? "game" : "games"} · {seasonC.wins}-{seasonC.losses}
            {seasonC.gp > 0 && <> · {fmtMinutes(seasonC.sec / seasonC.gp)} min/g</>}
            {c.gp > seasonC.gp && (
              <> · All time: {c.gp} GP ({c.wins}-{c.losses})</>
            )}
            {player.heightCm && <> · {formatHeightShort(player.heightCm)}</>}
            {player.weightKg && <> · {Number(player.weightKg.toFixed(1))} kg</>}
            {(attributeProfile.rated || attributeProfile.role3v3Override) && (
              <> · {ROLE_3V3_META[attributeProfile.role3v3].label}</>
            )}
          </p>
          {player.nicknames.length > 0 && (
            <p className="truncate text-sm font-semibold text-court-ink">
              aka {player.nicknames.join(", ")}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-2">
        <Link
          href={me && me.playerId !== player.id ? `/compare?p1=${me.playerId}&p2=${player.id}` : `/compare?p1=${player.id}`}
          className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-semibold text-paper active:scale-95"
        >
          {me && me.playerId !== player.id ? "Compare with me" : "Compare"}
        </Link>
        {(access.isAdmin || access.canPlay || me?.playerId === player.id) && (
          <details className="group open:w-full">
            <summary className="inline-flex h-10 cursor-pointer list-none items-center rounded-full bg-black/[0.06] px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              Edit profile
            </summary>
            <div className="glass-1 mt-3 space-y-3 rounded-2xl p-4">
              {(access.canPlay || access.isAdmin) && (
                <div className="flex flex-wrap gap-2">
              <InjuryToggle
                playerId={player.id}
                injured={player.injured}
                name={player.name}
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition hover:opacity-90 active:scale-95 ${
                  player.injured
                    ? "bg-rose-500/10 text-rose-700 ring-rose-500/25"
                    : "bg-emerald-500/10 text-emerald-800 ring-emerald-500/25"
                }`}
              />
              <NicknamesButton
                playerId={player.id}
                name={player.name}
                nicknames={player.nicknames}
                className="rounded-full bg-court-soft/20 px-3 py-1 text-xs font-semibold text-court-ink ring-1 ring-court-ink/20 transition hover:bg-court-soft/30 active:scale-95"
              />
              {access.isAdmin && (
                <RenamePlayerButton
                  playerId={player.id}
                  name={player.name}
                  className="rounded-full bg-sub/10 px-3 py-1 text-xs font-semibold text-sub ring-1 ring-sub/20 transition hover:bg-sub/15 active:scale-95"
                />
              )}
                </div>
              )}
              <PhysicalsEditor
                playerId={player.id}
                currentHeightCm={player.heightCm}
                currentWeightKg={player.weightKg}
                currentWingspanCm={player.wingspanCm}
                compact
              />
            </div>
          </details>
        )}
      </div>

      <ViewTabs
        label="Player profile"
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <>
      {(seasonRanked || allTimeRanked) && (
        <Link
          href={seasonRanked ? "/rankings" : "/rankings?view=all"}
          className="glass-2 flex items-center justify-between rounded-2xl p-4 active:scale-[0.99]"
        >
          <div>
            <div className="label text-muted">{sLabel} season rank</div>
            <div className="text-3xl font-extrabold tracking-tight">
              {seasonRanked?.rank ? (
                `#${seasonRanked.rank}`
              ) : player.injured ? (
                <span className="text-2xl text-rose-600">Inactive</span>
              ) : seasonC.gp === 0 ? (
                <span className="text-2xl text-muted">No games yet</span>
              ) : (
                <span className="text-2xl text-muted">Not ranked yet</span>
              )}
            </div>
            {player.injured ? (
              <p className="text-xs font-medium text-rose-600">
                Injured · Averages frozen at {seasonC.gp} {seasonC.gp === 1 ? "game" : "games"}
              </p>
            ) : seasonC.gp === 0 ? (
              <p className="text-xs font-medium text-muted">
                Season resets Jan 1
                {allTimeRanked && (
                  <>
                    {" "}· All time: {allTimeRanked.rank ? `#${allTimeRanked.rank}` : "unranked"} ({allTimeRanked.rating.toFixed(1)}/10)
                  </>
                )}
              </p>
            ) : seasonRanked?.rank === null ? (
              <p className="text-xs font-medium text-muted">
                Needs {qualifyAt} of {totalGames} games to be ranked
              </p>
            ) : allTimeRanked && c.gp > seasonC.gp ? (
              <p className="text-xs font-medium text-muted">
                All time: {allTimeRanked.rank ? `#${allTimeRanked.rank}` : "unranked"} ({allTimeRanked.rating.toFixed(1)}/10)
              </p>
            ) : null}
          </div>
          <div className="text-right">
            <div className="label text-muted">{sLabel} rating</div>
            <div className="tabular text-3xl font-extrabold tracking-tight text-court-ink">
              {seasonRanked ? seasonRanked.rating.toFixed(1) : "–"}
              {seasonRanked && (
                <span className="text-sm font-bold text-muted">/10</span>
              )}
            </div>
          </div>
        </Link>
      )}

      {shelf.length > 0 && (
        <section className="space-y-2">
          <h2 className="label px-1">Trophies & honors</h2>
          <div className="flex flex-wrap gap-2">
            {shelf.map((t) => (
              <span
                key={t.label}
                className="tabular inline-flex items-center gap-1.5 rounded-full bg-court-soft/10 px-3 py-1 text-xs font-semibold ring-1 ring-court-soft/25"
              >
                <span aria-hidden>🏆</span>
                {t.label}
                {t.count > 1 && (
                  <span className="font-extrabold text-court-ink">
                    ×{t.count}
                  </span>
                )}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="label">Rating trend</h2>
          {trend.length >= 2 && (
            <span className="text-xs font-semibold text-muted">
              Last {trend.length} games
            </span>
          )}
        </div>
        {trend.length >= 2 ? (
          <RatingTrend points={trend} />
        ) : (
          <p className="glass-1 rounded-2xl p-5 text-center text-sm text-muted">
            The trend appears after two rated games.
          </p>
        )}
      </section>

      <PlayerBadges viewData={archetypeView} playerId={playerId} />

      <PlayerMilestonesCard milestones={milestones} />
              </>
            ),
          },
          {
            id: "stats",
            label: "Stats",
            content: (
              <>
      <PlayerStatsView
        career={c}
        pickupCareer={pickupCareer}
        timedCareer={timedCareer}
        scopes={statsScopes}
        defaultScopeKey={currentSeasonKey}
        seasonRows={seasonRows}
      />

      {(pickupBests.length > 0 || timedBests.length > 0 || clutch || (streak && streak.longest >= 2)) && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="label">Personal bests</h2>
            {pickupBests.length > 0 && timedBests.length > 0 && (
              <span className="text-[11px] font-semibold text-muted">
                Separated by game format
              </span>
            )}
          </div>

          {pickupBests.length > 0 && (
            <div className="space-y-1.5">
              {timedBests.length > 0 && (
                <div className="label text-[11px] text-court-ink px-1">First to 20 (Pickup)</div>
              )}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {pickupBests.map((b) => (
                  <Link
                    key={b.id}
                    href={`/games/${b.gameId}`}
                    className="glass-1 rounded-2xl p-3 text-center active:scale-[0.98]"
                  >
                    <div className="tabular text-2xl font-extrabold tracking-tight">
                      {b.value}
                    </div>
                    <div className="label text-muted">{BEST_LABELS[b.id] ?? b.label}</div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {timedBests.length > 0 && (
            <div className="space-y-1.5">
              <div className="label text-[11px] text-amber-700 px-1">Timed Regulation</div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {timedBests.map((b) => (
                  <Link
                    key={b.id}
                    href={`/games/${b.gameId}`}
                    className="glass-1 rounded-2xl p-3 text-center active:scale-[0.98]"
                  >
                    <div className="tabular text-2xl font-extrabold tracking-tight text-amber-900">
                      {b.value}
                    </div>
                    <div className="label text-muted">{BEST_LABELS[b.id] ?? b.label}</div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {(streak && streak.longest >= 2) || (clutch && (clutch.gameWinners > 0 || clutch.clutchPts > 0)) ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 pt-1">
              {streak && streak.longest >= 2 && (
                <div className="glass-1 rounded-2xl p-3 text-center">
                  <div className="tabular text-2xl font-extrabold tracking-tight">
                    {streak.longest}
                  </div>
                  <div className="label text-muted">Win streak</div>
                </div>
              )}
              {clutch && clutch.gameWinners > 0 && (
                <Link
                  href="/records#clutch"
                  className="glass-1 rounded-2xl p-3 text-center active:scale-[0.98]"
                >
                  <div className="tabular text-2xl font-extrabold tracking-tight">
                    {clutch.gameWinners} 🎯
                  </div>
                  <div className="label text-muted">Game-winners</div>
                </Link>
              )}
              {clutch && clutch.clutchPts > 0 && (
                <Link
                  href="/records#clutch"
                  className="glass-1 rounded-2xl p-3 text-center active:scale-[0.98]"
                >
                  <div className="tabular text-2xl font-extrabold tracking-tight">
                    {clutch.clutchPts}
                  </div>
                  <div className="label text-muted">Clutch pts</div>
                </Link>
              )}
            </div>
          ) : null}
        </section>
      )}

      <ShotHeatmap
        profile={shotProfile}
        subtitle={`${player.name.split(" ")[0]} · every charted shot, by zone`}
      />

      <PlayerScoutingReport report={scoutingReport} />

      <ScoutingProfileCard profile={attributeProfile} />
              </>
            ),
          },
          {
            id: "games",
            label: "Games",
            content: (
              <>
      <PlayerGameHistory summary={historySummary} currentPlayerId={playerId} />
              </>
            ),
          },
          {
            id: "people",
            label: "With & against",
            content: (
              <>
      {(relations.teammates.length > 0 || relations.opponents.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          <MateList
            title="With (teammates)"
            empty="No games with teammates yet."
            rows={relations.teammates}
          />
          <MateList
            title="Against (opponents)"
            empty="No games against anyone yet."
            rows={relations.opponents}
            currentPlayerId={playerId}
          />
        </div>
      )}
              </>
            ),
          },
        ]}
      />
    </div>
  );
}

/** Record with or against each other player: games, W-L and win rate. Most games first. */
function MateList({
  title,
  rows,
  empty,
  currentPlayerId,
}: {
  title: string;
  rows: Mate[];
  empty: string;
  currentPlayerId?: number;
}) {
  return (
    <section className="space-y-2">
      <h2 className="label px-1">{title}</h2>
      {rows.length === 0 ? (
        <p className="glass-1 rounded-2xl p-4 text-sm text-muted">{empty}</p>
      ) : (
        <ul className="glass-1 divide-y divide-black/[0.06] rounded-2xl">
          {rows.slice(0, 8).map((m) => (
            <li key={m.playerId} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
              <Link
                href={`/players/${m.playerId}`}
                className="flex min-w-0 flex-1 items-center justify-between gap-3 text-sm hover:underline"
              >
                <span className="truncate font-semibold">{m.name}</span>
                <span className="tabular shrink-0 text-xs font-semibold text-muted">
                  <span className="font-extrabold text-ink">
                    {m.wins}-{m.losses}
                  </span>{" "}
                  · {Math.round((m.wins / m.gp) * 100)}% · {m.gp}{" "}
                  <span className="hidden sm:inline">{m.gp === 1 ? "game" : "games"}</span>
                  <span className="sm:hidden">G</span>
                </span>
              </Link>
              {currentPlayerId && (
                <Link
                  href={`/compare?p1=${currentPlayerId}&p2=${m.playerId}`}
                  className="rounded-full bg-court-ink/10 px-2.5 py-0.5 text-[10px] font-bold text-court-ink ring-1 ring-inset ring-court-ink/20 hover:bg-court-ink hover:text-white transition"
                  title="Compare head-to-head"
                >
                  VS
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
