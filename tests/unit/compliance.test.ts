import assert from "node:assert/strict";
import { checkPost, fixMessage, parsePostUrl, PostCheckSchema, type PostCheckAi } from "../../lib/creators/compliance.ts";
import { toGeminiSchema } from "../../lib/ai/gemini-schema.ts";

// ---- Links -------------------------------------------------------------------------------------
assert.deepEqual(parsePostUrl("https://www.tiktok.com/@Glow.Girl/video/7412345678901234567?is_from_webapp=1"),
  { url: "https://www.tiktok.com/@glow.girl/video/7412345678901234567", tiktok_id: "7412345678901234567", handle: "glow.girl" });
assert.equal(parsePostUrl("https://vm.tiktok.com/ZMabc123/")?.tiktok_id, null);
assert.equal(parsePostUrl("https://vm.tiktok.com/ZMabc123/")?.url, "https://vm.tiktok.com/ZMabc123/");
assert.equal(parsePostUrl("https://www.tiktok.com/t/ZT8abcde/")?.url, "https://www.tiktok.com/t/ZT8abcde/");
assert.equal(parsePostUrl("https://evil.com/@x/video/7412345678901234567"), null);
assert.equal(parsePostUrl("https://www.tiktok.com.evil.com/@x/video/7412345678901234567"), null);
assert.equal(parsePostUrl("javascript:alert(1)"), null);

// ---- Verdicts ----------------------------------------------------------------------------------
const ai = (o: Partial<PostCheckAi> = {}): PostCheckAi => ({
  language: "en", duration_s: 30, transcript: [], on_screen_text: [],
  disclosure: { spoken_at_s: null, on_screen_at_s: null, quote: null }, claims: [], product_shown: true, summary: "x", ...o,
});
const base = { platformLabel: true, postedBy: "glowgirl", expectedHandle: "glowgirl", banned: ["miracle"], claims: [] };

// Clean, labelled post passes.
let r = checkPost({ ...base, caption: "#ad my morning routine with Dew Drop", ai: ai({ transcript: [{ at_s: 1, text: "this serum is so light" }] }) });
assert.equal(r.verdict, "pass");
assert.deepEqual(r.disclosure.where, ["platform", "caption"]);

// Medical words said out loud = take it down, with the second.
r = checkPost({ ...base, caption: "#ad", ai: ai({ transcript: [{ at_s: 4.2, text: "it literally cures acne" }] }) });
assert.equal(r.verdict, "take_down");
assert.equal(r.findings[0].code, "medical_wording");
assert.equal(r.findings[0].at_s, 4.2);
// The same words only in the caption = fix (captions can be edited).
r = checkPost({ ...base, caption: "#ad cures acne fast", ai: ai() });
assert.equal(r.verdict, "fix");

// No disclosure anywhere = fix; label unknown adds a "check".
r = checkPost({ ...base, platformLabel: null, caption: "love this", ai: ai() });
assert.equal(r.verdict, "fix");
assert.ok(r.findings.some((f) => f.code === "no_disclosure"));
// Spoken disclosure counts.
r = checkPost({ ...base, platformLabel: false, caption: "love this", ai: ai({ disclosure: { spoken_at_s: 0.5, on_screen_at_s: null, quote: "this is an ad" } }) });
assert.ok(!r.findings.some((f) => f.code === "no_disclosure"));
// "#collab" alone is not a disclosure; "#brandpartner" is.
assert.ok(checkPost({ ...base, platformLabel: false, caption: "#collab", ai: ai() }).findings.some((f) => f.code === "no_disclosure"));
assert.ok(!checkPost({ ...base, platformLabel: false, caption: "#brandpartner", ai: ai() }).findings.some((f) => f.code === "no_disclosure"));
// "#adventure" is not "#ad".
assert.ok(checkPost({ ...base, platformLabel: false, caption: "#adventure time", ai: ai() }).findings.some((f) => f.code === "no_disclosure"));
// Buried label = check.
r = checkPost({ ...base, platformLabel: false, caption: `${"so good ".repeat(20)} #ad`, ai: ai() });
assert.equal(r.verdict, "check");
assert.ok(r.findings.some((f) => f.code === "buried_disclosure"));

// Banned word on screen = fix; unbacked clinical = fix; backed clinical = fine.
r = checkPost({ ...base, caption: "#ad", ai: ai({ on_screen_text: [{ at_s: 2, text: "A MIRACLE serum" }] }) });
assert.equal(r.verdict, "fix");
assert.equal(r.findings[0].source, "screen");
r = checkPost({ ...base, caption: "#ad", ai: ai({ transcript: [{ at_s: 3, text: "it's clinically proven" }] }) });
assert.equal(r.findings[0].code, "unbacked_clinical");
r = checkPost({ ...base, caption: "#ad", claims: [{ id: "c", claim_text: "Clinically proven to hydrate for 24h", status: "verified", source_type: "clinical_study", has_source: true }], ai: ai({ transcript: [{ at_s: 3, text: "it's clinically proven" }] }) });
assert.ok(!r.findings.some((f) => f.code === "unbacked_clinical"));

// Numbers: a claim's percentage is fine; an unknown one is a check.
r = checkPost({ ...base, caption: "#ad 20% off today", claims: [{ id: "c", claim_text: "Contains 4% niacinamide", status: "verified", source_type: "lab_report", has_source: true }], ai: ai({ transcript: [{ at_s: 1, text: "4% niacinamide" }] }) });
assert.equal(r.verdict, "check");
assert.equal(r.findings.filter((f) => f.code === "unknown_number").length, 1);

// AI-heard medical claim the word rules missed = check; wrong creator = check.
r = checkPost({ ...base, postedBy: "someoneelse", caption: "#ad", ai: ai({ claims: [{ at_s: 9, quote: "my eczema is gone", kind: "medical" }] }) });
assert.equal(r.verdict, "check");
assert.ok(r.findings.some((f) => f.code === "possible_medical" && f.at_s === 9));
assert.ok(r.findings.some((f) => f.code === "other_creator"));

// Fix message lists only real fixes; none for a pass.
r = checkPost({ ...base, platformLabel: false, caption: "love it", ai: ai({ transcript: [{ at_s: 64, text: "it heals scars" }] }) });
const msg = fixMessage({ handle: "glowgirl", brand: "Demo Beauty Co.", product: "Dew Drop", verdict: r.verdict, findings: r.findings })!;
assert.match(msg, /#ad/);
assert.match(msg, /at 1:04/);
assert.match(msg, /take this one down/);
assert.equal(fixMessage({ handle: "g", brand: "b", product: "p", verdict: "pass", findings: [] }), null);

// The AI schema converts for Gemini.
const js = JSON.stringify(toGeminiSchema(PostCheckSchema));
assert.ok(js.includes("on_screen_text") && !js.includes("anyOf"));

console.log("ALL POST CHECK TESTS PASSED");
