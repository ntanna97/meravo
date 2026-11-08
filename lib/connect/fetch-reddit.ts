// Kitchen: Reddit Ads API v3 report pulls. Read-only (adsread).
// Endpoint and field names follow Reddit's v3 Ads API reference; confirm them in the Reddit developer
// portal when Meravo's app is approved (docs/integrations/reddit.md, "Before switching on").
import type { Row } from "../skills/types.ts";
import { accessToken, AccessLost, api } from "./api";
import { redditChannelDaily, redditWeekly, window } from "./map.ts";
import type { Account } from "./providers.ts";
import type { PullResult } from "./pull.ts";

type Obj = Record<string, unknown>;
const BASE = "https://ads-api.reddit.com/api/v3";

async function client(orgId: string) {
  const token = await accessToken(orgId, "reddit");
  const headers = { Authorization: `Bearer ${token}`, "User-Agent": "web:meravo:1.0", "Content-Type": "application/json" };
  const get = <T>(path: string) => api<T>(path.startsWith("http") ? path : `${BASE}${path}`, { headers, label: "Reddit" });
  const post = <T>(path: string, body: unknown) => api<T>(`${BASE}${path}`, { method: "POST", headers, body: JSON.stringify(body), label: "Reddit" });
  /** Follows pagination.next_url. */
  const all = async (path: string, max = 20): Promise<Obj[]> => {
    const out: Obj[] = [];
    let next: string | undefined = path;
    for (let i = 0; i < max && next; i++) {
      const page: { data?: Obj[]; pagination?: { next_url?: string } } = await get(next);
      out.push(...(page.data ?? []));
      next = page.pagination?.next_url;
    }
    return out;
  };
  return { get, post, all };
}

export async function redditAccounts(orgId: string): Promise<{ accounts: Account[]; notes: string[] }> {
  const r = await client(orgId);
  const accounts: Account[] = [];
  for (const b of (await r.all("/me/businesses")).slice(0, 20)) {
    for (const a of await r.all(`/businesses/${String(b.id)}/ad_accounts`).catch((e) => { if (e instanceof AccessLost) throw e; return [] as Obj[]; })) {
      const id = String(a.id ?? "");
      if (/^[A-Za-z0-9_-]{1,60}$/.test(id)) accounts.push({ id: `rd:${id}`, name: String(a.name ?? id).slice(0, 100), kind: "rd" });
    }
  }
  return { accounts: accounts.slice(0, 200), notes: [] };
}

export async function pullReddit(orgId: string, selected: string[], today = new Date()): Promise<PullResult> {
  const id = selected.find((x) => x.startsWith("rd:"))?.slice(3);
  if (!id || !/^[A-Za-z0-9_-]{1,60}$/.test(id)) return { feeds: {}, notes: ["No Reddit ad account chosen yet."] };
  const r = await client(orgId);
  const notes: string[] = [];
  const name = (rows: Obj[]) => Object.fromEntries(rows.map((x) => [String(x.id), String(x.name ?? x.id)]));
  const campaigns = name(await r.all(`/ad_accounts/${id}/campaigns`));
  const adGroups = name(await r.all(`/ad_accounts/${id}/ad_groups`));
  const report = async (from: string, to: string, breakdowns: string[]) => {
    const res = await r.post<{ data?: { metrics?: Obj[] } }>(`/ad_accounts/${id}/reports`, {
      data: {
        starts_at: `${from}T00:00:00Z`, ends_at: `${to}T23:00:00Z`, time_zone_id: "GMT", breakdowns,
        fields: ["SPEND", "IMPRESSIONS", "CLICKS", "CONVERSION_PURCHASE_VIEWS", "CONVERSION_PURCHASE_CLICKS", "CONVERSION_PURCHASE_TOTAL_VALUE"],
      },
    });
    return res.data?.metrics ?? [];
  };
  const feeds: Record<string, Row[]> = {};
  const w90 = window(90, today), wYear = window(425, today);
  try { feeds.reddit_campaigns = redditWeekly(await report(w90.from, w90.to, ["DATE", "CAMPAIGN_ID", "AD_GROUP_ID", "COMMUNITY"]), { campaigns, adGroups }); }
  catch (e) { if (e instanceof AccessLost) throw e; notes.push(`reddit_campaigns: ${(e as Error).message.slice(0, 200)}`); }
  try { feeds.channel_daily = redditChannelDaily(await report(wYear.from, wYear.to, ["DATE"])); }
  catch (e) { if (e instanceof AccessLost) throw e; notes.push(`channel_daily: ${(e as Error).message.slice(0, 200)}`); }
  return { feeds, notes };
}
