# Reddit Ads connection: one-time setup (Neil)

A brand owner clicks **Connect Reddit**, approves read-only access (`adsread`) on Reddit's page, picks the ad
account, and Meravo pulls the reports every morning.

## 1. Get Reddit Ads API access (needs Reddit's review)
1. Sign in to **ads.reddit.com** with the account that will own Meravo's app (a Reddit Ads business account).
2. Request Ads API access: Reddit's Ads API is opened per developer. Use the "Ads API" / developer access form linked
   from the Reddit Ads help center (search "Reddit Ads API access"). Describe Meravo as "read-only reporting for
   brands' own ad accounts". Reddit usually answers within a couple of weeks.

## 2. Create the app (after access is granted)
1. In Reddit Ads → **Developer applications** (or reddit.com/prefs/apps if that's where Reddit points you) →
   **Create app**. Type **web app**, name **Meravo**.
2. **Redirect URI:** `https://meravo.vercel.app/api/connect/reddit/callback`
3. Copy the **App ID** (client id) and **Secret**.

## 3. Put the keys in two places
- **Vercel** (Production + Preview): `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` (mark sensitive), `REDDIT_CONNECTIONS_ENABLED` = `true`.
- **Trigger.dev** → Production: the same three, plus `APP_ORIGIN`.
- Redeploy.

## Before switching on: confirm the report fields
Reddit's Ads API (v3) is the newest of the four and changes more often. When access is granted, open Reddit's API
reference and check these against `lib/connect/fetch-reddit.ts` and `redditWeekly` / `redditChannelDaily` in
`lib/connect/map.ts`: the accounts path (`/me/businesses` → `/businesses/{id}/ad_accounts`), the report call
(`POST /ad_accounts/{id}/reports` with breakdowns `DATE, CAMPAIGN_ID, AD_GROUP_ID, COMMUNITY`), the field names
(`spend` in micro-currency, `impressions`, `clicks`, `conversion_purchase_clicks`, `conversion_purchase_views`,
`conversion_purchase_total_value`). Ask Claude to adjust them if Reddit names them differently, then test on your
own ad account before brands connect.

## 4. Test
Connections → **Reddit Ads** → **Connect Reddit** → approve → pick the ad account → **Save and update**.

## What gets pulled
Ad group results by week and community (90 days) and daily spend for the channel mix (425 days, "Reddit Ads").
Community size, headline and bid type aren't in the report: add them by upload if you want those checks.
