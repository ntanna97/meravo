# LinkedIn Ads connection: one-time setup (Neil)

A brand owner clicks **Connect LinkedIn**, approves read-only access (`r_ads`, `r_ads_reporting`) on LinkedIn's
page, picks the ad account, and Meravo pulls the reports every morning.

## 1. Create the LinkedIn app (about 10 minutes)
1. Go to **linkedin.com/developers/apps** → **Create app**. Name **Meravo**; it must be linked to a LinkedIn
   **Company Page** (create one for Meravo if needed); upload a logo; accept the terms.
2. The Page admin approves the link (LinkedIn sends a request to the Page).
3. **Auth** tab → **Authorized redirect URLs** → add `https://meravo.vercel.app/api/connect/linkedin/callback`.
   Copy the **Client ID** and **Primary Client Secret**.

## 2. Get Advertising API access (needs LinkedIn's review)
1. **Products** tab → **Advertising API** → **Request access**. Fill the form ("read-only reporting for brands'
   own ad accounts"). LinkedIn usually answers in a few days to a few weeks.
2. You start on the **Development tier**: it works for ad accounts where you (or test users) have a role, which is
   enough to test. Apply for the **Standard tier** from the same page before real brands connect.
3. Long-lived access: LinkedIn issues refresh tokens (valid a year) only to approved Marketing apps. Without one,
   the card asks the owner to reconnect every 60 days.

## 3. Put the keys in two places
- **Vercel** (Production + Preview): `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` (mark sensitive), `LINKEDIN_CONNECTIONS_ENABLED` = `true`.
- **Trigger.dev** → Production: the same three, plus `APP_ORIGIN`.
- Optional: `LINKEDIN_API_VERSION` (default `202610`, format YYYYMM). LinkedIn supports each monthly version for
  about a year; check learn.microsoft.com/linkedin/marketing/versioning and set a recent one.
- Redeploy.

## 4. Test
Connections → **LinkedIn Ads** → **Connect LinkedIn** → approve → pick the ad account → **Save and update**.

## What gets pulled
Daily results by campaign (`adAnalytics`, pivot CAMPAIGN) for 425 days: the last 90 days become the weekly
"LinkedIn campaigns" report (spend, impressions, clicks, lead form opens, leads, campaign objective and format);
all of it feeds the channel mix ("LinkedIn Ads"). Audience size, form field count and qualified leads aren't in
the API: add them by upload if you want those checks.
