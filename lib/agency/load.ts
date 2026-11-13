// Everything the agency pages need about one client, read through that client's own locks (RLS).
import type { SupabaseClient } from "@supabase/supabase-js";
import { SKILLS, type Data } from "../skills/registry";
import { loadSkillData } from "../skills/load";
import { HEADLINE_SKILLS, pickHeadlines } from "../skills/headline-pick";
import { todayNY } from "../market/sales";
import { planPacing, type MediaPlan } from "./plan";
import { DEFAULT_MAX_DAILY_PCT, setState, verifyItems, type ChangeItem, type Check, type Platform, type SetState } from "./changes";
import { onboardingSteps, progress } from "./onboarding";
import type { ClientFacts } from "./home";

export type Org = { id: string; name: string; is_demo?: boolean | null };
export type PlanRow = MediaPlan & { id: string; version: number; note: string | null; createdAt: string; approved: boolean };
export type SetRow = {
  id: string; platform: Platform; title: string; note: string | null; source: string; items: ChangeItem[]; createdAt: string;
  decision: { decision: "approve" | "reject"; note: string | null; clientOkBy: string | null; fingerprint: string | null; maxPct: number | null; at: string } | null;
  exported: number; appliedOn: string | null; state: SetState; checks: Check[] | null;
};

const BASE_FEEDS = ["channel_daily", "store_daily", "google_campaigns", "meta_ads", "budgets", "google_search_terms"];
/** The table isn't there yet (the migration hasn't been pasted). */
const missing = (e: { code?: string } | null) => Boolean(e && /PGRST205|42P01/.test(e.code ?? ""));

export async function loadAccount(supabase: SupabaseClient, org: Org, opts: { headlines?: boolean } = {}) {
  const headlineSkills = opts.headlines ? SKILLS.filter((s) => s.run && HEADLINE_SKILLS.includes(s.slug)) : [];
  const feeds = [...new Set([...BASE_FEEDS, ...headlineSkills.flatMap((s) => s.feeds)])];
  const month = todayNY().slice(0, 7);
  const [{ data: all, used }, plans, approvals, settings, sets, decisions, events] = await Promise.all([
    loadSkillData(supabase, org, feeds),
    supabase.from("media_plans").select("id, month, version, total_usd, channels, target_roas, target_cpa, target_mer, note, created_at").eq("org_id", org.id).eq("month", `${month}-01`).order("version", { ascending: false }).limit(20),
    supabase.from("media_plan_approvals").select("plan_id").eq("org_id", org.id).limit(500),
    supabase.from("client_settings").select("max_daily_change_pct, client_signoff, created_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(1),
    supabase.from("change_sets").select("id, platform, title, note, source, items, created_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(60),
    supabase.from("change_set_decisions").select("set_id, decision, note, client_ok_by, fingerprint, max_daily_change_pct, created_at").eq("org_id", org.id).limit(500),
    supabase.from("change_set_events").select("set_id, kind, applied_on").eq("org_id", org.id).limit(2000),
  ]);
  const ready = ![plans, approvals, settings, sets, decisions, events].some((r) => missing(r.error));
  const real = new Set(used.filter((u) => u.source !== "sample").map((u) => u.feed));
  // Decisions are only ever made on the client's own numbers. The demo brand shows the sample so there's something to look at.
  const data: Data = Object.fromEntries(feeds.map((f) => [f, real.has(f) || org.is_demo ? all[f] ?? [] : []]));

  const approved = new Set((approvals.data ?? []).map((a) => a.plan_id as string));
  const planRows: PlanRow[] = (plans.data ?? []).map((p) => ({
    id: p.id, version: p.version, month, total: Number(p.total_usd), channels: (p.channels as { channel: string; budget: number }[]).map((c) => ({ channel: String(c.channel), budget: Number(c.budget) })),
    targetRoas: p.target_roas === null ? null : Number(p.target_roas), targetCpa: p.target_cpa === null ? null : Number(p.target_cpa), targetMer: p.target_mer === null ? null : Number(p.target_mer),
    note: p.note, createdAt: p.created_at, approved: approved.has(p.id),
  }));
  const plan = planRows.find((p) => p.approved) ?? null;
  const draft = planRows[0] && !planRows[0].approved ? planRows[0] : null;
  const pace = plan ? planPacing(plan, data.channel_daily ?? []) : null;

  const s = settings.data?.[0];
  const guard = { maxDailyPct: s?.max_daily_change_pct ?? DEFAULT_MAX_DAILY_PCT, clientSignoff: s?.client_signoff ?? false, saved: Boolean(s) };

  const decided = new Map((decisions.data ?? []).map((d) => [d.set_id as string, d]));
  const setRows: SetRow[] = (sets.data ?? []).map((c) => {
    const d = decided.get(c.id), ev = (events.data ?? []).filter((e) => e.set_id === c.id);
    const appliedOn = (ev.find((e) => e.kind === "applied")?.applied_on as string | undefined) ?? null;
    const state = setState(d?.decision, Boolean(appliedOn));
    const items = c.items as ChangeItem[];
    return {
      id: c.id, platform: c.platform as Platform, title: c.title, note: c.note, source: c.source, items, createdAt: c.created_at,
      decision: d ? { decision: d.decision, note: d.note, clientOkBy: d.client_ok_by, fingerprint: d.fingerprint, maxPct: d.max_daily_change_pct, at: d.created_at } : null,
      exported: ev.filter((e) => e.kind === "exported").length, appliedOn, state,
      checks: appliedOn ? verifyItems(c.platform as Platform, items, data, appliedOn) : null,
    };
  });

  const headlines = headlineSkills.length && !org.is_demo
    ? pickHeadlines(headlineSkills.filter((k) => k.feeds.every((f) => real.has(f))).flatMap((k) => { try { return [{ slug: k.slug, skill: k.name, result: k.run!(all) }]; } catch { return []; } }))
    : [];
  const auditChecks = headlineSkills.filter((k) => k.feeds.every((f) => real.has(f))).length;
  return { ready, month, data, real, plan, draft, planRows, pace, guard, sets: setRows, headlines, auditChecks, today: todayNY() };
}
export type Account = Awaited<ReturnType<typeof loadAccount>>;

/** Onboarding checklist for one client (a few small extra reads). */
export async function loadOnboarding(supabase: SupabaseClient, org: Org, acct: Account) {
  const [{ data: products }, { data: ads }, { data: shop }, { data: tiktok }] = await Promise.all([
    supabase.from("products").select("id, unit_cost_cents").eq("org_id", org.id).limit(500),
    supabase.from("ad_connections").select("status").eq("org_id", org.id).limit(10),
    supabase.from("shopify_connections").select("status").eq("org_id", org.id).limit(1),
    supabase.from("tiktok_grants").select("status").eq("org_id", org.id).limit(10),
  ]);
  const connected = [...(ads ?? []), ...(shop ?? []), ...(tiktok ?? [])].filter((c) => c.status === "connected").length;
  const steps = onboardingSteps({
    orgId: org.id, connected, realAdFeeds: ["google_campaigns", "meta_ads", "google_search_terms"].filter((f) => acct.real.has(f)).length,
    spendReal: acct.real.has("channel_daily"), salesReal: acct.real.has("store_daily"),
    products: (products ?? []).length, productsMissingCost: (products ?? []).filter((p) => p.unit_cost_cents === null).length,
    settingsSaved: acct.guard.saved, planApproved: Boolean(acct.plan), auditChecks: acct.auditChecks,
  });
  return { steps, ...progress(steps) };
}

/** One client's row on the agency home. Never throws: a client that can't be read shows as "couldn't load". */
export async function loadClientFacts(supabase: SupabaseClient, org: Org, role: string): Promise<ClientFacts & { failed?: boolean }> {
  const blank: ClientFacts = { id: org.id, name: org.name, role, isDemo: Boolean(org.is_demo), onboardingDone: 0, onboardingTotal: 7, plan: null, toApprove: 0, toApply: 0, notMatching: 0, alerts: 0, topAlert: null };
  if (org.is_demo) return { ...blank, onboardingDone: 7 };
  try {
    const acct = await loadAccount(supabase, org, { headlines: true });
    const ob = await loadOnboarding(supabase, org, acct);
    const high = acct.headlines.filter((h) => h.severity === "high");
    return {
      ...blank, onboardingDone: ob.done, onboardingTotal: ob.total,
      plan: acct.plan && acct.pace ? { total: acct.plan.total, projected: acct.pace.projected, pace: acct.pace.pace, mtd: acct.pace.mtd } : null,
      toApprove: acct.sets.filter((x) => x.state === "to_approve").length, toApply: acct.sets.filter((x) => x.state === "to_apply").length,
      notMatching: acct.sets.filter((x) => x.checks?.some((c) => c.state === "not_matching")).length,
      alerts: high.length, topAlert: high[0]?.title ?? null,
    };
  } catch {
    return { ...blank, failed: true };
  }
}
