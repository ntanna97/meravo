import { task } from "@trigger.dev/sdk";
import { aiSelfCheck } from "../../lib/ai";

// Free health check for the AI chef (Claude key) and receipt book (Langfuse keys).
// The /status page shows whether the latest run of this task succeeded.
export const aiCheck = task({
  id: "ai-check",
  maxDuration: 60,
  retry: { maxAttempts: 1 },
  run: async () => {
    const r = await aiSelfCheck();
    if (r.claude !== "ok" || r.langfuse !== "ok") {
      throw new Error(`AI chef: ${r.claude}. Receipt book: ${r.langfuse}.`);
    }
    return { message: "Claude key works and Langfuse accepts our keys.", ...r };
  },
});
