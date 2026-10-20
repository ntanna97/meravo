import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { buildEmail, htmlToText, manualLink, normaliseContact, replyToken, stripQuoted, verifyWebhook } from "../../lib/email/email.ts";

assert.equal(normaliseContact("email", " Maya@Studio.COM "), "maya@studio.com");
assert.equal(normaliseContact("email", "not-an-email"), null);
assert.equal(normaliseContact("instagram", "https://www.instagram.com/Maya.Glow/"), "maya.glow");
assert.equal(normaliseContact("instagram", "@bad handle"), null);
assert.equal(normaliseContact("whatsapp", "+1 (415) 555-0100"), "+14155550100");
assert.equal(normaliseContact("whatsapp", "0044 7700 900123"), "+447700900123");
assert.equal(normaliseContact("whatsapp", "555-0100"), null);
assert.equal(manualLink("whatsapp", "+14155550100", "Hi Maya!"), "https://wa.me/14155550100?text=Hi%20Maya!");
assert.equal(manualLink("instagram", "maya.glow", "x"), "https://ig.me/m/maya.glow");

const e = buildEmail({
  settings: { from_name: "Sam", from_email: "sam@dewco.com", reply_domain: "in.dewco.com", postal_address: "1 Main St, Boston MA" },
  brandName: "Dew Co", handle: "maya", message: "Hi Maya! Want to try Lip Dew?", kind: "invitation", replyToken: "a".repeat(32),
  unsubscribeUrl: "https://meravo.vercel.app/u/abc",
});
assert.equal(e.reply_to, `reply+${"a".repeat(32)}@in.dewco.com`);
assert.ok(e.text.startsWith("Hi Maya! Want to try Lip Dew?") && e.text.includes("1 Main St") && e.text.includes("Unsubscribe: https://meravo.vercel.app/u/abc"));
assert.equal(e.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
assert.equal(e.subject, "Dew Co × @maya: a collab idea");

assert.equal(replyToken(["Brand <reply+" + "b".repeat(32) + "@in.dewco.com>"], "in.dewco.com"), "b".repeat(32));
assert.equal(replyToken(["reply+" + "b".repeat(32) + "@evil.com"], "in.dewco.com"), null);
assert.equal(stripQuoted("Yes please!\nSend it over.\n\nOn Tue, Oct 20, 2026 at 9:00 AM Sam <sam@dewco.com> wrote:\n> Hi Maya"), "Yes please!\nSend it over.");
assert.equal(stripQuoted("> quoted\nNew line"), "New line");
assert.equal(htmlToText("<p>Yes!</p><blockquote>old</blockquote><p>Thanks &amp; bye</p>").trim(), "Yes!\nThanks & bye");

// Webhook signature (Svix format).
const secret = "whsec_" + Buffer.from("supersecretkey123").toString("base64");
const body = '{"type":"email.delivered"}';
const sig = createHmac("sha256", Buffer.from("supersecretkey123")).update(`msg_1.1792500000.${body}`).digest("base64");
assert.ok(verifyWebhook(secret, { id: "msg_1", timestamp: "1792500000", signature: `v1,${sig}` }, body, 1792500100));
assert.ok(!verifyWebhook(secret, { id: "msg_1", timestamp: "1792500000", signature: `v1,${sig}` }, body + " ", 1792500100));
assert.ok(!verifyWebhook(secret, { id: "msg_1", timestamp: "1792500000", signature: `v1,${sig}` }, body, 1792509999)); // too old
console.log("ALL EMAIL TESTS PASSED");
