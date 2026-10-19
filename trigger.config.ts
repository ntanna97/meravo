import { defineConfig } from "@trigger.dev/sdk";

// Trigger.dev = Meravo's "kitchen": all background work (imports, AI calls,
// media, stats) runs here, never in the website's request handlers.
export default defineConfig({
  project: "proj_sbipyfnqyrxiipzqqqur",
  dirs: ["./src/trigger"],
  runtime: "node",
  logLevel: "log",
  // Longest any single task may run (seconds). Raise per task when needed.
  maxDuration: 300,
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 10000,
      factor: 2,
      randomize: true,
    },
  },
});
