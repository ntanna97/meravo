import { createHmac } from "node:crypto";
import { providerConfig } from "./config.ts";
import type { Capability, Provider } from "./model.ts";

type ObjectData = Record<string, unknown>;
const object = (value: unknown): ObjectData =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ObjectData)
    : {};
const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown) =>
  Array.isArray(value) ? value.map(object) : [];
export class TikTokError extends Error {
  readonly reason:
    | "authorization"
    | "permission"
    | "unavailable"
    | "no_accounts";
  constructor(
    reason: "authorization" | "permission" | "unavailable" | "no_accounts",
  ) {
    super(`TikTok connection: ${reason}`);
    this.reason = reason;
  }
}
export type Token = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  refreshExpiresAt?: number;
  openId?: string;
};
export type Verification = {
  capability: Capability;
  status: "connected" | "needs_attention";
  accountNames: string[];
  errorCode: string | null;
};
export type Transport = typeof fetch;
const BASE = "https://business-api.tiktok.com/open_api/v1.3";

// Never include provider messages, request URLs (which can contain secrets), or
// raw response bodies in thrown errors, Trigger logs, or connection metadata.
async function request(
  url: string | URL,
  init: RequestInit,
  transport: Transport,
): Promise<ObjectData> {
  try {
    const response = await transport(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status === 401) throw new TikTokError("authorization");
    if (response.status === 403) throw new TikTokError("permission");
    if (!response.ok) throw new TikTokError("unavailable");
    const json = object(await response.json());
    if (json.code !== 0) {
      const code = Number(json.code);
      if (
        [105001, 105002, 105004, 40101, 40102, 40103, 40105, 40131].includes(
          code,
        )
      )
        throw new TikTokError("authorization");
      if ([105005, 40104, 40001, 40002, 40003, 40006, 40106].includes(code))
        throw new TikTokError("permission");
      throw new TikTokError("unavailable");
    }
    return object(json.data);
  } catch (error) {
    throw error instanceof TikTokError ? error : new TikTokError("unavailable");
  }
}
export function parseToken(
  data: ObjectData,
  provider: Provider,
  now = Date.now(),
): Token {
  const accessToken = text(data.access_token);
  if (!accessToken) throw new TikTokError("authorization");
  if (provider === "shop" && data.user_type !== 0)
    throw new TikTokError("authorization");
  const expiry = (value: unknown, absolute: boolean) =>
    typeof value === "number" && Number.isFinite(value) && value > 0
      ? absolute
        ? value * 1000
        : now + value * 1000
      : undefined;
  const expiresAt =
    provider === "shop"
      ? expiry(data.access_token_expire_in, true)
      : expiry(data.expires_in, false);
  const refreshExpiresAt =
    provider === "shop"
      ? expiry(data.refresh_token_expire_in, true)
      : expiry(data.refresh_token_expires_in, false);
  if (
    (provider === "shop" || provider === "organic") &&
    (!expiresAt || expiresAt <= now || !text(data.refresh_token))
  )
    throw new TikTokError("authorization");
  if (provider === "organic" && !text(data.open_id))
    throw new TikTokError("authorization");
  return {
    accessToken,
    refreshToken: text(data.refresh_token) || undefined,
    expiresAt,
    refreshExpiresAt,
    openId: text(data.open_id) || undefined,
  };
}
export async function exchangeCode(
  provider: Provider,
  code: string,
  transport: Transport = fetch,
): Promise<Token> {
  const config = providerConfig(provider);
  if (!config) throw new TikTokError("unavailable");
  if (provider === "shop") {
    const url = new URL("https://auth.tiktok-shops.com/api/v2/token/get");
    url.search = new URLSearchParams({
      app_key: config.clientId,
      app_secret: config.clientSecret,
      auth_code: code,
      grant_type: "authorized_code",
    }).toString();
    return parseToken(await request(url, {}, transport), provider);
  }
  const body =
    provider === "ads"
      ? {
          app_id: config.clientId,
          secret: config.clientSecret,
          auth_code: code,
        }
      : {
          client_id: config.clientId,
          client_secret: config.clientSecret,
          auth_code: code,
          grant_type: "authorization_code",
          redirect_uri: config.callback,
        };
  return parseToken(
    await request(
      `${BASE}/${provider === "ads" ? "oauth2/access_token" : "tt_user/oauth2/token"}/`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      transport,
    ),
    provider,
  );
}
export async function refreshToken(
  provider: Provider,
  token: Token,
  transport: Transport = fetch,
): Promise<Token> {
  if (!token.expiresAt || token.expiresAt > Date.now() + 5 * 60_000)
    return token;
  const config = providerConfig(provider);
  if (
    !config ||
    !token.refreshToken ||
    (token.refreshExpiresAt && token.refreshExpiresAt <= Date.now())
  )
    throw new TikTokError("authorization");
  let data: ObjectData;
  if (provider === "shop") {
    const url = new URL("https://auth.tiktok-shops.com/api/v2/token/refresh");
    url.search = new URLSearchParams({
      app_key: config.clientId,
      app_secret: config.clientSecret,
      refresh_token: token.refreshToken,
      grant_type: "refresh_token",
    }).toString();
    data = await request(url, {}, transport);
  } else {
    data = await request(
      `${BASE}/tt_user/oauth2/refresh_token/`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          refresh_token: token.refreshToken,
          grant_type: "refresh_token",
        }),
      },
      transport,
    );
  }
  const renewed = parseToken(data, provider);
  if (token.openId && renewed.openId && token.openId !== renewed.openId)
    throw new TikTokError("authorization");
  return renewed;
}
export function shopSignature(
  path: string,
  params: Record<string, string>,
  secret: string,
  body = "",
) {
  const query = Object.keys(params)
    .filter((k) => k !== "sign" && k !== "access_token")
    .sort()
    .map((k) => k + params[k])
    .join("");
  return createHmac("sha256", secret)
    .update(secret + path + query + body + secret)
    .digest("hex");
}
async function shopRead(
  path: string,
  token: Token,
  params: Record<string, string>,
  body: ObjectData | undefined,
  transport: Transport,
) {
  const config = providerConfig("shop");
  if (!config) throw new TikTokError("unavailable");
  const serialized = body ? JSON.stringify(body) : "";
  const query = {
    app_key: config.clientId,
    timestamp: String(Math.floor(Date.now() / 1000)),
    ...params,
  };
  const url = new URL(`https://open-api.tiktokglobalshop.com${path}`);
  url.search = new URLSearchParams({
    ...query,
    sign: shopSignature(path, query, config.clientSecret, serialized),
  }).toString();
  return request(
    url,
    {
      method: body ? "POST" : "GET",
      headers: {
        "x-tts-access-token": token.accessToken,
        "Content-Type": "application/json",
      },
      body: body ? serialized : undefined,
    },
    transport,
  );
}
const connected = (
  capability: Capability,
  accountNames: string[],
): Verification => ({
  capability,
  status: "connected",
  accountNames,
  errorCode: null,
});
const failed = (capability: Capability, error: unknown): Verification => ({
  capability,
  status: "needs_attention",
  accountNames: [],
  errorCode: error instanceof TikTokError ? error.reason : "unavailable",
});
const safeName = (value: unknown, fallback: string) =>
  (text(value) || fallback).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 160);
export async function verifyAccess(
  provider: Provider,
  token: Token,
  transport: Transport = fetch,
): Promise<Verification[]> {
  if (provider === "shop") {
    const data = await shopRead(
      "/authorization/202309/shops",
      token,
      {},
      undefined,
      transport,
    );
    const shops = list(data.shops);
    if (!shops.length || shops.some((s) => !text(s.cipher)))
      throw new TikTokError("no_accounts");
    const names = shops.map((s) => safeName(s.name, `Shop ${text(s.id)}`));
    const results = [connected("shop", names)];
    try {
      // This POST is a read/search operation. No collaboration or invitation is created.
      for (let start = 0; start < Math.min(shops.length, 20); start += 4) {
        await Promise.all(
          shops
            .slice(start, start + 4)
            .map((shop) =>
              shopRead(
                "/affiliate_seller/202412/open_collaborations/search",
                token,
                { shop_cipher: text(shop.cipher), page_size: "1" },
                {},
                transport,
              ),
            ),
        );
      }
      if (shops.length > 20) throw new TikTokError("unavailable");
      results.push(connected("affiliate", names));
    } catch (error) {
      results.push(failed("affiliate", error));
    }
    return results;
  }
  if (provider === "ads") {
    const config = providerConfig(provider)!;
    const url = new URL(`${BASE}/oauth2/advertiser/get/`);
    url.search = new URLSearchParams({
      app_id: config.clientId,
      secret: config.clientSecret,
    }).toString();
    const data = await request(
      url,
      { headers: { "Access-Token": token.accessToken } },
      transport,
    );
    const accounts = list(data.list);
    if (!accounts.length) throw new TikTokError("no_accounts");
    // Confirm reporting access, not merely possession of an advertiser token.
    if (accounts.length > 20) throw new TikTokError("unavailable");
    for (const account of accounts) {
      const report = new URL(`${BASE}/report/integrated/get/`);
      report.search = new URLSearchParams({
        advertiser_id: text(account.advertiser_id),
        report_type: "BASIC",
        data_level: "AUCTION_ADVERTISER",
        dimensions: JSON.stringify(["advertiser_id", "stat_time_day"]),
        metrics: JSON.stringify(["spend"]),
        start_date: new Date().toISOString().slice(0, 10),
        end_date: new Date().toISOString().slice(0, 10),
        page_size: "1",
      }).toString();
      await request(
        report,
        { headers: { "Access-Token": token.accessToken } },
        transport,
      );
    }
    return [
      connected(
        "ads",
        accounts.map((a) =>
          safeName(a.advertiser_name, `Ad account ${text(a.advertiser_id)}`),
        ),
      ),
    ];
  }
  const url = new URL(`${BASE}/business/get/`);
  url.search = new URLSearchParams({
    business_id: token.openId ?? "",
    fields: JSON.stringify(["display_name", "username", "followers_count"]),
  }).toString();
  const data = await request(
    url,
    { headers: { "Access-Token": token.accessToken } },
    transport,
  );
  if (!text(data.username) || typeof data.followers_count !== "number")
    throw new TikTokError("permission");
  return [
    connected("organic", [
      safeName(data.display_name, text(data.username)) +
        ` (@${safeName(data.username, "account")})`,
    ]),
  ];
}
