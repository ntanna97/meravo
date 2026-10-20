import { isProvider, type Provider } from "./model.ts";

type Environment = Record<string, string | undefined>;
const AUTH_HOSTS: Record<Provider, string[]> = {
  shop: ["services.us.tiktokshop.com", "services.tiktokshop.com"],
  ads: ["business-api.tiktok.com"],
  organic: ["www.tiktok.com", "business-api.tiktok.com"],
};
// Use the app-specific authorization URL issued by TikTok. Seller service_id and
// account scope lists must come from the approved app, never from a client request.
export function providerConfig(
  provider: Provider,
  env: Environment = process.env,
) {
  const prefix = `TIKTOK_${provider.toUpperCase()}`;
  const authUrl = env[`${prefix}_AUTH_URL`];
  const clientId = env[`${prefix}_CLIENT_ID`];
  const clientSecret = env[`${prefix}_CLIENT_SECRET`];
  const origin = env.APP_ORIGIN;
  if (
    !authUrl ||
    !clientId ||
    !clientSecret ||
    !origin ||
    env.TIKTOK_CONNECTIONS_ENABLED !== "true"
  )
    return null;
  try {
    const base = new URL(origin);
    const auth = new URL(authUrl);
    if (
      base.protocol !== "https:" ||
      base.pathname !== "/" ||
      base.search ||
      base.hash ||
      base.username ||
      base.password
    )
      return null;
    if (
      auth.protocol !== "https:" ||
      !AUTH_HOSTS[provider].includes(auth.hostname) ||
      auth.port ||
      auth.username ||
      auth.password ||
      auth.hash
    )
      return null;
    if (
      [
        "client_secret",
        "app_secret",
        "secret",
        "access_token",
        "refresh_token",
        "auth_code",
        "code",
      ].some((key) => auth.searchParams.has(key))
    )
      return null;
    if (
      provider === "shop" &&
      (auth.pathname !== "/open/authorize" ||
        !auth.searchParams.get("service_id"))
    )
      return null;
    if (provider === "ads" && auth.pathname !== "/portal/auth") return null;
    if (
      provider === "organic" &&
      !["/v2/auth/authorize/", "/portal/auth"].includes(auth.pathname)
    )
      return null;
    return {
      clientId,
      clientSecret,
      authUrl: auth.toString(),
      origin: base.origin,
      callback: `${base.origin}/api/tiktok/${provider}/callback`,
    };
  } catch {
    return null;
  }
}
export function authorizationUrl(
  provider: Provider,
  state: string,
  env: Environment = process.env,
) {
  const config = providerConfig(provider, env);
  if (!config) throw new Error("TikTok setup is incomplete");
  const url = new URL(config.authUrl);
  url.searchParams.set("state", state);
  if (provider === "ads") url.searchParams.set("redirect_uri", config.callback);
  if (provider === "organic")
    url.searchParams.set("redirect_uri", config.callback);
  // Shop uses its redirect URL registered in Partner Center; it is not a query parameter.
  return url.toString();
}
export function availableProviders(env: Environment = process.env): Provider[] {
  return ["shop", "ads", "organic"]
    .filter(isProvider)
    .filter((p) => providerConfig(p, env));
}
