import assert from "node:assert/strict";
import {
  newState,
  hashState,
  validState,
  parseJourney,
} from "../../lib/tiktok/state.ts";
import {
  availableProviders,
  authorizationUrl,
  providerConfig,
} from "../../lib/tiktok/config.ts";
import { nextProvider, type Connection } from "../../lib/tiktok/model.ts";
import {
  exchangeCode,
  parseToken,
  refreshToken,
  shopSignature,
  verifyAccess,
  TikTokError,
  type Transport,
} from "../../lib/tiktok/api.ts";

const orgId = "00000000-0000-4000-a000-00000000000a";
const state = newState();
assert.equal(state.length, 43);
assert.equal(hashState(state).length, 64);
assert.notEqual(newState(), state);
assert.equal(validState(state, state), true);
for (const bad of [null, "", "../../app", state + "x", "x".repeat(43)])
  assert.equal(validState(bad, state), false);
assert.equal(validState(state, undefined), false);
assert.equal(
  parseJourney(
    JSON.stringify({ orgId, attempted: ["shop"], expires: 2000 }),
    1000,
  )?.orgId,
  orgId,
);
for (const bad of [
  "{}",
  '"x"',
  '{"orgId":"//evil.test"}',
  JSON.stringify({ orgId, attempted: ["not-a-provider"], expires: 2000 }),
  JSON.stringify({ orgId, attempted: [], expires: 0 }),
])
  assert.equal(parseJourney(bad, 1000), null);

const config = {
  APP_ORIGIN: "https://meravo.vercel.app",
  TIKTOK_CONNECTIONS_ENABLED: "true",
  TIKTOK_SHOP_CLIENT_ID: "test-key",
  TIKTOK_SHOP_CLIENT_SECRET: "test-secret",
  TIKTOK_SHOP_AUTH_URL:
    "https://services.us.tiktokshop.com/open/authorize?service_id=123",
  TIKTOK_ADS_CLIENT_ID: "test-app",
  TIKTOK_ADS_CLIENT_SECRET: "test-secret",
  TIKTOK_ADS_AUTH_URL:
    "https://business-api.tiktok.com/portal/auth?app_id=test-app",
  TIKTOK_ORGANIC_CLIENT_ID: "test-client",
  TIKTOK_ORGANIC_CLIENT_SECRET: "test-secret",
  TIKTOK_ORGANIC_AUTH_URL:
    "https://www.tiktok.com/v2/auth/authorize/?client_key=test-client&scope=user.info.basic",
};
assert.deepEqual(availableProviders(config), ["shop", "ads", "organic"]);
assert.equal(
  providerConfig("ads", {
    ...config,
    TIKTOK_ADS_AUTH_URL:
      config.TIKTOK_ADS_AUTH_URL + "&client_secret=never-in-browser",
  }),
  null,
);
assert.deepEqual(
  availableProviders({ ...config, TIKTOK_CONNECTIONS_ENABLED: "false" }),
  [],
);
for (const url of [
  "http://services.us.tiktokshop.com/open/authorize?service_id=123",
  "https://services.us.tiktokshop.com.evil.test/open/authorize?service_id=123",
  "https://services.us.tiktokshop.com/open/authorize",
  "https://evil.test/",
  "https://user:pass@services.us.tiktokshop.com/open/authorize?service_id=123",
])
  assert.equal(
    providerConfig("shop", { ...config, TIKTOK_SHOP_AUTH_URL: url }),
    null,
  );
assert.equal(
  providerConfig("ads", {
    ...config,
    APP_ORIGIN: "https://meravo.vercel.app/evil",
  }),
  null,
);
const url = new URL(authorizationUrl("ads", state, config));
assert.equal(url.searchParams.get("state"), state);
assert.equal(
  url.searchParams.get("redirect_uri"),
  "https://meravo.vercel.app/api/tiktok/ads/callback",
);
assert.equal(url.searchParams.has("client_secret"), false);
assert.equal(nextProvider([], ["shop", "ads", "organic"], []), "shop");
assert.equal(nextProvider([], ["shop", "ads", "organic"], ["shop"]), "ads");
assert.equal(nextProvider([], [], []), undefined);
const connections = ["shop", "affiliate", "ads", "organic"].map(
  (capability) => ({ capability, status: "connected" }),
) as Connection[];
assert.equal(
  nextProvider(connections, ["shop", "ads", "organic"], []),
  undefined,
);
assert.equal(
  nextProvider(
    connections.map((c) =>
      c.capability === "affiliate" ? { ...c, status: "needs_attention" } : c,
    ),
    ["shop"],
    [],
  ),
  "shop",
);
assert.equal(
  shopSignature("/test", { b: "2", a: "1" }, "secret"),
  shopSignature(
    "/test",
    { a: "1", b: "2", sign: "ignored", access_token: "private" },
    "secret",
  ),
);
assert.notEqual(
  shopSignature("/test", { a: "1" }, "secret", "{}"),
  shopSignature("/test", { a: "1" }, "secret"),
);
assert.notEqual(
  shopSignature("/test", { a: "1" }, "secret"),
  shopSignature("/test2", { a: "1" }, "secret"),
);
assert.throws(
  () => parseToken({ access_token: "x", user_type: 1 }, "shop"),
  TikTokError,
);
assert.throws(
  () =>
    parseToken(
      { access_token: "x", expires_in: 0, refresh_token: "r", open_id: "id" },
      "organic",
    ),
  TikTokError,
);
assert.throws(() => parseToken({}, "ads"), TikTokError);
assert.equal(parseToken({ access_token: "x" }, "ads").expiresAt, undefined);
const now = Date.now();
assert.equal(
  parseToken(
    {
      access_token: "x",
      user_type: 0,
      access_token_expire_in: Math.floor(now / 1000) + 100,
      refresh_token: "r",
    },
    "shop",
  ).expiresAt,
  (Math.floor(now / 1000) + 100) * 1000,
);
const original = { ...process.env };
Object.assign(process.env, config);
const ok = (data: unknown) =>
  new Response(JSON.stringify({ code: 0, data }), { status: 200 });
const token = { accessToken: "fake-test-only", openId: "account" };
const calls: { url: string; init?: RequestInit }[] = [];
const transport = (
  handler: (url: string, init?: RequestInit) => Response,
): Transport =>
  (async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  }) as Transport;
try {
  const organic = await verifyAccess(
    "organic",
    token,
    transport(() =>
      ok({ username: "beauty", display_name: "Beauty", followers_count: 42 }),
    ),
  );
  assert.equal(organic[0].status, "connected");
  assert.equal(organic[0].accountNames[0], "Beauty (@beauty)");
  await assert.rejects(
    () =>
      verifyAccess(
        "organic",
        token,
        transport(() => ok({ username: "beauty" })),
      ),
    (e) => e instanceof TikTokError && e.reason === "permission",
  );
  await assert.rejects(
    () =>
      verifyAccess(
        "organic",
        token,
        transport(
          () =>
            new Response(
              JSON.stringify({
                code: 105002,
                message: "SECRET SHOULD NOT LEAK",
              }),
            ),
        ),
      ),
    (e) =>
      e instanceof TikTokError &&
      e.reason === "authorization" &&
      !e.message.includes("SECRET"),
  );
  const shop = await verifyAccess(
    "shop",
    token,
    transport((url) =>
      url.includes("/shops?")
        ? ok({ shops: [{ id: "1", name: "Beauty shop", cipher: "opaque" }] })
        : new Response("", { status: 403 }),
    ),
  );
  assert.equal(shop[0].status, "connected");
  assert.equal(shop[1].status, "needs_attention");
  assert.equal(shop[1].errorCode, "permission");
  assert.ok(
    calls.some(
      (c) =>
        c.url.includes("open_collaborations/search") &&
        c.init?.method === "POST",
    ),
  );
  assert.ok(calls.every((c) => c.init?.redirect === "error"));
  await assert.rejects(
    () =>
      verifyAccess(
        "shop",
        token,
        transport(() => ok({ shops: [] })),
      ),
    (e) => e instanceof TikTokError && e.reason === "no_accounts",
  );
  let reports = 0;
  const ads = await verifyAccess(
    "ads",
    token,
    transport((url) =>
      url.includes("advertiser/get")
        ? ok({
            list: [
              { advertiser_id: "1", advertiser_name: "Brand A" },
              { advertiser_id: "2", advertiser_name: "Brand B" },
            ],
          })
        : (reports++, ok({ list: [] })),
    ),
  );
  assert.equal(ads[0].status, "connected");
  assert.equal(reports, 2);
  await assert.rejects(
    () =>
      verifyAccess(
        "ads",
        token,
        transport((url) =>
          url.includes("advertiser/get")
            ? ok({ list: [{ advertiser_id: "1" }] })
            : new Response("", { status: 403 }),
        ),
      ),
    (e) => e instanceof TikTokError && e.reason === "permission",
  );
  await assert.rejects(
    () =>
      exchangeCode(
        "ads",
        "code",
        transport(() => new Response("server leak", { status: 500 })),
      ),
    (e) =>
      e instanceof TikTokError &&
      e.message === "TikTok connection: unavailable",
  );
  let exchangeBody: Record<string, unknown> = {};
  await exchangeCode(
    "organic",
    "one-time",
    transport((url, init) => {
      assert.ok(url.endsWith("/tt_user/oauth2/token/"));
      exchangeBody = JSON.parse(String(init?.body));
      return ok({
        access_token: "a",
        refresh_token: "r",
        expires_in: 86400,
        open_id: "id",
      });
    }),
  );
  assert.equal(exchangeBody.auth_code, "one-time");
  assert.equal(exchangeBody.grant_type, "authorization_code");
  const renewed = await refreshToken(
    "organic",
    {
      accessToken: "old",
      refreshToken: "old-r",
      expiresAt: Date.now() - 1,
      openId: "id",
    },
    transport(() =>
      ok({
        access_token: "new",
        refresh_token: "rotated",
        expires_in: 86400,
        open_id: "id",
      }),
    ),
  );
  assert.equal(renewed.refreshToken, "rotated");
  await assert.rejects(
    () =>
      refreshToken(
        "organic",
        { accessToken: "old", refreshToken: "r", expiresAt: 1, openId: "id" },
        transport(() =>
          ok({
            access_token: "a",
            refresh_token: "r",
            expires_in: 86400,
            open_id: "another",
          }),
        ),
      ),
    TikTokError,
  );
} finally {
  for (const key of Object.keys(process.env))
    if (!(key in original)) delete process.env[key];
  Object.assign(process.env, original);
}
console.log("ALL TIKTOK CONNECTION TESTS PASSED");
