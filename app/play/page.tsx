import Link from "next/link";
import { getAccess } from "@/lib/access";
import { SECTIONS } from "@/lib/nav";
import { listGames } from "@/lib/queries";
import { LiveGames } from "@/app/components/LiveGames";
import { PageHeader, SectionHeader } from "@/app/components/PageHeader";
import { SessionStatus } from "@/app/components/SessionStatus";

export const dynamic = "force-dynamic";
export const metadata = { title: "Play" };

const STEPS = [
  { title: "Pick the teams", text: "Choose who's on each side, or let Team builder make it fair." },
  { title: "Score as you play", text: "One person taps each play. Everyone else can watch live." },
  { title: "Finish the game", text: "The box score, ratings and rankings update by themselves." },
];

export default async function PlayPage() {
  const [access, games] = await Promise.all([getAccess(), listGames()]);
  const others = SECTIONS.find((s) => s.id === "play")!.pages.filter((p) => p.href !== "/play");

  return (
    <div className="space-y-7">
      <PageHeader title="Play" description="Start a game, or set up something different." />

      <LiveGames games={games} canScore={access.canPlay} />
      <SessionStatus access={access} />

      <section className="space-y-3">
        <SectionHeader title="How a game works" />
        <ol className="glass-1 divide-y divide-black/[0.06] rounded-2xl px-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3.5 py-3.5">
              <span className="tabular grid h-7 w-7 shrink-0 place-items-center rounded-full bg-court-soft/15 text-sm font-extrabold text-court-ink">
                {i + 1}
              </span>
              <div>
                <div className="font-bold leading-7">{s.title}</div>
                <p className="text-sm text-muted">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3">
        <SectionHeader title="More ways to play" />
        <ul className="glass-1 divide-y divide-black/[0.06] overflow-hidden rounded-2xl">
          {others.map((p) => (
            <li key={p.href}>
              <Link href={p.href} className="flex items-center gap-3.5 p-4 hover:bg-white/60 active:bg-black/[0.03]">
                <span aria-hidden className="text-2xl">
                  {p.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{p.label}</span>
                  <span className="block text-sm text-muted">{p.sub}</span>
                </span>
                <span aria-hidden className="text-muted">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {!access.canPlay && access.adminConfigured && (
        <p className="px-1 text-sm text-muted">
          Need a game outside league hours?{" "}
          <Link href="/games/new" className="font-semibold text-court-ink hover:underline">
            Start one as admin
          </Link>
        </p>
      )}
    </div>
  );
}
