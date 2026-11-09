import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ShopifyCard } from "./shopify-card";
import { BrandTabs } from "@/components/brand-tabs";
import { Icon } from "@/components/identity";
import { Status } from "@/components/status";
import { ActionForm } from "@/components/action-form";
import { availableProviders } from "@/lib/tiktok/config";
import {
  CAPABILITIES,
  CONNECTION_MESSAGES,
  nextProvider,
  type Connection,
  type Provider,
} from "@/lib/tiktok/model";
import { JOURNEY_COOKIE, parseJourney } from "@/lib/tiktok/state";
import { connectAll, connectOne, disconnect, checkAccess } from "./actions";
import { ConnectionProgress } from "./progress";
import { AdCard, type AdConnection } from "./ad-card";
import { PROVIDER_IDS, isProviderId } from "@/lib/connect/providers";
import { OTHER_SOURCES } from "@/lib/connect/sources";
import { feedStatesWithMeravo, stateOf, providerNames } from "@/lib/skills/load";
import { feedById } from "@/lib/skills/feeds";
import { SKILLS } from "@/lib/skills/registry";
export const metadata = { title: "Connections · Meravo" };
const LABELS = {
  connected: "Access verified",
  checking: "Verifying access",
  needs_attention: "Needs attention",
  disconnected: "Not connected",
};
const TONES = {
  connected: "good",
  checking: "info",
  needs_attention: "warn",
  disconnected: "neutral",
} as const;
async function Connections({
  params,
  searchParams,
}: PageProps<"/app/[orgId]/connections">) {
  const { orgId } = await params;
  const query = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const [orgResult, rowsResult, memberResult, grantsResult, adResult] = await Promise.all(
    [
      supabase
        .from("organizations")
        .select("name, is_demo")
        .eq("id", orgId)
        .maybeSingle(),
      supabase
        .from("tiktok_connections")
        .select("capability,status,account_names,checked_at,error_code")
        .eq("org_id", orgId),
      supabase
        .from("memberships")
        .select("role")
        .eq("org_id", orgId)
        .eq("user_id", auth.user?.id ?? "")
        .maybeSingle(),
      supabase
        .from("tiktok_grants")
        .select("provider,active_attempt")
        .eq("org_id", orgId),
      supabase
        .from("ad_connections")
        .select("provider,status,account_label,accounts,selected,error,checked_at,synced_at,sync_status,sync_note,token_expires_at")
        .eq("org_id", orgId),
    ] as const,
  );
  // Before the ad-connections migration is pasted the table doesn't exist yet: show every platform as not connected.
  const adRows = (adResult.error ? [] : adResult.data ?? []) as AdConnection[];
  const skillsByFeed = new Map<string, string[]>();
  for (const sk of SKILLS) for (const f of sk.feeds) skillsByFeed.set(f, [...(skillsByFeed.get(f) ?? []), sk.name]);
  const adNotice = typeof query.connect === "string" && isProviderId(query.p) ? { p: query.p, n: query.connect } : null;
  if (
    orgResult.error ||
    rowsResult.error ||
    memberResult.error ||
    grantsResult.error
  )
    throw new Error("Connections couldn’t be loaded");
  if (!orgResult.data) notFound();
  const rows = rowsResult.data as Connection[];
  const owner = memberResult.data?.role === "owner";
  const demo = Boolean(orgResult.data.is_demo);
  const states = await feedStatesWithMeravo(supabase, { id: orgId, name: orgResult.data.name, is_demo: orgResult.data.is_demo });
  const available = process.env.TRIGGER_SECRET_KEY ? availableProviders() : [];
  const journey = parseJourney((await cookies()).get(JOURNEY_COOKIE)?.value);
  const checking = rows.some((r) => r.status === "checking");
  const verified = rows.filter((r) => r.status === "connected").length;
  const adConnected = adRows.filter((r) => r.status === "connected").length;
  const advance =
    owner &&
    journey?.orgId === orgId &&
    !query.error &&
    Boolean(nextProvider(rows, available, journey.attempted));
  const anyNext = nextProvider(rows, available, []);
  const errorMessage =
    typeof query.error === "string"
      ? CONNECTION_MESSAGES[query.error]
      : undefined;
  return (
    <>
      <BrandTabs
        orgId={orgId}
        orgName={orgResult.data.name}
        active="connections"
      />
      <div className="connection-heading">
        <div>
          <h1>Connections</h1>
          <p className="page-summary">
            <strong>{verified} of 4</strong> TikTok areas verified ·{" "}
            <strong>{adConnected} of {PROVIDER_IDS.length}</strong> ad platforms connected
          </p>
        </div>
        <div className="connection-counter">
          <strong>
            {verified}
            <span>/ 4</span>
          </strong>
          <small>areas verified</small>
        </div>
      </div>
      {errorMessage && (
        <div className="connection-notice connection-warning" role="alert">
          {errorMessage}
        </div>
      )}
      {query.notice === "disconnected" && (
        <div className="connection-notice" role="status">
          Access removed from Meravo. Previously imported data is kept. You can
          also remove Meravo in your TikTok authorization settings.
        </div>
      )}
      {query.notice === "finished" && (
        <div className="connection-notice" role="status">
          Your setup journey is complete. Review each area below for any
          approvals that still need attention.
        </div>
      )}
      <section className="connection-intro" aria-labelledby="connect-title">
        <div>
          <div>
            <h2 id="connect-title">Connect your TikTok world</h2>
            <p>
              Start once. We’ll guide you through seller, advertiser and
              brand-account approvals. Shop and affiliate access share a seller
              handoff.
            </p>
            <small>Use an account with permission to manage this brand.</small>
          </div>
        </div>
        <div className="connection-start">
          {owner ? (
            <ActionForm action={connectAll.bind(null, orgId)}>
              <button
                className="primary-button"
                disabled={!anyNext || checking}
              >
                {verified === 4
                  ? "All four verified"
                  : verified
                    ? "Continue TikTok setup"
                    : "Connect TikTok"}
                <Icon name="arrow" />
              </button>
            </ActionForm>
          ) : (
            <p>A brand owner can connect these accounts.</p>
          )}
          <span>Secure TikTok approvals · No password sharing</span>
        </div>
      </section>
      {available.length < 3 && (
        <div className="connection-notice connection-warning">
          <strong>TikTok setup is awaiting activation.</strong>
          <p>
            Meravo’s developer apps need approved permissions before clients can
            connect. Your existing product, creator and reporting tools remain
            available.{" "}
            {owner && (
              <Link href="#setup-details">View setup requirements</Link>
            )}
          </p>
        </div>
      )}
      <ConnectionProgress
        orgId={orgId}
        checking={checking}
        advance={advance}
        refreshCheck={query.notice === "checking"}
      />
      <div className="connection-grid">
        {CAPABILITIES.map((cap) => {
          const row = rows.find((r) => r.capability === cap.key);
          const status = row?.status ?? "disconnected";
          const ready = available.includes(cap.provider);
          const grant = grantsResult.data.find(
            (g) => g.provider === cap.provider,
          );
          return (
            <section
              className={`connection-card connection-${cap.key}`}
              key={cap.key}
              aria-labelledby={`title-${cap.key}`}
            >
              <div className="connection-card-top">
                <Icon name={cap.icon} />
                <Status tone={TONES[status]}>
                  {status === "disconnected" && !ready
                    ? "Awaiting activation"
                    : LABELS[status]}
                </Status>
              </div>
              <h2 id={`title-${cap.key}`}>{cap.title}</h2>
              <p>{cap.description}</p>
              <div className="connection-permission">
                <Icon name="review" />
                {cap.permission}
              </div>
              {row?.account_names.length ? (
                <ul
                  className="connection-accounts"
                  aria-label="Verified accounts"
                >
                  {row.account_names.map((name, i) => (
                    <li key={i}>{name}</li>
                  ))}
                </ul>
              ) : null}
              {row?.error_code && (
                <p className="connection-error" role="status">
                  {CONNECTION_MESSAGES[row.error_code] ??
                    CONNECTION_MESSAGES.unavailable}
                </p>
              )}
              {row?.checked_at && (
                <small className="connection-checked">
                  Last checked{" "}
                  {new Date(row.checked_at).toLocaleString("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "UTC",
                  })}{" "}
                  UTC
                </small>
              )}
              {cap.key === "affiliate" ? (
                <p className="connection-shared">
                  Managed with your TikTok Shop connection.
                </p>
              ) : (
                owner && (
                  <div className="connection-card-actions">
                    <ActionForm
                      action={connectOne.bind(null, orgId, cap.provider)}
                    >
                      <button
                        className="secondary-button"
                        disabled={!ready || checking}
                      >
                        {status === "connected" || status === "needs_attention"
                          ? "Reconnect"
                          : "Connect"}
                        <Icon name="arrow" />
                      </button>
                    </ActionForm>
                    {grant?.active_attempt && status !== "disconnected" && (
                      <ActionForm
                        action={checkAccess.bind(null, orgId, cap.provider)}
                      >
                        <button
                          className="connection-text-button"
                          disabled={!ready}
                        >
                          Check access
                        </button>
                      </ActionForm>
                    )}
                  </div>
                )
              )}
              {owner && cap.key !== "affiliate" && grant?.active_attempt && (
                <details className="connection-remove">
                  <summary>Remove connection</summary>
                  <p>
                    {cap.key === "shop"
                      ? "This removes both Shop and affiliate access from Meravo."
                      : "This removes Meravo’s saved access."}{" "}
                    Existing imported data stays in your workspace.
                  </p>
                  <ActionForm
                    action={disconnect.bind(
                      null,
                      orgId,
                      cap.provider as Provider,
                    )}
                  >
                    <label>
                      <input
                        type="checkbox"
                        name="confirm"
                        value="yes"
                        required
                      />{" "}
                      Remove saved access for this brand
                    </label>
                    <button className="connection-text-button">
                      Disconnect
                    </button>
                  </ActionForm>
                </details>
              )}
            </section>
          );
        })}
      </div>
      <section className="mt-12" aria-labelledby="ads-title">
        <h2 id="ads-title" className="text-2xl font-semibold tracking-tight">Ad platforms</h2>
        <p className="mt-1 max-w-3xl text-sm" style={{ color: "var(--muted)" }}>
          Connect once and Meravo pulls the reports your skills need every morning: no exports, no uploads. Reports from every connected platform are
          combined where a skill compares them (channel mix, device, location, hour, ad copy).
        </p>
        <div className="mt-5 grid gap-4">
          {PROVIDER_IDS.map((id) => (
            <AdCard key={id} orgId={orgId} id={id} conn={adRows.find((r) => r.provider === id) ?? null} isOwner={owner} demo={demo}
              notice={adNotice?.p === id ? adNotice.n : undefined} states={states} skillsByFeed={skillsByFeed} />
          ))}
        </div>
      </section>
      <h2 className="mt-12 text-2xl font-semibold tracking-tight">Your store</h2>
      <ShopifyCard orgId={orgId} isOwner={memberResult.data?.role === "owner"} notice={typeof query.shopify === "string" ? query.shopify : undefined} />
      <section className="mt-12" aria-labelledby="other-title">
        <h2 id="other-title" className="text-2xl font-semibold tracking-tight">Everything else your skills read</h2>
        <p className="mt-1 max-w-3xl text-sm" style={{ color: "var(--muted)" }}>
          No sign-in for these: they come from your own files or from what you type into Meravo. Until you add them, the skills that need them run on
          Meravo&apos;s sample account and say so.
        </p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {OTHER_SOURCES.map((src) => {
            const filled = src.feeds.filter((f) => stateOf(states, f).source !== "sample").length;
            return (
              <section key={src.key} className="rounded-xl border border-current/15 p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold">{src.title}</h3>
                  <Status tone={filled ? "good" : "neutral"}>
                    {filled} of {src.feeds.length} added
                  </Status>
                </div>
                <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{src.how}</p>
                <ul className="mt-3 grid gap-1 text-sm">
                  {src.feeds.map((f) => {
                    const st = stateOf(states, f);
                    return (
                      <li key={f}>
                        <Link href={`/app/${orgId}/data#${f}`} className="underline">{feedById(f)?.name ?? f}</Link>{" "}
                        <span style={{ color: "var(--muted)" }}>· {st.source === "upload" ? "your upload" : st.source === "sync" ? `from ${providerNames(st.providers)}` : st.source === "meravo" ? `your ${providerNames(st.providers)} data in Meravo` : "sample for now"} · used by {(skillsByFeed.get(f) ?? []).length} skills</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </section>
      <section className="connection-footnote">
        <Icon name="review" />
        <div>
          <h2>Your access stays yours.</h2>
          <p>
            Only brand owners can connect or remove accounts. Access credentials
            are encrypted and private to your brand. Connecting accounts does
            not publish content, send invitations or change ad spend.
          </p>
          <p>
            “Access verified” confirms TikTok permissions and account identity.
            Historical data imports and automatic dashboard refreshes are
            separate features.
          </p>
        </div>
      </section>
      {owner && (
        <details id="setup-details" className="connection-setup">
          <summary>Meravo setup requirements</summary>
          <p>
            These are one-time steps for Meravo’s administrator. Clients never
            need to enter keys.
          </p>
          <ol>
            <li>
              Create and approve Meravo’s seller app in{" "}
              <a
                href="https://partner.us.tiktokshop.com/"
                target="_blank"
                rel="noreferrer"
              >
                TikTok Shop Partner Center
              </a>
              , including read access to seller affiliate collaborations.
            </li>
            <li>
              Approve advertiser reporting and TikTok Accounts permissions in{" "}
              <a
                href="https://business-api.tiktok.com/portal/"
                target="_blank"
                rel="noreferrer"
              >
                TikTok API for Business
              </a>
              . Accounts API access has its own application review.
            </li>
            <li>
              Register Meravo’s three callback addresses and add the app
              credentials to Meravo’s secure hosting and background-job
              settings. Finish the configuration checklist in the repository
              before enabling connections.
            </li>
            <li>
              Complete a real brand approval and verify all four areas here
              before inviting clients.
            </li>
          </ol>
          <p>
            Regional eligibility and available permissions are determined by
            TikTok. Affiliate access here covers the seller’s collaborations; it
            does not grant unrestricted creator discovery.
          </p>
        </details>
      )}
    </>
  );
}
export default function ConnectionsPage(
  props: PageProps<"/app/[orgId]/connections">,
) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p role="status">Opening your connections…</p>}>
        <Connections {...props} />
      </Suspense>
    </main>
  );
}
