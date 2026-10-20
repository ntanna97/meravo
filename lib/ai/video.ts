import { GoogleGenAI, type File as GeminiFile } from "@google/genai";
import { z } from "zod";
import { withOrg } from "../db/worker";
import { AiBudgetError, getLangfuse, isDemoOrg, monthSpendUsd } from "./index";
import { costUsd, monthlyCapUsd, PRICES } from "./pricing";
import { toGeminiSchema } from "./gemini-schema";

/**
 * Video doorway: the only place Meravo talks to Google Gemini (CLAUDE.md: all AI through lib/ai).
 * Same promises as callStructured: budget check first (demo brands never spend), a schema-checked
 * answer, the cost written to cost_ledger for this brand, and a Langfuse trace.
 * The uploaded video is deleted from Google straight after the answer (Google also auto-deletes in 48h).
 * Kitchen-only: needs GEMINI_API_KEY and WORKER_DATABASE_URL.
 */
let gemini: GoogleGenAI | null = null;
function getGemini() {
  // GEMINI_API_KEY is the documented name; GEMINI_KEY is accepted too (that's what Neil set first).
  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set in the kitchen");
  gemini ??= new GoogleGenAI({ apiKey });
  return gemini;
}

type VideoCall<T extends z.ZodTypeAny> = {
  orgId: string;
  feature: string;
  model: keyof typeof PRICES;
  system: string;
  prompt: string;
  videoPath: string; // local file in the kitchen's temporary folder
  mimeType: string;
  fps?: number; // frames Gemini samples per second (default 1; 2 catches fast cuts)
  schema: T;
  runId?: string;
};

export async function callVideoStructured<T extends z.ZodTypeAny>(
  c: VideoCall<T>,
): Promise<{ data: z.infer<T>; costUsd: number; model: string; traceId: string | null }> {
  if (PRICES[c.model]?.provider !== "google") throw new Error("callVideoStructured needs a Gemini model");
  if (await isDemoOrg(c.orgId)) throw new AiBudgetError(0, 0, "AI is switched off for the demo brand.");
  const cap = monthlyCapUsd();
  const spent = await monthSpendUsd(c.orgId);
  if (spent >= cap) throw new AiBudgetError(spent, cap);

  const lf = getLangfuse();
  const trace = lf?.trace({
    name: c.feature,
    metadata: { org_id: c.orgId, feature: c.feature, run_id: c.runId },
    tags: [`org:${c.orgId}`, `feature:${c.feature}`],
  });
  const gen = trace?.generation({ name: `${c.feature}:video`, model: c.model, input: { system: c.system, prompt: c.prompt }, metadata: { org_id: c.orgId } });

  const ai = getGemini();
  let file: GeminiFile | null = null;
  try {
    file = await ai.files.upload({ file: c.videoPath, config: { mimeType: c.mimeType } });
    for (let i = 0; i < 60 && file.state !== "ACTIVE"; i++) {
      if (file.state === "FAILED") throw new Error("Google couldn't read this video");
      await new Promise((r) => setTimeout(r, 3000));
      file = await ai.files.get({ name: file.name! });
    }
    if (file.state !== "ACTIVE") throw new Error("Google took too long to read this video");

    const res = await ai.models.generateContent({
      model: c.model,
      contents: [{
        role: "user",
        parts: [
          { fileData: { fileUri: file.uri!, mimeType: file.mimeType ?? c.mimeType }, videoMetadata: { fps: c.fps ?? 1 } },
          { text: c.prompt },
        ],
      }],
      config: {
        systemInstruction: c.system,
        responseMimeType: "application/json",
        responseJsonSchema: toGeminiSchema(c.schema),
        temperature: 0.2,
      },
    });

    const u = res.usageMetadata;
    const inputTokens = u?.promptTokenCount ?? 0;
    const outputTokens = (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0);
    const cost = costUsd(c.model, inputTokens, outputTokens);
    await withOrg(c.orgId, (tx) =>
      tx`insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, trace_id, run_id)
         values (${c.orgId}, ${c.feature}, 'google', ${c.model}, ${inputTokens}, ${outputTokens}, ${cost}, ${trace?.id ?? null}, ${c.runId ?? null})`,
    );

    let json: unknown;
    try { json = JSON.parse(res.text ?? ""); } catch { json = undefined; }
    const parsed = c.schema.safeParse(json);
    gen?.end({
      output: parsed.success ? parsed.data : "unparseable",
      usageDetails: { input: inputTokens, output: outputTokens },
      costDetails: { total: cost },
      level: parsed.success ? "DEFAULT" : "ERROR",
    });
    if (!parsed.success) throw new Error("The AI's answer didn't match the required format. Nothing was saved.");
    return { data: parsed.data, costUsd: cost, model: c.model, traceId: trace?.id ?? null };
  } catch (err) {
    gen?.end({ level: "ERROR", statusMessage: err instanceof Error ? err.message : String(err) });
    throw err;
  } finally {
    if (file?.name) await ai.files.delete({ name: file.name }).catch(() => undefined);
    await lf?.flushAsync().catch(() => undefined);
  }
}
