// Ad platform connections (pure, unit-tested): which platforms exist, their official OAuth addresses and
// permissions, the keys each needs, and which Skills data feeds each one fills. Nothing here touches the
// network; the kitchen does the token exchange and the report pulls (lib/connect/api.ts + fetch-*.ts).

type Env = Record<string, string | undefined>;

export type ProviderId = "google" | "meta" | "linkedin" | "reddit";
export const PROVIDER_IDS: ProviderId[] = ["google", "meta", "linkedin", "reddit"];
export const isProviderId = (v: unknown): v is ProviderId => typeof v === "string" && (PROVIDER_IDS as string[]).includes(v);

/** Account kinds a login can reach. Ids are stored as "<kind>:<platform id>". */
export type AccountKind = "ads" | "ga4" | "meta" | "li" | "rd";
export type Account = { id: string; name: string; kind: AccountKind };
export const ACCOUNT_ID = /^(ads|ga4|meta|li|rd):[A-Za-z0-9_:.-]{1,80}$/;

export type Provider = {
  id: ProviderId;
  name: string;
  /** The company, for "Connect Google" and "Google is reviewing…". */
  company: string;
  /** What the card says this connection covers. */
  covers: string;
  /** Env keys the website AND the kitchen need (names only; values live in Vercel / Trigger.dev). */
  env: string[];
  enableFlag: string;
  authorize: string;
  scopes: string[];
  /** Account kinds the owner picks from (one each). */
  kinds: { kind: AccountKind; label: string }[];
  /** Skills feeds this platform fills (some are shared: rows from every connected platform are combined). */
  feeds: string[];
  /** Feeds of this platform that its API can't provide (stay upload-only). */
  uploadOnly: string[];
  /** How long one approval lasts, in plain words. */
  lasts: string;
  doc: string;
  consoleUrl: string;
};

export const PROVIDERS: Record<ProviderId, Provider> = {
  google: {
    id: "google",
    name: "Google Ads + Google Analytics",
    company: "Google",
    covers: "Campaigns, search terms, keywords and Quality Score, assets, device, location and hour reports from Google Ads; the shopping funnel and daily store sales from Google Analytics 4.",
    env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ADS_DEVELOPER_TOKEN"],
    enableFlag: "GOOGLE_CONNECTIONS_ENABLED",
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    scopes: ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/analytics.readonly"],
    kinds: [{ kind: "ads", label: "Google Ads account" }, { kind: "ga4", label: "Google Analytics property" }],
    feeds: ["google_campaigns", "google_search_terms", "google_keywords", "google_assets", "by_device", "by_geo", "by_hour", "channel_daily", "ad_copy", "funnel", "store_daily"],
    uploadOnly: ["conversion_paths", "conversion_lag"],
    lasts: "Stays connected until you remove it.",
    doc: "docs/integrations/google.md",
    consoleUrl: "https://console.cloud.google.com/apis/credentials",
  },
  meta: {
    id: "meta",
    name: "Meta (Facebook and Instagram ads)",
    company: "Meta",
    covers: "Ads by day, results by frequency, device, region and hour, ad copy with results, and daily spend for the channel mix.",
    env: ["META_APP_ID", "META_APP_SECRET"],
    enableFlag: "META_CONNECTIONS_ENABLED",
    authorize: "https://www.facebook.com/{version}/dialog/oauth",
    scopes: ["ads_read"],
    kinds: [{ kind: "meta", label: "Ad account" }],
    feeds: ["meta_ads", "meta_frequency", "by_device", "by_geo", "by_hour", "channel_daily", "ad_copy"],
    uploadOnly: ["meta_overlap"],
    lasts: "Meta approvals last about 60 days; Meravo reminds you a week before to approve again.",
    doc: "docs/integrations/meta.md",
    consoleUrl: "https://developers.facebook.com/apps/",
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn Ads",
    company: "LinkedIn",
    covers: "Campaign spend, impressions, clicks, lead form opens and leads by week, and daily spend for the channel mix.",
    env: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
    enableFlag: "LINKEDIN_CONNECTIONS_ENABLED",
    authorize: "https://www.linkedin.com/oauth/v2/authorization",
    scopes: ["r_ads", "r_ads_reporting"],
    kinds: [{ kind: "li", label: "Ad account" }],
    feeds: ["linkedin_campaigns", "channel_daily"],
    uploadOnly: [],
    lasts: "Renews itself for a year, then asks you to approve again.",
    doc: "docs/integrations/linkedin.md",
    consoleUrl: "https://www.linkedin.com/developers/apps",
  },
  reddit: {
    id: "reddit",
    name: "Reddit Ads",
    company: "Reddit",
    covers: "Ad group spend, impressions, clicks and conversions by week and community, and daily spend for the channel mix.",
    env: ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"],
    enableFlag: "REDDIT_CONNECTIONS_ENABLED",
    authorize: "https://www.reddit.com/api/v1/authorize",
    scopes: ["adsread"],
    kinds: [{ kind: "rd", label: "Ad account" }],
    feeds: ["reddit_campaigns", "channel_daily"],
    uploadOnly: [],
    lasts: "Stays connected until you remove it.",
    doc: "docs/integrations/reddit.md",
    consoleUrl: "https://ads.reddit.com/",
  },
};

/** Platforms whose connection fills this feed. */
export const providersForFeed = (feed: string): ProviderId[] => PROVIDER_IDS.filter((id) => PROVIDERS[id].feeds.includes(feed));

export const API_VERSIONS = { google_ads: "v22", meta: "v24.0", linkedin: "202610" } as const;

export type ProviderConfig = {
  id: ProviderId;
  clientId: string;
  clientSecret: string;
  origin: string;
  redirectUri: string;
  /** Google Ads only. */
  developerToken?: string;
  /** Google Ads manager (MCC) id to sign in through, when the brand's accounts sit under an agency manager. */
  loginCustomerId?: string;
  versions: { googleAds: string; meta: string; linkedin: string };
};

/** The connection settings for one platform, or null when it isn't set up / switched on yet. */
export function providerConfig(id: ProviderId, env: Env = process.env): ProviderConfig | null {
  const p = PROVIDERS[id];
  if (env[p.enableFlag] !== "true" || p.env.some((k) => !env[k]) || !env.APP_ORIGIN) return null;
  let origin: string;
  try {
    const u = new URL(env.APP_ORIGIN);
    if (u.protocol !== "https:" || u.pathname !== "/" || u.search || u.hash) return null;
    origin = u.origin;
  } catch {
    return null;
  }
  const [clientId, clientSecret, developerToken] = p.env.map((k) => env[k]!);
  const login = (env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? "").replace(/-/g, "");
  return {
    id, clientId, clientSecret, origin,
    redirectUri: `${origin}/api/connect/${id}/callback`,
    developerToken: id === "google" ? developerToken : undefined,
    loginCustomerId: id === "google" && /^\d{10}$/.test(login) ? login : undefined,
    versions: {
      googleAds: env.GOOGLE_ADS_API_VERSION || API_VERSIONS.google_ads,
      meta: env.META_GRAPH_VERSION || API_VERSIONS.meta,
      linkedin: env.LINKEDIN_API_VERSION || API_VERSIONS.linkedin,
    },
  };
}

/** The platform's official approval page for this brand owner. */
export function authorizeUrl(cfg: ProviderConfig, state: string): string {
  const p = PROVIDERS[cfg.id];
  const u = new URL(p.authorize.replace("{version}", cfg.versions.meta));
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("state", state);
  if (cfg.id === "google") {
    u.searchParams.set("scope", p.scopes.join(" "));
    u.searchParams.set("access_type", "offline"); // a refresh token, so the daily pull works without the owner
    u.searchParams.set("prompt", "consent"); // always return a refresh token, even on a reconnect
    u.searchParams.set("include_granted_scopes", "true");
  } else if (cfg.id === "meta") {
    u.searchParams.set("scope", p.scopes.join(","));
  } else if (cfg.id === "linkedin") {
    u.searchParams.set("scope", p.scopes.join(" "));
  } else {
    u.searchParams.set("scope", p.scopes.join(" "));
    u.searchParams.set("duration", "permanent");
  }
  return u.toString();
}

/** What we keep in Vault for a login. Expiry as epoch ms (null = doesn't expire). */
export type TokenSet = { access_token: string; refresh_token: string | null; expires_at: number | null; refresh_expires_at: number | null; scope: string };

export function tokenSet(raw: { access_token?: string; refresh_token?: string; expires_in?: number | string; refresh_token_expires_in?: number | string; scope?: string }, previous?: TokenSet | null, now = Date.now()): TokenSet {
  if (!raw.access_token) throw new Error("The platform didn't return an access token.");
  const secs = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const exp = secs(raw.expires_in), rexp = secs(raw.refresh_token_expires_in);
  return {
    access_token: raw.access_token,
    // Google and Reddit don't resend the refresh token when refreshing: keep the one we had.
    refresh_token: raw.refresh_token ?? previous?.refresh_token ?? null,
    expires_at: exp ? now + exp * 1000 : null,
    refresh_expires_at: rexp ? now + rexp * 1000 : raw.refresh_token ? null : previous?.refresh_expires_at ?? null,
    scope: (raw.scope ?? previous?.scope ?? "").slice(0, 500),
  };
}

/** Refresh two minutes early. */
export const needsRefresh = (t: TokenSet, now = Date.now()) => t.expires_at !== null && t.expires_at - now < 120_000;

/** Permissions the owner didn't grant (Google/LinkedIn/Reddit list them back; Meta is checked separately). */
export function missingScopes(id: ProviderId, granted: string): string[] {
  const g = new Set(granted.split(/[\s,]+/).filter(Boolean));
  if (g.size === 0) return [];
  return PROVIDERS[id].scopes.filter((s) => !g.has(s));
}

/** Keep only selections that still exist, at most one per kind; auto-pick a kind's only account. */
export function reconcileSelection(accounts: Account[], selected: string[]): string[] {
  const ids = new Set(accounts.map((a) => a.id));
  const out: string[] = [];
  const kinds = new Set<string>();
  for (const s of selected) {
    const k = s.split(":")[0];
    if (ids.has(s) && !kinds.has(k)) { out.push(s); kinds.add(k); }
  }
  for (const k of new Set(accounts.map((a) => a.kind))) {
    const of = accounts.filter((a) => a.kind === k);
    if (!kinds.has(k) && of.length === 1) { out.push(of[0].id); kinds.add(k); }
  }
  return out.slice(0, 4);
}

/** Owner's form choice → a valid selection (one per kind, only known accounts). */
export function parseSelection(accounts: Account[], values: string[]): string[] | null {
  const ids = new Set(accounts.map((a) => a.id));
  const kinds = new Set<string>();
  const out: string[] = [];
  for (const v of values.filter(Boolean)) {
    if (!ACCOUNT_ID.test(v) || !ids.has(v)) return null;
    const k = v.split(":")[0];
    if (kinds.has(k)) return null;
    kinds.add(k);
    out.push(v);
  }
  return out;
}

/** "ads:1234567890:9876543210" → { customer: "1234567890", login: "9876543210" } (login = manager to sign in through). */
export function parseAdsId(id: string): { customer: string; login: string | null } | null {
  const m = id.match(/^ads:(\d{10})(?::(\d{10}))?$/);
  return m ? { customer: m[1], login: m[2] ?? null } : null;
}

export const STATE_COOKIE = (id: ProviderId) => `meravo_connect_${id}`;
export const RETURN_COOKIE = "meravo_connect_return";
