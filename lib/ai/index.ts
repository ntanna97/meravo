import Anthropic from "@anthropic-ai/sdk";
import { Langfuse } from "langfuse";
import { z } from "zod";
import { withOrg } from "../db/worker";
import { costUsd, monthlyCapUsd, PRICES } from "./pricing";

/**
 * Meravo's ONE doorway to AI models (CLAUDE.md: "Always called through lib/ai/").
 * Every call:
 *   1. checks the brand's monthly AI budget (receipt book) before spending,
 *   2. forces a structured answer (a tool call) and validates it with a schema,
 *   3. records tokens + dollars in cost_ledger (as the one-brand kitchen key),
 *   4. traces the call in Langfuse tagged with org_id + feature (when keys are set).
 * Kitchen-only: needs ANTHROPIC_API_KEY and WORKER_DATABASE_URL.
 */

export class AiBudgetError extends Error {
  constructor(spent: number, cap: number, message?: string) {
    super(message ?? `This brand has used $${spent.toFixed(2)} of its $${cap.toFixed(2)} monthly AI budget.`);
    this.name = "AiBudgetError";
  }
}

/** The shared demo brand never spends: AI and data collection are switched off for it. */
export async function isDemoOrg(orgId: string): Promise<boolean> {
  const [row] = await withOrg(orgId, (tx) => tx`select is_demo from public.organizations where id = ${orgId}`);
  return Boolean(row?.is_demo);
}

let anthropic: Anthropic | null = null;
let langfuse: Langfuse | null | undefined;

function getAnthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set in the kitchen");
  anthropic ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
  return anthropic;
}

export function getLangfuse() {
  if (langfuse !== undefined) return langfuse;
  const { LANGFUSE_PUBLIC_KEY: publicKey, LANGFUSE_SECRET_KEY: secretKey } = process.env;
  langfuse =
    publicKey && secretKey
      ? new Langfuse({ publicKey, secretKey, baseUrl: process.env.LANGFUSE_BASE_URL ?? "https://cloud.langfuse.com" })
      : null;
  return langfuse;
}

export async function monthSpendUsd(orgId: string): Promise<number> {
  const [row] = await withOrg(orgId, (tx) =>
    tx`select coalesce(sum(cost_usd), 0)::float8 as spent from public.cost_ledger
       where created_at >= date_trunc('month', now())`,
  );
  return Number(row?.spent ?? 0);
}

type StructuredCall<T extends z.ZodTypeAny> = {
  orgId: string;
  feature: string; // e.g. "fact_check"
  model: keyof typeof PRICES;
  system: string;
  user: string;
  schema: T;
  toolName: string;
  toolDescription: string;
  maxTokens?: number;
  runId?: string;
};

export async function callStructured<T extends z.ZodTypeAny>(
  c: StructuredCall<T>,
): Promise<{ data: z.infer<T>; costUsd: number; model: string; traceId: string | null }> {
  // 1. Budget check before spending anything (the demo brand has no budget at all).
  if (await isDemoOrg(c.orgId)) throw new AiBudgetError(0, 0, "AI is switched off for the demo brand.");
  const cap = monthlyCapUsd();
  const spent = await monthSpendUsd(c.orgId);
  if (spent >= cap) throw new AiBudgetError(spent, cap);
  return invoke(c, { org_id: c.orgId }, (r) =>
    withOrg(c.orgId, (tx) =>
      tx`insert into public.cost_ledger
           (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, trace_id, run_id)
         values (${c.orgId}, ${c.feature}, ${PRICES[c.model].provider}, ${c.model},
                 ${r.inputTokens}, ${r.outputTokens}, ${r.cost}, ${r.traceId}, ${c.runId ?? null})`,
    ).then(() => undefined),
  );
}

/**
 * Platform AI calls that belong to no brand (the shared skincare market dataset). Same doorway, schema and
 * Langfuse tracing (tagged org "platform"), but the budget is the platform's: the caller passes what is left
 * of its monthly cap and records the cost itself (e.g. in market_label_runs), never in a brand's cost_ledger.
 */
export async function callStructuredPlatform<T extends z.ZodTypeAny>(
  c: Omit<StructuredCall<T>, "orgId"> & { remainingUsd: number; record: (r: { cost: number; inputTokens: number; outputTokens: number }) => Promise<void> },
): Promise<{ data: z.infer<T>; costUsd: number; model: string; traceId: string | null }> {
  if (c.remainingUsd <= 0) throw new AiBudgetError(0, 0, "The platform's monthly budget for this feature is used up.");
  return invoke(c, { org_id: "platform" }, (r) => c.record(r));
}

type Receipt = { cost: number; inputTokens: number; outputTokens: number; traceId: string | null };

async function invoke<T extends z.ZodTypeAny>(
  c: Omit<StructuredCall<T>, "orgId">,
  meta: { org_id: string },
  record: (r: Receipt) => Promise<void>,
): Promise<{ data: z.infer<T>; costUsd: number; model: string; traceId: string | null }> {
  const lf = getLangfuse();
  const trace = lf?.trace({
    name: c.feature,
    metadata: { ...meta, feature: c.feature, run_id: c.runId },
    tags: [`org:${meta.org_id}`, `feature:${c.feature}`],
  });
  const gen = trace?.generation({
    name: `${c.feature}:${c.toolName}`,
    model: c.model,
    input: { system: c.system, user: c.user },
    metadata: { ...meta, feature: c.feature },
  });

  try {
    // 2. Force a structured answer via a single required tool.
    const res = await getAnthropic().messages.create({
      model: c.model,
      max_tokens: c.maxTokens ?? 2000,
      system: c.system,
      messages: [{ role: "user", content: c.user }],
      tools: [
        {
          name: c.toolName,
          description: c.toolDescription,
          input_schema: z.toJSONSchema(c.schema) as Anthropic.Tool.InputSchema,
        },
      ],
      tool_choice: { type: "tool", name: c.toolName },
    });

    const inputTokens = res.usage.input_tokens;
    const outputTokens = res.usage.output_tokens;
    const cost = costUsd(c.model, inputTokens, outputTokens);

    // 3. Record the receipt even if the answer turns out invalid (the money was spent).
    await record({ cost, inputTokens, outputTokens, traceId: trace?.id ?? null });

    const block = res.content.find((b) => b.type === "tool_use");
    const parsed = c.schema.safeParse(block && "input" in block ? block.input : undefined);

    gen?.end({
      output: block && "input" in block ? block.input : res.content,
      usageDetails: { input: inputTokens, output: outputTokens },
      costDetails: { total: cost },
      level: parsed.success ? "DEFAULT" : "ERROR",
      statusMessage: parsed.success ? undefined : "Answer did not match the required format",
    });

    if (!parsed.success) throw new Error("The AI's answer didn't match the required format. Nothing was saved.");
    return { data: parsed.data, costUsd: cost, model: c.model, traceId: trace?.id ?? null };
  } catch (err) {
    gen?.end({ level: "ERROR", statusMessage: err instanceof Error ? err.message : String(err) });
    throw err;
  } finally {
    await lf?.flushAsync().catch(() => undefined);
  }
}

/** Free health check: confirms the Claude key works and Langfuse accepts our keys. */
export async function aiSelfCheck() {
  const out = { claude: "not set", langfuse: "not set" };
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      await getAnthropic().models.retrieve("claude-sonnet-5-5");
      out.claude = "ok";
    } catch (e) {
      out.claude = e instanceof Anthropic.AuthenticationError ? "key rejected" : "unreachable";
    }
  }
  const { LANGFUSE_PUBLIC_KEY: pk, LANGFUSE_SECRET_KEY: sk } = process.env;
  if (pk && sk) {
    try {
      const base = process.env.LANGFUSE_BASE_URL ?? "https://cloud.langfuse.com";
      const r = await fetch(`${base}/api/public/projects`, {
        headers: { Authorization: `Basic ${Buffer.from(`${pk}:${sk}`).toString("base64")}` },
      });
      out.langfuse = r.ok ? "ok" : r.status === 401 ? "keys rejected" : `error ${r.status}`;
    } catch {
      out.langfuse = "unreachable";
    }
  }
  return out;
}
