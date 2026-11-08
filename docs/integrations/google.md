# Google Ads + Google Analytics connection: one-time setup (Neil)

One Meravo app covers both. A brand owner clicks **Connect Google** on Connections, approves read-only access on
Google's own page, picks their Ads account and Analytics property, and Meravo pulls the reports every morning.
Until the steps below are done, the card says "Waiting for approval" and nothing can be connected.

**Read-only:** Meravo asks for `adwords` (Google only offers one Ads permission; Meravo never changes anything)
and `analytics.readonly`.

## 1. Create the Google Cloud project (about 15 minutes)
1. Go to **console.cloud.google.com** → top bar project picker → **New project** → name it **Meravo** → Create.
2. Left menu → **APIs & Services** → **Library**. Search and **Enable** each of these:
   **Google Ads API**, **Google Analytics Data API**, **Google Analytics Admin API**.
3. **APIs & Services** → **OAuth consent screen** (called "Google Auth Platform" in newer screens):
   - User type: **External** → Create.
   - App name **Meravo**, support email = yours, logo optional, app home page `https://meravo.vercel.app`,
     privacy policy and terms links (required before verification).
   - **Data access / Scopes** → Add: `https://www.googleapis.com/auth/adwords` and
     `https://www.googleapis.com/auth/analytics.readonly`.
   - **Audience / Test users** → add your own Google login (and any pilot brand's) while the app is in testing.
4. **APIs & Services** → **Credentials** → **Create credentials** → **OAuth client ID**:
   - Application type **Web application**, name **Meravo web**.
   - **Authorized redirect URI:** `https://meravo.vercel.app/api/connect/google/callback`
   - Create → copy the **Client ID** and **Client secret**.

## 2. Get the Google Ads developer token (needs Google's review)
1. Sign in to **ads.google.com** with a **manager (MCC) account**. If you don't have one, create it at
   ads.google.com/home/tools/manager-accounts (free).
2. In the manager account: **Admin** (or Tools) → **API Center**. Fill the form (company Meravo, website, contact email)
   and accept the terms. You get a **developer token** right away with **test access** (works only on test accounts).
3. Click **Apply for Basic access**. Describe Meravo as "read-only reporting for the brands' own accounts". Google
   usually answers within a few business days to a couple of weeks. Basic access is enough for real brand accounts.
4. Copy the **developer token**.

## 3. Put the keys in two places
- **Vercel** → meravo → Settings → Environment Variables (Production + Preview):
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (mark sensitive), `GOOGLE_ADS_DEVELOPER_TOKEN` (mark sensitive),
  `GOOGLE_CONNECTIONS_ENABLED` = `true`. `APP_ORIGIN` = `https://meravo.vercel.app` should already be there.
- **Trigger.dev** → Meravo → Production → Environment Variables: the same four, plus `APP_ORIGIN`.
- Optional, both places: `GOOGLE_ADS_LOGIN_CUSTOMER_ID` = your manager account id (10 digits) if brands' accounts sit
  under it; `GOOGLE_ADS_API_VERSION` (default `v22`): Google retires each version after about a year, so check
  developers.google.com/google-ads/api/docs/release-notes and set the newest.
- Redeploy (Vercel → Deployments → ⋯ → Redeploy).

## 4. Test, then verify the app
1. In Meravo open a test brand → **Connections** → **Google Ads + Google Analytics** → **Connect Google** → approve.
2. Pick the Ads account and Analytics property → **Save and update**. A few minutes later the card shows
   "Last updated", and the skills' "Runs on" chips say "from Google".
3. Before real brands outside your test-user list can connect, Google must **verify** the app because both
   permissions are "sensitive": OAuth consent screen → **Publish app** → **Prepare for verification**. Google asks
   for the privacy policy, a short screen recording of the Connect flow, and why each permission is needed.
   It usually takes a few days to a few weeks.

## What gets pulled (daily, 5:40am New York; "Update now" any time)
| Report | From | Window |
|---|---|---|
| Campaigns by day (budget, bid strategy, impression share) | Ads | 90 days |
| Search terms, keywords with Quality Score, assets, device, region, day × hour, responsive search ad copy | Ads | 90 days |
| Spend and results by channel by day (channel mix, forecasts) | Ads | 425 days |
| Funnel by source and device | Analytics | 90 days |
| Store sales by day, with new-customer sales | Analytics | 425 days |

Not available to apps (stay upload-only): GA4 conversion paths and time lag.
Assets' "last changed" date isn't offered by the API, so the outdated-asset check relies on the asset's wording.

## How it's built
`lib/connect/providers.ts` (addresses, scopes, config), `lib/connect/api.ts` (code → tokens, refresh, Vault),
`lib/connect/fetch-google.ts` (GAQL `googleAds:searchStream` + GA4 `runReport`), `lib/connect/map.ts` (rows),
kitchen tasks `verify-ad-connection`, `sync-ads`, `daily-ad-sync`. Tokens live only in Vault
(`private.ad_credentials`), readable only by the brand's own kitchen job.
