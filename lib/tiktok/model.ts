export const PROVIDERS = ["shop", "ads", "organic"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && PROVIDERS.includes(value as Provider);
}
export const CAPABILITIES = [
  {
    key: "shop",
    provider: "shop",
    title: "TikTok Shop",
    icon: "products",
    description: "Your seller account, ready for commerce reporting.",
    permission: "Seller and shop access",
  },
  {
    key: "ads",
    provider: "ads",
    title: "TikTok Ads",
    icon: "economics",
    description: "Your authorized ad accounts, in one brand workspace.",
    permission: "Advertiser reporting access",
  },
  {
    key: "organic",
    provider: "organic",
    title: "Organic insights",
    icon: "library",
    description: "Your brand’s own TikTok account and audience signals.",
    permission: "Account profile and insights",
  },
  {
    key: "affiliate",
    provider: "shop",
    title: "Creator & affiliate",
    icon: "creators",
    description:
      "Your shop’s affiliate collaborations. Included in seller approval.",
    permission: "Read affiliate collaborations",
  },
] as const;
export type Capability = (typeof CAPABILITIES)[number]["key"];
export type Connection = {
  capability: Capability;
  status: "checking" | "connected" | "needs_attention" | "disconnected";
  account_names: string[];
  checked_at: string | null;
  error_code: string | null;
};
export const CONNECTION_MESSAGES: Record<string, string> = {
  permission:
    "TikTok hasn’t granted the required access. Ask your TikTok administrator to approve it, then reconnect.",
  authorization:
    "TikTok access has expired or was removed. Reconnect to approve access again.",
  unavailable:
    "TikTok could not be reached. Try checking the connection again.",
  no_accounts:
    "No eligible account was returned. Reconnect with the TikTok account that manages this brand.",
  cancelled:
    "You left TikTok before approving. Your other connections are saved.",
  expired:
    "This approval link has expired or was already used. Start again below.",
  queue:
    "Your approval is saved, but verification could not start. Choose ‘Check access’ to retry within ten minutes.",
  setup:
    "Meravo’s TikTok apps need to be configured before this connection can begin.",
};
export function nextProvider(
  connections: Connection[],
  available: Provider[],
  attempted: Provider[],
): Provider | undefined {
  return PROVIDERS.find(
    (p) =>
      available.includes(p) &&
      !attempted.includes(p) &&
      CAPABILITIES.filter((c) => c.provider === p).some(
        (c) =>
          connections.find((r) => r.capability === c.key)?.status !==
          "connected",
      ),
  );
}
