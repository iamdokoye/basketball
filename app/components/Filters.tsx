/** Less-used options, folded away under one line that says what is applied. Open when something is changed. */
export function Filters({
  summary,
  changed,
  children,
}: {
  summary: string;
  changed: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={changed} className="group px-1">
      <summary className="flex h-9 cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span className="text-court-ink">Filters</span>
        <span className="truncate text-muted">{summary}</span>
        <span aria-hidden className="ml-auto text-muted transition-transform group-open:rotate-180">
          ⌄
        </span>
      </summary>
      <div className="space-y-3 pb-1 pt-2">{children}</div>
    </details>
  );
}
