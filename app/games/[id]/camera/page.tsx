import Link from "next/link";
import { notFound } from "next/navigation";
import { getGame } from "@/lib/queries";
import CameraSender from "./CameraSender";

export const dynamic = "force-dynamic";

export default async function GameCameraPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const game = await getGame(Number(id));
  if (!game) notFound();

  if (game.status !== "live") {
    return (
      <div className="glass-2 mx-auto max-w-md space-y-3 rounded-3xl p-6 text-center">
        <div className="text-3xl">🏁</div>
        <h1 className="text-lg font-extrabold">Game #{game.id} has ended</h1>
        <p className="text-sm text-muted">
          Camera streaming is only available while a game is live.
        </p>
        <Link
          href={`/games/${game.id}`}
          className="inline-flex h-10 items-center rounded-full bg-court-ink px-5 text-sm font-bold text-white"
        >
          View Final Box Score
        </Link>
      </div>
    );
  }

  return <CameraSender gameId={game.id} initialScore={game.score} />;
}
