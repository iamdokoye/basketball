import Link from "next/link";
import type { Access } from "@/lib/access";
import { Countdown } from "./Countdown";

/**
 * The one thing you can do right now: start a game when scoring is open, or see when it opens.
 * Shown at the top of Home and Play.
 */
export function SessionStatus({ access }: { access: Access }) {
  if (access.canPlay) {
    return (
      <Link
        href="/games/new"
        className="group flex items-center justify-between gap-4 rounded-3xl bg-ink p-5 text-paper shadow-md transition-transform active:scale-[0.99]"
      >
        <div className="space-y-1">
          <div className="text-[26px] font-extrabold leading-8 tracking-tight">Start a game</div>
          <p className="text-sm text-paper/75">
            {access.windowOpen && access.closesAt ? (
              <>
                Scoring is open for{" "}
                <Countdown target={access.closesAt} serverNow={access.now} compact />
              </>
            ) : (
              "Outside league hours. You can start one because you're the admin."
            )}
          </p>
        </div>
        <span
          aria-hidden
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-court-soft text-xl font-bold text-white transition-transform group-hover:translate-x-0.5"
        >
          →
        </span>
      </Link>
    );
  }
  return (
    <div className="glass-2 rounded-3xl p-5">
      <p className="text-sm font-semibold text-muted">Next session starts in</p>
      <div className="text-[30px] font-extrabold leading-10 tracking-tight">
        {access.opensAt ? (
          <Countdown target={access.opensAt} serverNow={access.now} />
        ) : (
          "Not scheduled"
        )}
      </div>
      <p className="text-sm text-muted">
        {access.windowLabel}. Anyone can score games then. Stats are open all week.
      </p>
    </div>
  );
}
