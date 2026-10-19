import { logger, task } from "@trigger.dev/sdk";
import { workerSelfCheck, describeWorkerError } from "../../lib/db/worker";

// Proves the kitchen can reach the pantry with its one-brand-only key,
// and that an undeclared job sees zero brands. Read-only; safe to run anytime.
export const pantryCheck = task({
  id: "pantry-check",
  maxDuration: 60,
  retry: { maxAttempts: 1 },
  run: async () => {
    try {
      const result = await workerSelfCheck();
      logger.log("Pantry check", result);
      if (!result.ok) throw new Error(`Kitchen key is not locked down correctly: ${JSON.stringify(result)}`);
      return { message: "The kitchen reached the pantry. Without a brand, it sees nothing. Locks hold.", ...result };
    } catch (err) {
      throw new Error(`Pantry check failed: ${describeWorkerError(err)}`);
    }
  },
});
