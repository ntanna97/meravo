// Kitchen: Meta Marketing API (Graph API Insights) report pulls. Read-only (ads_read).
import { createHmac } from "node:crypto";
import type { Row } from "../skills/types.ts";
import { accessToken, AccessLost, api, cfgFor } from "./api";
import { metaAdCopy, metaAds, metaChannelDaily, metaDevices, metaFrequency, metaGeo, metaHours, window } from "./map.ts";
import type { Account } from "./providers.ts";
import type { PullResult } from "./pull.ts";

type Obj = Record<string, unknown>;
type Page = { data?: Obj[]; paging?: { next?: string } };

async function graph(orgId: string) {
  const c = cfgFor("meta");
  const token = await accessToken(orgId, "meta");
  // appsecret_proof proves the call comes from Meravo's server (Meta recommends it for server-side calls).
  const proof = createHmac("sha256", c.clientSecret).update(token).digest("hex");
  const base = `https://graph.facebook.com/${c.versions.meta}`;
  const get = <T>(path: string, params: Record<string, string> = {}) =>
    api<T>(`${base}${path}?${new URLSearchParams({ ...params, access_token: token, appsecret_proof: proof })}`, { label: "Meta" });
  /** Follows paging.next up to `max` pages. */
  const all = async (path: string, params: Record<string, string>, max = 60): Promise<Obj[]> => {
    const out: Obj[] = [];
    let page = await get<Page>(path, params);
    for (let i = 0; i < max; i++) {
      out.push(...(page.data ?? []));
      if (!page.paging?.next) break;
      page = await api<Page>(page.paging.next, { label: "Meta" });
    }
    return out;
  };
  return { get, all };
}

export async function metaAccounts(orgId: string): Promise<{ accounts: Account[]; notes: string[]; missing: string[] }> {
  const g = await graph(orgId);
  const perms = await g.get<{ data?: { permission: string; status: string }[] }>("/me/permissions");
  const granted = new Set((perms.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission));
  const missing = granted.has("ads_read") || granted.has("ads_management") ? [] : ["ads_read"];
  const list = await g.all("/me/adaccounts", { fields: "account_id,name,account_status", limit: "200" }, 5);
  const accounts: Account[] = list
    .filter((a) => /^\d+$/.test(String(a.account_id ?? "")))
    .map((a) => ({ id: `meta:${a.account_id}`, name: `${String(a.name ?? a.account_id).slice(0, 100)}${a.account_status !== 1 ? " (not active)" : ""}`, kind: "meta" as const }));
  return { accounts: accounts.slice(0, 200), notes: [], missing };
}

/** 30-day slices of a window (Meta's insights calls are kinder in smaller pieces). */
function slices(from: string, to: string, days = 30): { since: string; until: string }[] {
  const out: { since: string; until: string }[] = [];
  const end = new Date(`${to}T00:00:00Z`);
  for (let s = new Date(`${from}T00:00:00Z`); s <= end;) {
    const e = new Date(s); e.setUTCDate(e.getUTCDate() + days - 1);
    out.push({ since: s.toISOString().slice(0, 10), until: (e > end ? end : e).toISOString().slice(0, 10) });
    s = new Date(e); s.setUTCDate(s.getUTCDate() + 1);
  }
  return out;
}

const MET = "spend,impressions,inline_link_clicks,actions,action_values";

export async function pullMeta(orgId: string, selected: string[], today = new Date()): Promise<PullResult> {
  const feeds: Record<string, Row[]> = {};
  const notes: string[] = [];
  const id = selected.find((x) => x.startsWith("meta:"))?.slice(5);
  if (!id || !/^\d+$/.test(id)) return { feeds, notes: ["No Meta ad account chosen yet."] };
  const g = await graph(orgId);
  const act = `/act_${id}/insights`;
  const w90 = window(90, today), wYear = window(425, today);
  const range90 = JSON.stringify({ since: w90.from, until: w90.to });
  const step = async (feed: string, fn: () => Promise<Row[]>) => {
    try { feeds[feed] = await fn(); } catch (e) {
      if (e instanceof AccessLost) throw e;
      notes.push(`${feed}: ${(e as Error).message.slice(0, 200)}`);
    }
  };
  const daily = async (level: string, fields: string, from: string, to: string, extra: Record<string, string> = {}) => {
    const out: Obj[] = [];
    for (const s of slices(from, to)) out.push(...(await g.all(act, { level, fields, time_increment: "1", time_range: JSON.stringify(s), limit: "500", ...extra })));
    return out;
  };
  await step("meta_ads", async () => metaAds(await daily("ad", `date_start,campaign_name,adset_name,ad_name,objective,reach,frequency,${MET}`, w90.from, w90.to)));
  await step("channel_daily", async () => metaChannelDaily(await daily("campaign", `date_start,campaign_name,${MET}`, wYear.from, wYear.to)));
  await step("meta_frequency", async () => metaFrequency(await g.all(act, { level: "campaign", fields: "campaign_name,objective,reach,impressions,spend,actions", breakdowns: "frequency_value", time_range: range90, limit: "500" })));
  await step("by_device", async () => metaDevices(await g.all(act, { level: "campaign", fields: `campaign_name,${MET}`, breakdowns: "impression_device", time_range: range90, limit: "500" })));
  await step("by_geo", async () => metaGeo(await g.all(act, { level: "account", fields: MET, breakdowns: "region", time_range: range90, limit: "500" })));
  await step("by_hour", async () => metaHours(await daily("account", `date_start,${MET}`, w90.from, w90.to, { breakdowns: "hourly_stats_aggregated_by_audience_time_zone" })));
  await step("ad_copy", async () => {
    const ins = await g.all(act, { level: "ad", fields: `ad_id,ad_name,${MET}`, time_range: range90, limit: "500" });
    const ads = await g.all(`/act_${id}/ads`, { fields: "id,creative{title,body,call_to_action_type}", limit: "200" }, 20);
    return metaAdCopy(ins, ads);
  });
  return { feeds, notes };
}
