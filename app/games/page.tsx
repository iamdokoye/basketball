import Link from "next/link";
import { getAccess } from "@/lib/access";
import { listGames } from "@/lib/queries";
import { MatchHistoryList } from "@/app/components/MatchHistoryList";
import { PageHeader } from "@/app/components/PageHeader";

export const dynamic = "force-dynamic";
export const metadata = { title: "Results" };

export default async function GamesPage() {
  const [games, access] = await Promise.all([listGames(), getAccess()]);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Results"
        description="Every game, newest first. Tap one for its box score."
        action={
          access.canPlay ? (
            <Link
              href="/games/new"
              className="grid h-11 place-items-center rounded-full bg-ink px-5 text-sm font-semibold text-paper active:scale-95"
            >
              New game
            </Link>
          ) : undefined
        }
      />
      <MatchHistoryList games={games} canPlay={access.canPlay} />

      {access.isAdmin && (
        <p className="px-1 text-sm text-muted">
          Played a game without the app?{" "}
          <Link href="/games/import" className="font-semibold text-court-ink hover:underline">
            Import it
          </Link>
        </p>
      )}
    </div>
  );
}
