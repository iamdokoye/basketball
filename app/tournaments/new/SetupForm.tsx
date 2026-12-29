"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { shortName } from "@/app/components/Avatar";
import { PlayerPicker } from "@/app/components/PlayerPicker";
import { startTournament } from "@/lib/tournamentActions";
import { CROWN_AT, FORMATS, MAX_TEAMS, type TournamentFormat } from "@/lib/tournaments";

type Squad = { key: number; name: string; playerIds: number[] };

const NAMES = ["Team Gold", "Team Black", "Team Blue", "Team Red", "Team Green", "Team White"];
const TARGETS = [11, 15, 20, 21];
const MAX_SQUAD = 6;

/** What this many squads adds up to, so nobody starts something they can't finish. */
function plan(format: TournamentFormat, n: number): string {
  if (format === "king_of_court")
    return `At least ${CROWN_AT} games. It ends when a squad wins ${CROWN_AT} in a row.`;
  if (format === "single_elimination") return `${n - 1} ${n === 2 ? "game" : "games"} in all.`;
  const league = (n * (n - 1)) / 2;
  return `${league} league games, then the final. Each squad plays ${n - 1} before the final.`;
}

export function SetupForm({
  format,
  players,
  initialTeams,
  canStart,
}: {
  format: TournamentFormat;
  players: { id: number; name: string }[];
  initialTeams: { name: string; playerIds: number[] }[];
  canStart: boolean;
}) {
  const min = FORMATS[format].minTeams;
  const [name, setName] = useState(FORMATS[format].defaultName);
  const [target, setTarget] = useState(15);
  const [squads, setSquads] = useState<Squad[]>(() =>
    initialTeams.length >= min
      ? initialTeams.map((t, key) => ({ key, ...t }))
      : [0, 1, 2].map((key) => ({ key, name: NAMES[key], playerIds: [] })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const used = new Set(squads.flatMap((s) => s.playerIds));
  const free = players.filter((p) => !used.has(p.id));
  const empty = squads.filter((s) => s.playerIds.length === 0).length;
  const edit = (key: number, patch: Partial<Squad>) =>
    setSquads((all) => all.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  function start() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await startTournament({
          name,
          format,
          target,
          teams: squads.map((s) => ({ name: s.name, playerIds: s.playerIds })),
        });
        if (res && !res.ok) setError(res.error);
      } catch (e) {
        unstable_rethrow(e);
        setError("Couldn't start the tournament. Check the connection and try again.");
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="glass-1 space-y-4 rounded-2xl p-4">
        <label className="label block text-muted">
          Name
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 block h-12 w-full rounded-xl border border-white/80 bg-white/60 px-3 text-base font-semibold normal-case tracking-normal text-ink shadow-inner outline-none focus:ring-2 focus:ring-court"
          />
        </label>
        <fieldset>
          <legend className="label text-muted">Each game is first to</legend>
          <div className="mt-1 flex gap-2">
            {TARGETS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={target === n}
                onClick={() => setTarget(n)}
                className={`h-11 flex-1 rounded-full text-sm font-bold ${
                  target === n ? "bg-ink text-paper" : "bg-black/[0.05] text-ink"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3 px-1">
          <h2 className="text-lg font-extrabold tracking-tight">Squads</h2>
          <Link href="/builder" className="py-1 text-sm font-semibold text-court-ink hover:underline">
            Make fair ones
          </Link>
        </div>
        {format === "king_of_court" && (
          <p className="px-1 text-sm text-muted">
            The first two play first. The rest come on in this order.
          </p>
        )}
        <ul className="grid gap-3 sm:grid-cols-2">
          {squads.map((s, i) => (
            <li key={s.key} className="glass-1 space-y-3 rounded-2xl p-3.5">
              <div className="flex items-center gap-2">
                <span className="tabular w-5 text-sm font-extrabold text-muted">{i + 1}</span>
                <input
                  value={s.name}
                  maxLength={40}
                  aria-label={`Name of squad ${i + 1}`}
                  onChange={(e) => edit(s.key, { name: e.target.value })}
                  className="h-11 min-w-0 flex-1 rounded-xl bg-white/60 px-3 font-bold outline-none focus:ring-2 focus:ring-court"
                />
                {squads.length > min && (
                  <button
                    type="button"
                    onClick={() => setSquads((all) => all.filter((x) => x.key !== s.key))}
                    aria-label={`Remove ${s.name}`}
                    className="grid h-11 w-11 place-items-center rounded-full text-muted active:bg-black/5"
                  >
                    ✕
                  </button>
                )}
              </div>
              {s.playerIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {s.playerIds.map((id) => (
                    <button
                      key={id}
                      type="button"
                      aria-label={`Take ${nameOf.get(id)} out of ${s.name}`}
                      onClick={() => edit(s.key, { playerIds: s.playerIds.filter((x) => x !== id) })}
                      className="flex h-10 items-center gap-1.5 rounded-full bg-black/[0.05] px-3 text-sm font-semibold active:bg-black/10"
                    >
                      {shortName(nameOf.get(id) ?? `#${id}`)}
                      <span aria-hidden className="text-muted">
                        ✕
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <PlayerPicker
                label={s.name || `squad ${i + 1}`}
                accent={i % 2 ? "away" : "court"}
                options={free}
                disabledReason={s.playerIds.length >= MAX_SQUAD ? "Squad is full" : undefined}
                onPick={(id) => edit(s.key, { playerIds: [...s.playerIds, id] })}
              />
            </li>
          ))}
        </ul>
        {squads.length < MAX_TEAMS && (
          <button
            type="button"
            onClick={() =>
              setSquads((all) => [
                ...all,
                {
                  key: Math.max(...all.map((x) => x.key)) + 1,
                  name: NAMES.find((n) => !all.some((x) => x.name === n)) ?? `Squad ${all.length + 1}`,
                  playerIds: [],
                },
              ])
            }
            className="h-11 rounded-full bg-black/[0.05] px-5 text-sm font-bold active:scale-95"
          >
            Add a squad
          </button>
        )}
      </section>

      {error && (
        <p role="alert" className="rounded-xl bg-loss/10 p-3 text-sm font-semibold text-loss">
          {error}
        </p>
      )}

      <div className="space-y-2">
        <p className="px-1 text-sm text-muted">{plan(format, squads.length)}</p>
        <button
          type="button"
          onClick={start}
          disabled={!canStart || pending || empty > 0}
          className="h-14 w-full rounded-full bg-ink text-base font-semibold text-paper shadow-md transition active:scale-[0.99] disabled:opacity-40"
        >
          {pending
            ? "Starting…"
            : empty > 0
              ? "Add players to every squad"
              : `Start with ${squads.length} squads`}
        </button>
      </div>
    </div>
  );
}
