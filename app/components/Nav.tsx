"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { SECTIONS, sectionFor, type SectionId } from "@/lib/nav";

const ICONS: Record<SectionId, React.ReactNode> = {
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5V21H3z" />
      <path d="M9.5 21v-6h5v6" />
    </>
  ),
  play: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8" />
    </>
  ),
  games: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 9h8M8 13h8M8 17h4" />
    </>
  ),
  league: (
    <>
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
    </>
  ),
  players: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M17 14c2.5 0 4 1.8 4 4" />
    </>
  ),
};

/** Section tabs in the header, from tablet width up. */
export function TopNav() {
  const current = sectionFor(usePathname())?.id;
  return (
    <nav
      className="hidden items-center gap-0.5 rounded-full bg-black/[0.05] p-1 text-[13px] font-semibold md:flex"
      aria-label="Main"
    >
      {SECTIONS.map((s) => (
        <Link
          key={s.id}
          href={s.href}
          aria-current={s.id === current ? "true" : undefined}
          className={`rounded-full px-3.5 py-1.5 transition-colors ${
            s.id === current ? "bg-ink text-paper shadow-xs" : "text-muted hover:bg-white/60 hover:text-ink"
          }`}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

/** The same sections as a thumb-reach bar on phones. */
export function BottomNav() {
  const current = sectionFor(usePathname())?.id;
  return (
    <nav
      aria-label="Main"
      className="glass-3 fixed inset-x-4 bottom-4 z-30 mx-auto max-w-sm rounded-full p-1.5 md:hidden"
      style={{ marginBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="grid grid-cols-5 gap-1">
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <Link
              href={s.href}
              aria-current={s.id === current ? "true" : undefined}
              className={`flex flex-col items-center gap-0.5 rounded-full py-1.5 text-[11px] font-semibold transition-colors ${
                s.id === current ? "bg-ink text-paper" : "text-muted"
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                {ICONS[s.id]}
              </svg>
              {s.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Rankings and Standings show the same period and format, so switching between them keeps both. */
const SHARED_FILTERS = ["/rankings", "/standings"];

/**
 * The screens inside the current section, at the top of each of them. Detail pages (a game, a
 * player) have a back link instead, so nothing shows there.
 */
export function SectionTabs() {
  const path = usePathname();
  const params = useSearchParams();
  const section = sectionFor(path);
  if (!section?.pages.some((p) => p.href === path)) return null;

  const shared = new URLSearchParams();
  if (SHARED_FILTERS.includes(path)) {
    for (const k of ["view", "p", "format", "season"]) {
      const v = params.get(k);
      if (v) shared.set(k, v);
    }
  }
  const suffix = shared.size > 0 ? `?${shared}` : "";

  return (
    <nav aria-label={section.label} className="mb-5 border-b border-black/10">
      <ul className="flex justify-between gap-1 sm:justify-start sm:gap-6">
        {section.pages.map((p) => {
          const on = p.href === path;
          return (
            <li key={p.href}>
              <Link
                href={`${p.href}${SHARED_FILTERS.includes(p.href) ? suffix : ""}`}
                aria-current={on ? "page" : undefined}
                className={`-mb-px grid h-11 place-items-center whitespace-nowrap border-b-2 px-1 text-[13px] font-bold transition-colors sm:text-sm ${
                  on ? "border-court text-ink" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {p.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
