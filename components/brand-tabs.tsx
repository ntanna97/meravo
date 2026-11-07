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

// The page's place is named once, in the workspace top bar (brand / page), so pages no longer repeat it.
export function BrandTabs(props: { orgId: string; orgName: string; active: keyof typeof labels }) {
  void props;
  void labels;
  return null;
}

export function ScoreBadge({ percent }: { percent: number }) {
  const tone = percent === 100 ? "score-complete" : "score-incomplete";
  return (
    <span className={`score-badge ${tone}`}>
      {percent}% complete
    </span>
  );
}
