import type { Game } from "@/lib/queries";
import { LiveGameCard } from "./GameRow";

/** Games being played right now. Renders nothing when there are none. */
export function LiveGames({ games, canScore }: { games: Game[]; canScore: boolean }) {
  const live = games.filter((g) => g.status === "live");
  if (live.length === 0) return null;
  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-2 px-1">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-court-soft" aria-hidden />
        <h2 className="text-lg font-extrabold tracking-tight">Live now</h2>
      </div>
      {live.map((g) => (
        <LiveGameCard key={g.id} game={g} canScore={canScore} />
      ))}
    </section>
  );
}
