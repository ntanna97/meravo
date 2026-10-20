import { defineConfig } from "@trigger.dev/sdk";
import { ffmpeg } from "@trigger.dev/build/extensions/core";

// Trigger.dev = Meravo's "kitchen": all background work (imports, AI calls,
// media, stats) runs here, never in the website's request handlers.
export default defineConfig({
  project: "proj_sbipyfnqyrxiipzqqqur",
  dirs: ["./src/trigger"],
  runtime: "node",
  logLevel: "log",
  // Longest any single task may run (seconds). Raise per task when needed.
  maxDuration: 300,
  build: {
    // apify-client loads proxy-agent with a dynamic import that breaks when bundled
    // ("ProxyAgent is not a constructor"). Keep both as normal installed packages.
    external: ["apify-client", "proxy-agent"],
    // FFmpeg cuts still frames for creative teardowns (sets FFMPEG_PATH in the kitchen).
    extensions: [ffmpeg()],
  },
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
