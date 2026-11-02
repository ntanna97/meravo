import Link from "next/link";

const labels = {
  today: "Overview",
  connections: "Brand connections",
  products: "Product intelligence",
  brand: "Brand foundation",
  library: "Creative intelligence",
  review: "Quality & governance",
  tests: "Experiment engine",
  creators: "Creator partnerships",
  economics: "Business performance",
  launch: "Launch kit",
  briefs: "Weekly briefs",
  teardown: "Creative teardown",
  discover: "Top content",
  market: "Skincare sales",
  data: "Upload your data",
};

export function BrandTabs({
  orgId,
  orgName,
  active,
}: {
  orgId: string;
  orgName: string;
  active: keyof typeof labels;
}) {
  return (
    <div className="page-eyebrow">
      <Link href={`/app/${orgId}/today`}>{orgName}</Link>
      <span aria-hidden="true">/</span>
      <span>{labels[active]}</span>
    </div>
  );
}

export function ScoreBadge({ percent }: { percent: number }) {
  const tone = percent === 100 ? "score-complete" : "score-incomplete";
  return (
    <span className={`score-badge ${tone}`}>
      <span aria-hidden="true">{percent === 100 ? "✓" : "◐"}</span> {percent}%
      complete
    </span>
  );
}
