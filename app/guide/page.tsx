import Link from "next/link";
import { getAccess } from "@/lib/access";
import { cardsHour } from "@/lib/cards";
import { SECTIONS } from "@/lib/nav";
import { MAX_QUALIFY_GAMES, MIN_QUALIFY_PCT } from "@/lib/rankings";
import { RATING } from "@/lib/rating";
import { PageHeader, SectionHeader } from "@/app/components/PageHeader";

export const dynamic = "force-dynamic";
export const metadata = { title: "How it works" };

const hour = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;

export default async function GuidePage() {
  const access = await getAccess();

  const week = [
    { title: "Game day", text: `${access.windowLabel}. Anyone can start and score games, no password needed.` },
    { title: "After the session", text: `That day's title cards are revealed at ${hour(cardsHour())}.` },
    { title: "Rest of the week", text: "Browse results, share the weekly recap and see who moved in the rankings." },
    { title: "End of the month and year", text: "Awards and the bigger title cards are handed out." },
    { title: "New season (Jan 1)", text: "Every new year opens a fresh season. PPG, stats, rankings and standings reset to zero, while past seasons and All-time stats, records and milestones are always kept." },
  ];

  const terms = [
    {
      term: "PER (Rating)",
      text: `A score out of 10 for each game (labeled PER in Team Builder — not NBA PER). Everyone starts at ${RATING.base}, then good plays push it up and misses, turnovers and fouls bring it down. Your overall rating is the average, with games you played more of counting more.`,
    },
    {
      term: "STR (Strength)",
      text: "The blended score Team Builder uses to balance squads today. Starts from PER, smooths small sample sizes toward league average, and mixes in win rate, scouting/physical attributes, and same-day fatigue.",
    },
    {
      term: "Roles (HDL, WNG, BIG, ANY)",
      text: "Each player's 3v3 fit: Ball Handler (HDL), Wing / 3&D (WNG), Big / Anchor (BIG), or Versatile (ANY). Balancing spreads roles, height, and weight across teams.",
    },
    {
      term: "Synergy (syn)",
      text: "Average win rate when each pair of teammates on a squad has played together (defaults to 50% when a pair has no history).",
    },
    {
      term: "Anchor",
      text: "The highest-STR player on a balanced squad, listed first.",
    },
    {
      term: "Ranked",
      text: `You need to play at least ${MIN_QUALIFY_PCT * 100}% of the games in a period (capped at ${MAX_QUALIFY_GAMES} games) to get a position in the rankings.`,
    },
    {
      term: "MVP",
      text: "Best average rating for the week or month. For a quarter or year, win rate also counts a little.",
    },
    { term: "Champion", text: "Best win rate over the quarter or year, among players with enough games." },
    { term: "SVP", text: "The best player on the losing team in a game." },
    {
      term: "Clutch",
      text: "Points scored near the end of a close game. A game-winner is the last basket of a game decided by 3 or fewer.",
    },
    { term: "Playstyle", text: "What kind of player your stats say you are, and what to work on to reach the next level." },
    { term: "+/-", text: "How many points your team won or lost by while you were on court." },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="How it works"
        description="Someone scores each game on their phone. The app turns those plays into stats, rankings and awards."
        action={
          <Link href="/me" className="rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-paper active:scale-95">
            Your page
          </Link>
        }
      />

      <section className="space-y-3">
        <SectionHeader title="A week in the league" />
        <ol className="glass-1 divide-y divide-black/[0.06] rounded-2xl px-4">
          {week.map((w) => (
            <li key={w.title} className="py-3.5">
              <div className="font-bold">{w.title}</div>
              <p className="text-sm text-muted">{w.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3">
        <SectionHeader title="Where to find things" />
        <div className="grid gap-3 sm:grid-cols-2">
          {SECTIONS.filter((s) => s.pages.length > 0).map((s) => (
            <div key={s.id} className="glass-1 rounded-2xl p-4">
              <h3 className="font-extrabold">{s.label}</h3>
              <ul className="mt-1">
                {s.pages.map((p) => (
                  <li key={p.href}>
                    <Link href={p.href} className="block py-1.5 text-sm hover:underline">
                      <span className="font-semibold text-court-ink">{p.label}</span>
                      <span className="block text-muted">{p.sub}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <SectionHeader title="What the words mean" />
        <dl className="glass-1 divide-y divide-black/[0.06] rounded-2xl px-4">
          {terms.map((t) => (
            <div key={t.term} className="py-3.5">
              <dt className="font-bold">{t.term}</dt>
              <dd className="text-sm text-muted">{t.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="px-1 text-sm text-muted">
        Run the league?{" "}
        <Link href="/admin" className="font-semibold text-court-ink hover:underline">
          {access.isAdmin ? "Open admin" : "Sign in as admin"}
        </Link>
      </p>
    </div>
  );
}
