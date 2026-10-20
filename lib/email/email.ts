import { createHmac, timingSafeEqual } from "node:crypto";

// Creator email outreach (Step 37): pure helpers, unit-tested. Sending happens only in the kitchen
// (src/trigger/send-email.ts), only for an approved message, with an unsubscribe link and the brand's postal
// address in every email (CAN-SPAM). Replies come back through a signed webhook.

export const CONTACT_CHANNELS = { email: "Email", instagram: "Instagram", whatsapp: "WhatsApp" } as const;
export type ContactChannel = keyof typeof CONTACT_CHANNELS;

const EMAIL = /^[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9.\-]{1,190}\.[A-Za-z]{2,24}$/;

/** Cleans and checks a contact. Returns the stored form, or null when it isn't valid. */
export function normaliseContact(channel: ContactChannel, raw: string): string | null {
  const s = raw.trim();
  if (channel === "email") {
    const e = s.toLowerCase();
    return EMAIL.test(e) && !e.includes("..") ? e : null;
  }
  if (channel === "instagram") {
    const h = s.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/.*$/, "");
    return /^[A-Za-z0-9._]{1,30}$/.test(h) ? h.toLowerCase() : null;
  }
  // WhatsApp: international format, digits only after "+".
  const digits = s.replace(/[\s().\-]/g, "");
  const n = digits.startsWith("00") ? `+${digits.slice(2)}` : digits;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}

/** One-click links for channels Meravo can't (and shouldn't) send through automatically. */
export function manualLink(channel: "instagram" | "whatsapp", value: string, message: string): string {
  if (channel === "instagram") return `https://ig.me/m/${encodeURIComponent(value)}`;
  return `https://wa.me/${value.replace(/^\+/, "")}?text=${encodeURIComponent(message)}`;
}

export type EmailSettings = { from_name: string; from_email: string; reply_domain: string; postal_address: string };

/** The email itself: plain text, the approved message unchanged, then a footer with address + unsubscribe. */
export function buildEmail(i: {
  settings: EmailSettings; brandName: string; handle: string; message: string; kind: "invitation" | "follow_up" | "reply";
  replyToken: string; unsubscribeUrl: string; subjectHint?: string | null;
}) {
  const subject = i.subjectHint?.trim()
    ? i.subjectHint.trim().slice(0, 120)
    : i.kind === "invitation" ? `${i.brandName} × @${i.handle}: a collab idea` : `Re: ${i.brandName} × @${i.handle}`;
  const text = `${i.message.trim()}

--
${i.settings.from_name}, ${i.brandName}
${i.settings.postal_address}
Don't want emails from us? Unsubscribe: ${i.unsubscribeUrl}`;
  return {
    from: `${i.settings.from_name.replace(/[<>"]/g, "")} <${i.settings.from_email}>`,
    reply_to: `reply+${i.replyToken}@${i.settings.reply_domain}`,
    subject,
    text,
    headers: { "List-Unsubscribe": `<${i.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

/** Finds the reply token in the addresses a reply was sent to. */
export function replyToken(addresses: string[], replyDomain: string | null): string | null {
  for (const a of addresses) {
    const m = a.toLowerCase().match(/reply\+([a-f0-9]{24,64})@([a-z0-9.\-]+)/);
    if (m && (!replyDomain || m[2] === replyDomain.toLowerCase())) return m[1];
  }
  return null;
}

/** Keeps only the new part of a reply: drops quoted lines and everything after "On … wrote:". */
export function stripQuoted(text: string): string {
  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*On .{3,200} wrote:\s*$/i.test(line) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line) || /^From: .+/i.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
}

/** Crude HTML → text for replies that only have an HTML part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
}

/** Verifies a Resend (Svix) webhook: HMAC-SHA256 over "id.timestamp.body", within 5 minutes. */
export function verifyWebhook(secret: string, h: { id: string | null; timestamp: string | null; signature: string | null }, body: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!secret || !h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) return false;
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const expected = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${body}`).digest();
  return h.signature.split(" ").some((part) => {
    const [v, sig] = part.split(",");
    if (v !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
