import assert from "node:assert/strict";
import { z } from "zod";
import { bannedWordFindings, FactCheckSchema } from "../../lib/ai/fact-check.ts";
import { costUsd } from "../../lib/ai/pricing.ts";

// Banned words: exact, case-insensitive, per field.
const f = bannedWordFindings(["Cure", " "], [
  { field: "name", text: "Acne Cure Serum" },
  { field: "description", text: "gentle" },
  { field: "claim", text: "cures breakouts", claim: "cures breakouts" },
]);
assert.equal(f.length, 2);
assert.equal(f[0].severity, "high");
assert.equal(f[1].claim_text, "cures breakouts");

// The answer format Claude must follow.
const good = FactCheckSchema.safeParse({
  summary: "Mostly ready.",
  findings: [{ type: "missing_fact", severity: "medium", field: "size", message: "Size is empty." }],
});
assert.ok(good.success);
const bad = FactCheckSchema.safeParse({ summary: "x", findings: [{ type: "made_up", severity: "huge", field: "size", message: "x" }] });
assert.ok(!bad.success);
const schema = z.toJSONSchema(FactCheckSchema) as { type: string; required: string[] };
assert.equal(schema.type, "object");
assert.deepEqual(schema.required.sort(), ["findings", "summary"]);

// Receipt maths: 3,000 tokens in + 800 out on Sonnet 5.5 = $0.006 + $0.008.
assert.equal(costUsd("claude-sonnet-5-5", 3000, 800), 0.014);
assert.throws(() => costUsd("mystery-model", 1, 1));
console.log("ALL FACT-CHECK TESTS PASSED");
