// Client onboarding: what a new client still needs before the account can be run. Pure (unit-tested).
export type OnboardingFacts = {
  orgId: string;
  connected: number;               // ad platforms or Shopify connected
  realAdFeeds: number;             // ad reports that are the client's own (upload or sync)
  spendReal: boolean;              // spend by channel is the client's own
  salesReal: boolean;              // store sales are the client's own
  products: number;
  productsMissingCost: number;
  settingsSaved: boolean;
  planApproved: boolean;           // this month's media plan
  auditChecks: number;             // headline checks running on the client's own data
};
export type Step = { key: string; label: string; done: boolean; why: string; href: string; cta: string };

export function onboardingSteps(f: OnboardingFacts): Step[] {
  const base = `/app/${f.orgId}`;
  return [
    { key: "access", label: "Get into the ad accounts", done: f.connected > 0 || f.realAdFeeds > 0, why: "Connect each platform, or upload its reports until the connection is approved.", href: `${base}/connections`, cta: "Open Connections" },
    { key: "spend", label: "Spend by channel, by day", done: f.spendReal, why: "The media plan, pacing and the budget checks all read this.", href: `${base}/data#ad-reports`, cta: "Add the report" },
    { key: "sales", label: "Store sales by day", done: f.salesReal, why: "Without total sales, results can only be judged by what each ad platform claims for itself.", href: `${base}/data#ad-reports`, cta: "Add sales" },
    { key: "costs", label: "Products and what they cost", done: f.products > 0 && f.productsMissingCost === 0, why: f.products === 0 ? "Profit targets need the products and their unit costs." : `${f.productsMissingCost} product${f.productsMissingCost === 1 ? " has" : "s have"} no unit cost yet.`, href: `${base}/products`, cta: "Open Products" },
    { key: "guardrails", label: "Agree the guardrails", done: f.settingsSaved, why: "How far a budget may move in one day, and whether the client signs off each change.", href: `${base}/changes#guardrails`, cta: "Set guardrails" },
    { key: "plan", label: "This month's media plan", done: f.planApproved, why: "Budget by channel and the targets every change is judged against.", href: `${base}/plan`, cta: "Open the plan" },
    { key: "audit", label: "First audit on their own numbers", done: f.auditChecks >= 3, why: `${f.auditChecks} of 6 headline checks are running on this client's data.`, href: `${base}/skills`, cta: "Open the checks" },
  ];
}
export const progress = (steps: Step[]) => ({ done: steps.filter((s) => s.done).length, total: steps.length, next: steps.find((s) => !s.done) ?? null });
