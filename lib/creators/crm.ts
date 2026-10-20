// Creator CRM (PRD F6, release 1): the funnel, "Requires attention" and each creator's next action.
// Pure code: the pages gather facts through RLS, this decides what they mean. Unit-tested.

import type { Stage } from "./match.ts";

/** Order of progress. "declined" and the early stages don't count as progress. */
const ORDER: Partial<Record<Stage, number>> = {
  invited: 1, replied: 2, accepted: 3, sample_sent: 4, sample_delivered: 5, posted: 6, measured: 7,
};
export const FUNNEL = [
  { key: "contacted", label: "Contacted", min: 1 },
  { key: "replied", label: "Replied", min: 2 },
  { key: "accepted", label: "Accepted", min: 3 },
  { key: "delivered", label: "Sample delivered", min: 5 },
  { key: "published", label: "Published content", min: 6 },
] as const;
export type FunnelKey = (typeof FUNNEL)[number]["key"];

export type PairEvent = { creator_id: string; product_id: string; stage: Stage; created_at: string };

/** Highest progress reached by each creator × product (from the full event history). */
export function progress(events: PairEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    const k = `${e.creator_id}|${e.product_id}`;
    out.set(k, Math.max(out.get(k) ?? 0, ORDER[e.stage] ?? 0));
  }
  return out;
}

/** Funnel counts: creator × product pairs that ever reached each step. */
export function funnel(events: PairEvent[]): Record<FunnelKey, number> {
  const p = [...progress(events).values()];
  return Object.fromEntries(FUNNEL.map((f) => [f.key, p.filter((x) => x >= f.min).length])) as Record<FunnelKey, number>;
}

/** Headline numbers: distinct creators (not pairs). */
export function headline(events: PairEvent[]) {
  const by = (min: number) => {
    const set = new Set<string>();
    for (const [k, v] of progress(events)) if (v >= min) set.add(k.split("|")[0]);
    return set.size;
  };
  return { contacted: by(1), delivered: by(5), posted: by(6) };
}

const daysBetween = (a: string, b: string) => Math.floor((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Latest event per creator × product (events can arrive in any order). */
export function latest(events: PairEvent[]): Map<string, PairEvent> {
  const out = new Map<string, PairEvent>();
  for (const e of events) {
    const k = `${e.creator_id}|${e.product_id}`;
    const cur = out.get(k);
    if (!cur || e.created_at > cur.created_at) out.set(k, e);
  }
  return out;
}

export type AttentionFacts = {
  now: string; // ISO
  events: PairEvent[];
  /** creator × product pairs with an approved message. */
  approved: Set<string>;
  /** creator × product pairs with a posted-video link. */
  posts: Set<string>;
  /** Newest completed post check per creator × product. */
  checks: Map<string, "pass" | "check" | "fix" | "take_down">;
  doNotContact: Set<string>; // creator ids
  /** Sample requests (step 34); pairs with one are tracked there, not by pipeline age. */
  samples?: { creator_id: string; product_id: string; status: string }[];
};
export type AttentionItem = { key: string; count: number; title: string; detail: string; pairs: string[]; icon: "send" | "reply" | "box" | "truck" | "chat" | "video" | "alert" | "check" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Requires attention": real work waiting for a person, grouped, most urgent first. */
export function attention(f: AttentionFacts): AttentionItem[] {
  const cur = latest(f.events);
  const groups: Record<string, string[]> = { send: [], reply: [], sample: [], delivery: [], checkin: [], link: [], fix: [], approve: [], ship: [], problem: [] };
  const tracked = new Set<string>();
  for (const s of f.samples ?? []) {
    const k = `${s.creator_id}|${s.product_id}`;
    if (!["rejected", "cancelled", "duplicate", "approval_expired"].includes(s.status)) tracked.add(k);
    if (f.doNotContact.has(s.creator_id) && s.status !== "awaiting_approval") continue;
    if (s.status === "awaiting_approval") groups.approve.push(k);
    else if (["approved", "order_created", "processing"].includes(s.status)) groups.ship.push(k);
    else if (["out_of_stock", "address_issue", "delayed"].includes(s.status)) groups.problem.push(k);
  }
  for (const [k, e] of cur) {
    if (f.doNotContact.has(e.creator_id)) continue;
    const age = daysBetween(e.created_at, f.now);
    if ((e.stage === "found" || e.stage === "reviewed") && f.approved.has(k)) groups.send.push(k);
    else if (e.stage === "replied") groups.reply.push(k);
    else if (e.stage === "accepted" && !tracked.has(k)) groups.sample.push(k);
    else if (e.stage === "sample_sent" && age >= 10 && !tracked.has(k)) groups.delivery.push(k);
    else if (e.stage === "sample_delivered" && age >= 21) groups.checkin.push(k);
    else if (e.stage === "posted" && !f.posts.has(k)) groups.link.push(k);
    const v = f.checks.get(k);
    if ((e.stage === "posted" || e.stage === "measured") && (v === "fix" || v === "take_down")) groups.fix.push(k);
  }
  // Approved messages for pairs with no events at all yet.
  for (const k of f.approved) if (!cur.has(k) && !f.doNotContact.has(k.split("|")[0])) groups.send.push(k);

  const items: AttentionItem[] = [];
  const add = (key: string, icon: AttentionItem["icon"], title: string, detail: string) => {
    if (groups[key].length) items.push({ key, count: groups[key].length, icon, title, detail, pairs: groups[key] });
  };
  add("fix", "alert", `${plural(groups.fix.length, "posted video needs", "posted videos need")} fixing`, "The post check found wording or a missing #ad label");
  add("problem", "alert", `${plural(groups.problem.length, "sample has", "samples have")} a problem`, "Out of stock, address issue or delayed: sort it out");
  add("approve", "check", `${plural(groups.approve.length, "sample request", "sample requests")} to approve`, "Within each campaign's cap and budget (owners approve)");
  add("ship", "box", `${plural(groups.ship.length, "approved sample", "approved samples")} awaiting shipment`, "Inventory and warehouse handoff required");
  add("reply", "reply", `${plural(groups.reply.length, "creator reply", "creator replies")} to answer`, "They replied: decide the next step");
  add("sample", "box", `${plural(groups.sample.length, "accepted creator needs", "accepted creators need")} a sample`, "Approve and send the product");
  add("send", "send", `${plural(groups.send.length, "approved message", "approved messages")} to send`, "Send them yourself, then mark the creator invited");
  add("delivery", "truck", `${plural(groups.delivery.length, "sample", "samples")} not marked delivered after 10 days`, "Check the shipment, then update the status");
  add("checkin", "chat", `${plural(groups.checkin.length, "creator", "creators")} to check in with`, "Sample delivered 3+ weeks ago and no post yet");
  add("link", "video", `${plural(groups.link.length, "new creator video", "new creator videos")} to check`, "Paste the link to check wording and the #ad label");
  return items;
}

export type NextActionFacts = {
  doNotContact: boolean;
  stage: Stage | null;
  stageAt: string | null;
  now: string;
  hasApproval: boolean;
  hasPost: boolean;
  check: "pass" | "check" | "fix" | "take_down" | null;
  inCampaign: boolean;
};

/** The most useful permitted next step for one creator × product. */
export function nextAction(f: NextActionFacts): { title: string; detail: string } {
  if (f.doNotContact) return { title: "Don't contact", detail: "This creator is on your do-not-contact list. Only an owner can lift it." };
  const age = f.stageAt ? daysBetween(f.stageAt, f.now) : 0;
  switch (f.stage) {
    case null:
    case "found":
    case "reviewed":
      if (!f.inCampaign) return { title: "Add to a campaign", detail: "Pick the product and offer before reaching out." };
      return f.hasApproval
        ? { title: "Send your approved message", detail: "Send it yourself, then mark them invited." }
        : { title: "Approve a message", detail: "Write or edit the invitation and approve it." };
    case "invited":
      return age >= 7
        ? { title: "Consider one follow-up", detail: `No reply after ${age} days. One short, relevant nudge at most.` }
        : { title: "Wait for a reply", detail: "Mark them replied when they answer." };
    case "replied":
      return { title: "Answer their reply", detail: "Agree terms within your campaign limits, or ask a person to decide." };
    case "accepted":
      return { title: "Send a sample", detail: "Approve the product and record how it's sent." };
    case "sample_sent":
      return age >= 10
        ? { title: "Check the shipment", detail: `Sent ${age} days ago and not marked delivered.` }
        : { title: "Wait for delivery", detail: "Mark it delivered when the carrier confirms." };
    case "sample_delivered":
      return age >= 21
        ? { title: "Friendly check-in", detail: "Ask how they're finding it. Posting stays optional unless they agreed to a deliverable." }
        : { title: "Give them time", detail: "Most creators post within a few weeks." };
    case "posted":
      if (!f.hasPost) return { title: "Paste their video link", detail: "Meravo checks the wording and the #ad label." };
      if (f.check === "fix" || f.check === "take_down") return { title: "Ask them to fix the video", detail: "The post check found a problem. The message is ready to copy." };
      return { title: "Measure the results", detail: "Upload your TikTok Shop video export to see what it sold." };
    case "measured":
      return { title: "Decide what's next", detail: "Keep working together, try a new idea, or stop." };
    case "declined":
      return { title: "Leave it for now", detail: "They declined or weren't a fit." };
    default:
      return { title: "Review", detail: "" };
  }
}
