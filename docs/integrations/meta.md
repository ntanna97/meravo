# Meta (Facebook + Instagram ads) connection: one-time setup (Neil)

A brand owner clicks **Connect Meta**, approves read-only access (`ads_read`) on Facebook's own page, picks the ad
account, and Meravo pulls the reports every morning. Until the steps below are done, the card says
"Waiting for approval".

## 1. Create the Meta app (about 15 minutes)
1. Go to **developers.facebook.com** → **My Apps** → **Create app**.
2. Use case: **Other** → app type **Business** → name **Meravo**, contact email, and pick your Business portfolio
   (create one at business.facebook.com if asked) → Create.
3. In the app dashboard → **Add product** → **Marketing API** → Set up.
4. Add **Facebook Login for Business** (or Facebook Login) → Settings:
   - **Valid OAuth Redirect URIs:** `https://meravo.vercel.app/api/connect/meta/callback`
   - Client OAuth login on, Web OAuth login on, Enforce HTTPS on.
5. **App settings** → **Basic**: add privacy policy URL, terms URL, app domain `meravo.vercel.app`, category.
   Copy the **App ID** and **App secret**.

## 2. Get ads_read approved (needs Meta's review)
1. **App Review** → **Permissions and features** → find **ads_read** → **Request advanced access**.
2. Meta needs **Business verification** first (business.facebook.com → Settings → Security center → Start
   verification: company documents and a matching website/domain). This usually takes a few days.
3. For the review, explain "read-only reporting of the brand's own ad account inside Meravo" and add a screen
   recording of the Connect flow on a test brand. Until approved, only people with a role on the app (Admin,
   Developer, Tester) can connect, which is enough for testing with your own ad account.

## 3. Put the keys in two places
- **Vercel** (Production + Preview): `META_APP_ID`, `META_APP_SECRET` (mark sensitive), `META_CONNECTIONS_ENABLED` = `true`.
- **Trigger.dev** → Production: the same three, plus `APP_ORIGIN`.
- Optional: `META_GRAPH_VERSION` (default `v24.0`). Meta retires versions about two years after release; check
  developers.facebook.com/docs/graph-api/changelog and set the newest.
- Redeploy.

## 4. Test
Connections → **Meta** → **Connect Meta** → approve → pick the ad account → **Save and update**.

## Good to know
- Meta has no refresh tokens. Meravo swaps the approval for a long-lived token (about 60 days). A week before it
  runs out, the card shows "Your Meta approval runs out on …"; the owner clicks **Reconnect** (one click on
  Facebook's page). If it runs out, the card says "Needs attention" and the skills keep the last pulled reports.
- Every call carries `appsecret_proof` (proves it comes from Meravo's server).
- Pulled daily: ads by day (90 days), results by frequency, device, region and hour, ad copy with results,
  and daily spend by campaign (425 days; campaigns with "retarget", "remarketing", "RT", "warm" or "DPA"
  in the name count as Meta Retargeting, the rest as Meta Prospecting).
- Not available to apps (stays upload-only): the audience overlap tool.
