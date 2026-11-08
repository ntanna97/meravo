// Kitchen: LinkedIn Marketing API (versioned REST, Rest.li 2.0) report pulls. Read-only (r_ads, r_ads_reporting).
import type { Row } from "../skills/types.ts";
import { accessToken, AccessLost, api, cfgFor } from "./api";
import { linkedinChannelDaily, linkedinWeekly, window } from "./map.ts";
import type { Account } from "./providers.ts";
import type { PullResult } from "./pull.ts";

type Obj = Record<string, unknown>;

async function client(orgId: string) {
  const c = cfgFor("linkedin");
  const token = await accessToken(orgId, "linkedin");
  const headers = { Authorization: `Bearer ${token}`, "LinkedIn-Version": c.versions.linkedin, "X-Restli-Protocol-Version": "2.0.0" };
  return <T>(pathAndQuery: string) => api<T>(`https://api.linkedin.com/rest${pathAndQuery}`, { headers, label: "LinkedIn" });
}

export async function linkedinAccounts(orgId: string): Promise<{ accounts: Account[]; notes: string[] }> {
  const get = await client(orgId);
  const users = await get<{ elements?: { account?: string }[] }>("/adAccountUsers?q=authenticatedUser&count=100");
  const accounts: Account[] = [];
  for (const u of (users.elements ?? []).slice(0, 50)) {
    const id = String(u.account ?? "").replace("urn:li:sponsoredAccount:", "");
    if (!/^\d+$/.test(id)) continue;
    const a = await get<{ name?: string; status?: string }>(`/adAccounts/${id}`).catch((e) => { if (e instanceof AccessLost) throw e; return null; });
    accounts.push({ id: `li:${id}`, name: `${(a?.name ?? `Account ${id}`).slice(0, 100)}${a?.status && a.status !== "ACTIVE" ? " (not active)" : ""}`, kind: "li" });
  }
  return { accounts, notes: [] };
}

/** Rest.li date range: (start:(year:2026,month:8,day:1),end:(...)). */
const liRange = (from: string, to: string) => {
  const p = (d: string) => `(year:${+d.slice(0, 4)},month:${+d.slice(5, 7)},day:${+d.slice(8, 10)})`;
  return `(start:${p(from)},end:${p(to)})`;
};

export async function pullLinkedIn(orgId: string, selected: string[], today = new Date()): Promise<PullResult> {
  const id = selected.find((x) => x.startsWith("li:"))?.slice(3);
  if (!id || !/^\d+$/.test(id)) return { feeds: {}, notes: ["No LinkedIn ad account chosen yet."] };
  const get = await client(orgId);
  const notes: string[] = [];
  // Campaign names, objectives and formats.
  const campaigns: Record<string, { name: string; objective: string; format: string }> = {};
  let token: string | undefined;
  for (let i = 0; i < 20; i++) {
    const page = await get<{ elements?: Obj[]; metadata?: { nextPageToken?: string } }>(`/adAccounts/${id}/adCampaigns?q=search&pageSize=100${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
    for (const c of page.elements ?? []) campaigns[String(c.id)] = { name: String(c.name ?? c.id), objective: String(c.objectiveType ?? ""), format: String(c.format ?? "") };
    token = page.metadata?.nextPageToken;
    if (!token) break;
  }
  // Daily results by campaign, in 90-day pieces over 425 days.
  const elements: Obj[] = [];
  const w = window(425, today);
  const fields = "dateRange,pivotValues,costInLocalCurrency,impressions,clicks,oneClickLeads,oneClickLeadFormOpens,externalWebsiteConversions,conversionValueInLocalCurrency";
  for (let s = new Date(`${w.from}T00:00:00Z`); s.toISOString().slice(0, 10) <= w.to;) {
    const e = new Date(s); e.setUTCDate(e.getUTCDate() + 89);
    const to = e.toISOString().slice(0, 10) > w.to ? w.to : e.toISOString().slice(0, 10);
    const q = `/adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY&dateRange=${liRange(s.toISOString().slice(0, 10), to)}&accounts=List(${encodeURIComponent(`urn:li:sponsoredAccount:${id}`)})&fields=${fields}`;
    try {
      elements.push(...((await get<{ elements?: Obj[] }>(q)).elements ?? []));
    } catch (err) {
      if (err instanceof AccessLost) throw err;
      notes.push(`Results ${s.toISOString().slice(0, 10)} to ${to}: ${(err as Error).message.slice(0, 160)}`);
    }
    s = new Date(e); s.setUTCDate(s.getUTCDate() + 1);
  }
  const w90 = window(90, today);
  const recent = elements.filter((r) => {
    const d = r.dateRange as { start?: { year: number; month: number; day: number } } | undefined;
    const iso = d?.start ? `${d.start.year}-${String(d.start.month).padStart(2, "0")}-${String(d.start.day).padStart(2, "0")}` : "";
    return iso >= w90.from;
  });
  const feeds: Record<string, Row[]> = { linkedin_campaigns: linkedinWeekly(recent, campaigns), channel_daily: linkedinChannelDaily(elements) };
  return { feeds, notes };
}
