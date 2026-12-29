import Link from "next/link";

/** The top of every page: where you are, what it is for, and at most one main action. */
export function PageHeader({
  title,
  description,
  back,
  action,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** For pages one level down, e.g. a game: the list they came from. */
  back?: { href: string; label: string };
  action?: React.ReactNode;
}) {
  return (
    <div className="space-y-1 px-1">
      {back && <BackLink {...back} />}
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 text-[28px] font-extrabold leading-9 tracking-tight">{title}</h1>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {description && <p className="max-w-prose text-sm text-muted">{description}</p>}
    </div>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="-ml-1 inline-flex h-9 items-center gap-1 rounded-full px-1 text-sm font-semibold text-muted hover:text-ink"
    >
      <span aria-hidden>←</span> {label}
    </Link>
  );
}

/** Heading for a block inside a page, with an optional link to the full version. */
export function SectionHeader({ title, href, link }: { title: string; href?: string; link?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
      {href && (
        <Link href={href} className="py-1 text-sm font-semibold text-court-ink hover:underline">
          {link ?? "See all"}
        </Link>
      )}
    </div>
  );
}
