import Link from "next/link";
import { getAccess } from "@/lib/access";
import { listPlayers } from "@/lib/queries";
import { FORMATS, MAX_TEAMS, type TournamentFormat } from "@/lib/tournaments";
import { PageHeader } from "@/app/components/PageHeader";
import { SetupForm } from "./SetupForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "New tournament" };

/** Squads handed over by Team builder. Anything malformed is ignored. */
function readTeams(raw: string | undefined): { name: string; playerIds: number[] }[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_TEAMS).map((t: { name?: unknown; playerIds?: unknown }, i) => ({
      name: String(t?.name ?? `Squad ${i + 1}`),
      playerIds: Array.isArray(t?.playerIds) ? t.playerIds.map(Number).filter(Boolean) : [],
    }));
  } catch {
    return [];
  }
}

export default async function NewTournamentPage({
  searchParams,
}: {
  searchParams: Promise<{ format?: string; teams?: string }>;
}) {
  const params = await searchParams;
  const format: TournamentFormat =
    params.format && Object.hasOwn(FORMATS, params.format)
      ? (params.format as TournamentFormat)
      : "king_of_court";
  const [access, players] = await Promise.all([getAccess(), listPlayers()]);

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: "/tournaments", label: "Tournaments" }}
        title={`New ${FORMATS[format].label}`}
        description={FORMATS[format].summary}
      />
      {!access.canPlay && (
        <p className="rounded-2xl bg-amber-500/15 px-4 py-3 text-sm font-medium text-amber-950">
          Scoring opens {access.windowLabel}.{" "}
          <Link href="/admin" className="font-bold underline">
            Sign in as admin
          </Link>{" "}
          to start one now.
        </p>
      )}
      <SetupForm
        key={format}
        format={format}
        players={players.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name }))}
        initialTeams={readTeams(params.teams)}
        canStart={access.canPlay}
      />
    </div>
  );
}
