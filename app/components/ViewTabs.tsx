"use client";

import { useSearchParams } from "next/navigation";

/**
 * Splits a long page into parts. The open part is kept in the URL (?tab=), so Back returns to it and
 * a link can point at it. Every part is already on the page, so switching is instant.
 */
export function ViewTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: { id: string; label: string; content: React.ReactNode }[];
}) {
  const params = useSearchParams();
  const wanted = params.get("tab");
  const active = tabs.find((t) => t.id === wanted)?.id ?? tabs[0].id;

  function open(id: string) {
    const q = new URLSearchParams(params);
    if (id === tabs[0].id) q.delete("tab");
    else q.set("tab", id);
    const s = q.toString();
    window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.id === active);
    const next = tabs[(i + step + tabs.length) % tabs.length].id;
    open(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex gap-1 rounded-2xl bg-black/[0.06] p-1"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={t.id === active}
            aria-controls={`panel-${t.id}`}
            tabIndex={t.id === active ? 0 : -1}
            onClick={() => open(t.id)}
            className={`h-11 flex-1 whitespace-nowrap rounded-xl px-1 text-[13px] font-bold transition ${
              t.id === active ? "bg-white text-ink shadow-xs" : "text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          id={`panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`tab-${t.id}`}
          hidden={t.id !== active}
          className="space-y-5"
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
