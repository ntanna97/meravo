"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { label } from "@/lib/content/tags";
import {
  buildVariants,
  decisionRule,
  DEFAULTS,
  planFeasibility,
  setupSteps,
  type IdeaForPlan,
  type MetricKey,
} from "@/lib/experiments/plan";
import type { importTestResults } from "@/src/trigger/import-test-results";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Supa = Awaited<ReturnType<typeof createClient>>;

type PlanFields = {
  baseline_rate: number | null; cpm_usd: number; daily_budget_per_variant_usd: number; days: number;
  start_date: string | null; target_lift: number;
};

async function computePlan(supabase: Supa, hypothesisId: string, productId: string, code: string, f: PlanFields) {
  const [{ data: idea }, { data: product }] = await Promise.all([
    supabase
      .from("creative_hypotheses")
      .select("id, title, hypothesis, control, hook_type, format, demo_style, cta, example_hook_line, creative_outline, primary_metric")
      .eq("id", hypothesisId)
      .maybeSingle(),
    supabase.from("products").select("name").eq("id", productId).maybeSingle(),
  ]);
  if (!idea || !product) return null;
  const { data: decision } = await supabase
    .from("hypothesis_decisions")
    .select("edited_title, edited_hypothesis")
    .eq("hypothesis_id", hypothesisId)
    .order("seq", { ascending: false })
    .limit(1)
    .maybeSingle();
  const i = { ...idea, title: decision?.edited_title ?? idea.title, hypothesis: decision?.edited_hypothesis ?? idea.hypothesis } as IdeaForPlan;
  const metric = i.primary_metric as MetricKey;
  const feasibility = planFeasibility({
    metric, baselineRate: f.baseline_rate, dailyBudgetPerVariantUsd: f.daily_budget_per_variant_usd, days: f.days,
    cpmUsd: f.cpm_usd, targetLift: f.target_lift,
  });
  return {
    ...f,
    feasibility,
    variants: buildVariants(i, product.name, label),
    decision_rule: decisionRule(metric, f.days),
    setup_steps: setupSteps({ code, metric, dailyUsd: f.daily_budget_per_variant_usd, days: f.days, startDate: f.start_date, productName: product.name }),
  };
}

// Start a draft test plan from an approved idea.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function createTestPlan(orgId: string, productId: string, hypothesisId: string, _p: ActionResult): Promise<ActionResult> {
  if (![orgId, productId, hypothesisId].every((x) => UUID.test(x))) return { error: "Unknown idea." };
  const supabase = await createClient();
  const defaults: PlanFields = { baseline_rate: null, cpm_usd: DEFAULTS.cpm_usd, daily_budget_per_variant_usd: 50, days: 10, start_date: null, target_lift: DEFAULTS.target_lift };

  const { data, error } = await supabase
    .from("experiments")
    .insert({ org_id: orgId, product_id: productId, hypothesis_id: hypothesisId, ...defaults })
    .select("id, code")
    .single();
  if (error || !data) {
    if (error?.code === "23514") return { error: "Only approved ideas can become tests. Approve the idea first." };
    return { error: "Couldn't start a test plan. Please try again." };
  }
  const plan = await computePlan(supabase, hypothesisId, productId, data.code, defaults);
  if (plan) await supabase.from("experiments").update(plan).eq("id", data.id);
  redirect(`/app/${orgId}/tests/${data.id}`);
}

const num = (f: FormData, k: string) => {
  const raw = String(f.get(k) ?? "").replace(/[$,%\s]/g, "");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
};

// Recalculate a draft from the form. Locked (approved) plans can't be changed: the database refuses.
export async function updateTestPlan(orgId: string, testId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(testId)) return { error: "Unknown test." };
  const daily = num(f, "daily_budget_per_variant_usd");
  const days = num(f, "days");
  const cpm = num(f, "cpm_usd");
  const baselinePct = num(f, "baseline_pct");
  const targetPct = num(f, "target_lift_pct");
  const start = String(f.get("start_date") ?? "").trim();
  if (daily === null || Number.isNaN(daily) || daily <= 0 || daily > 100000) return { error: "Enter a daily budget per version, in dollars." };
  if (days === null || Number.isNaN(days) || days < 1 || days > 90 || !Number.isInteger(days)) return { error: "Days must be a whole number from 1 to 90." };
  if (cpm !== null && (Number.isNaN(cpm) || cpm <= 0 || cpm > 500)) return { error: "Cost per 1,000 impressions must be between $0 and $500." };
  if (baselinePct !== null && (Number.isNaN(baselinePct) || baselinePct <= 0 || baselinePct >= 100)) return { error: "Your current rate must be a percentage between 0 and 100, or blank." };
  if (targetPct !== null && (Number.isNaN(targetPct) || targetPct <= 0 || targetPct > 500)) return { error: "The improvement to detect must be a percentage above 0." };
  if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) return { error: "Pick a start date." };

  const supabase = await createClient();
  const { data: e } = await supabase.from("experiments").select("id, code, status, product_id, hypothesis_id").eq("id", testId).maybeSingle();
  if (!e) return { error: "Unknown test." };
  if (e.status !== "draft") return { error: "This plan was approved and is locked. Start a new plan to change it." };

  const fields: PlanFields = {
    baseline_rate: baselinePct === null ? null : Math.round(baselinePct * 10000) / 1000000,
    cpm_usd: cpm ?? DEFAULTS.cpm_usd,
    daily_budget_per_variant_usd: Math.round(daily * 100) / 100,
    days,
    start_date: start || null,
    target_lift: targetPct === null ? DEFAULTS.target_lift : Math.round(targetPct * 100) / 10000,
  };
  const plan = await computePlan(supabase, e.hypothesis_id, e.product_id, e.code, fields);
  if (!plan) return { error: "Couldn't find the idea for this test." };
  const { error } = await supabase.from("experiments").update(plan).eq("id", testId);
  if (error) return { error: error.code === "23514" ? "This plan is locked." : "Couldn't save the plan. Please try again." };
  redirect(`/app/${orgId}/tests/${testId}?saved=1`);
}

// Record the human approval. The database freezes the plan and fingerprints it.
export async function approveTestPlan(orgId: string, testId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(testId)) return { error: "Unknown test." };
  if (f.get("confirm") !== "on") return { error: "Tick the box to confirm the budget before approving." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("experiment_approvals")
    .insert({ org_id: orgId, experiment_id: testId, accepted_risks: f.get("accept_risks") === "on" });
  if (error) {
    if (error.code === "23514") return { error: error.message };
    if (error.code === "23505") return { error: "This plan was already approved." };
    return { error: "Couldn't record the approval. Please try again." };
  }
  redirect(`/app/${orgId}/tests/${testId}?approved=1`);
}

// The website only records-and-enqueues; the kitchen saves the rows and works out the result.
export async function startResultsImport(orgId: string, uploadId: string): Promise<{ error?: string }> {
  if (!UUID.test(orgId) || !UUID.test(uploadId)) return { error: "Unknown upload." };
  const supabase = await createClient();
  const { data: up } = await supabase.from("experiment_uploads").select("id, status").eq("id", uploadId).eq("org_id", orgId).maybeSingle();
  if (!up) return { error: "Upload not found." };
  if (up.status !== "pending") return {};
  if (!process.env.TRIGGER_SECRET_KEY) {
    return { error: "The kitchen isn't connected on this copy of the site (previews can't save results). Use meravo.vercel.app." };
  }
  try {
    await tasks.trigger<typeof importTestResults>(
      "import-test-results",
      { uploadId, orgId },
      { concurrencyKey: orgId, idempotencyKey: `results-${uploadId}`, tags: [`org_${orgId}`] },
    );
    return {};
  } catch {
    return { error: "Couldn't hand the results to the kitchen. Please try again." };
  }
}

const DECISIONS = ["scale", "iterate", "retest", "stop"] as const;

// The brand's next move after a result. Append-only; the newest one counts.
export async function recordOutcome(orgId: string, testId: string, readoutId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (![orgId, testId, readoutId].every((x) => UUID.test(x))) return { error: "Unknown result." };
  const decision = String(f.get("decision") ?? "");
  if (!DECISIONS.includes(decision as (typeof DECISIONS)[number])) return { error: "Pick what happens next." };
  const note = String(f.get("note") ?? "").trim().slice(0, 1000) || null;
  const supabase = await createClient();
  const { error } = await supabase.from("experiment_outcomes").insert({ org_id: orgId, experiment_id: testId, readout_id: readoutId, decision, note });
  if (error) return { error: "Couldn't save that. Please try again." };
  redirect(`/app/${orgId}/tests/${testId}?decided=1#result`);
}
