import Link from "next/link";

// Breadcrumb + tabs shown at the top of every brand page.
export function BrandTabs({
  orgId,
  orgName,
  active,
}: {
  orgId: string;
  orgName: string;
  active: "today" | "products" | "brand" | "library" | "review" | "tests" | "creators" | "economics";
}) {
  const tab = (href: string, label: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`border-b-2 px-1 pb-2 text-sm font-medium ${on ? "border-current" : "border-transparent opacity-60 hover:opacity-100"}`}
    >
      {label}
    </Link>
  );
  return (
    <div>
      <p className="text-sm opacity-60">
        <Link href="/app" className="underline">Your brands</Link> / {orgName}
      </p>
      <nav className="mt-4 flex gap-6 overflow-x-auto whitespace-nowrap border-b border-current/10">
        {tab(`/app/${orgId}/today`, "Today", active === "today")}
        {tab(`/app/${orgId}/products`, "Products", active === "products")}
        {tab(`/app/${orgId}/brand`, "Brand memory", active === "brand")}
        {tab(`/app/${orgId}/library`, "Content library", active === "library")}
        {tab(`/app/${orgId}/review`, "Expert review", active === "review")}
        {tab(`/app/${orgId}/tests`, "Tests", active === "tests")}
        {tab(`/app/${orgId}/creators`, "Creators", active === "creators")}
        {tab(`/app/${orgId}/economics`, "Economics", active === "economics")}
      </nav>
    </div>
  );
}

export function ScoreBadge({ percent }: { percent: number }) {
  const tone = percent === 100 ? "text-emerald-600" : percent >= 50 ? "text-amber-600" : "text-red-600";
  return <span className={`text-sm font-medium ${tone}`}>{percent}% complete</span>;
}
