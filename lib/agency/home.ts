// The agency home: one row per client, most urgent first. Pure (unit-tested).
export type ClientFacts = {
  id: string; name: string; role: string; isDemo: boolean;
  onboardingDone: number; onboardingTotal: number;
  plan: { total: number; projected: number; pace: number | null; mtd: number } | null;
  toApprove: number; toApply: number; notMatching: number;
  alerts: number;                  // high-severity findings on the client's own data
  topAlert: string | null;
};
export type ClientRow = ClientFacts & { urgency: number; next: { text: string; href: string } };

export function clientRow(f: ClientFacts): ClientRow {
  const base = `/app/${f.id}`;
  const offPace = f.plan?.pace != null && (f.plan.pace > 1.05 || f.plan.pace < 0.9);
  const urgency = f.notMatching * 8 + f.toApprove * 5 + f.toApply * 4 + f.alerts * 3 + (offPace ? 2 : 0) + (f.onboardingDone < f.onboardingTotal ? 1 : 0);
  const next = f.notMatching ? { text: `${f.notMatching} applied change${f.notMatching === 1 ? " doesn't" : "s don't"} match the account`, href: `${base}/changes` }
    : f.toApprove ? { text: `${f.toApprove} change set${f.toApprove === 1 ? "" : "s"} to approve`, href: `${base}/changes` }
    : f.toApply ? { text: `${f.toApply} approved change set${f.toApply === 1 ? "" : "s"} to apply`, href: `${base}/changes` }
    : f.alerts && f.topAlert ? { text: f.topAlert, href: `${base}/today` }
    : offPace ? { text: `Heading for ${Math.round((f.plan!.pace ?? 0) * 100)}% of the month's plan`, href: `${base}/plan` }
    : f.onboardingDone < f.onboardingTotal ? { text: `Onboarding ${f.onboardingDone} of ${f.onboardingTotal}`, href: `${base}/onboarding` }
    : !f.plan ? { text: "No media plan this month", href: `${base}/plan` }
    : { text: "Nothing waiting", href: `${base}/today` };
  return { ...f, urgency, next };
}
/** Most urgent first; the demo brand always last. */
export const rankClients = (rows: ClientFacts[]) => rows.map(clientRow).sort((a, b) => Number(a.isDemo) - Number(b.isDemo) || b.urgency - a.urgency || a.name.localeCompare(b.name));
