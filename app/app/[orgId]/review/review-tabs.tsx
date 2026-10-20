import Link from "next/link";

const TABS = [
  ["feed", "Rating feed", "/review/feed"],
  ["scores", "Expert scores", "/review/scores"],
  ["labels", "Label check", "/review"],
] as const;

/** The three expert-review views. */
export function ReviewTabs({ orgId, active }: { orgId: string; active: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label="Expert review" className="mt-5 flex flex-wrap gap-2 text-sm">
      {TABS.map(([key, name, path]) => (
        <Link
          key={key}
          href={`/app/${orgId}${path}`}
          aria-current={key === active ? "page" : undefined}
          className={`rounded-full border px-4 py-1.5 ${key === active ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-current/20 hover:bg-current/5"}`}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
