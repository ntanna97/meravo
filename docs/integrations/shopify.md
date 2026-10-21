# Shopify connection: one-time setup (Neil)

Meravo connects to each brand's Shopify store through **one Meravo app** that you create once.
Brands then click "Connect Shopify" on their Connections page and approve it in Shopify.

## 1. Create the Meravo app (about 10 minutes)
1. Go to **partners.shopify.com** and create a free Shopify Partner account (if you don't have one).
2. Open the **Dev Dashboard** → **Create app** → name it **Meravo**.
3. In the app's settings:
   - **App URL:** `https://meravo.vercel.app`
   - **Allowed redirection URL:** `https://meravo.vercel.app/api/shopify/callback`
   - **Embedded in Shopify admin:** off (Meravo runs on its own site).
   - **Access scopes:** `read_products, read_inventory, write_draft_orders, read_orders, read_fulfillments`
     (`read_fulfillments` was added in step 39 for shipping updates. Stores connected before that must click Connect again once to approve it.)
   - **Compliance webhooks** (customer data request, customer redact, shop redact): `https://meravo.vercel.app/api/shopify/webhook`
4. Copy the **Client ID** and **Client secret**.

## 2. Put the keys in two places
- **Vercel** → meravo → Settings → Environment Variables (Production + Preview):
  `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` (mark sensitive), `SHOPIFY_CONNECTIONS_ENABLED` = `true`. `APP_ORIGIN` = `https://meravo.vercel.app` if it isn't set yet.
- **Trigger.dev** → Meravo → Production → Environment Variables: the same `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `APP_ORIGIN`, `SHOPIFY_CONNECTIONS_ENABLED`.
- Redeploy (push any change, or "Redeploy" in Vercel).

## 3. Test on a development store
In the Partner dashboard, create a **development store**, then in Meravo open a test brand → Connections → Shopify → enter `yourdevstore.myshopify.com` → Connect.

## 4. Before real brands (not dev stores) can install
Shopify needs the app to be **distributed**: either "Custom distribution" (one store per link, quickest for pilots) or a public listing (needs Shopify review).
Public apps must use expiring tokens, which Meravo already does.

## How it's built
- OAuth "authorization code grant" with `expiring=1`. The callback checks Shopify's HMAC, the shop domain and a one-time state cookie, then stores the one-time code in Vault through an owner-only function. The kitchen (`verify-shopify`) swaps it for an expiring token (refresh token lasts 90 days), checks the scopes, subscribes to webhooks and syncs products.
- Tokens live only in Vault; only the brand's own kitchen job can read them (`private.shopify_job_secret`). The token refreshes about two minutes before it expires, under a per-brand lock.
- Webhooks: `/api/shopify/webhook` verifies `X-Shopify-Hmac-Sha256` and only enqueues `shopify-event`. Privacy webhooks are acknowledged: Meravo stores no Shopify customer data.

## Gifted sample orders (step 39)

- An approved **gifted** sample card shows "Create Shopify order". Two choices:
  - **Email a free checkout link** (`draftOrderInvoiceSend`): Shopify emails the creator; they type their own address into Shopify's checkout. Meravo never sees it.
  - **Just make the draft**: the brand opens it in Shopify, adds the address there and completes it.
- The draft has a 100% discount, $0 shipping, the tags `meravo-seeding` and `meravo-sample-<sample id>`, and a note attribute `meravo_sample`.
- Kitchen tasks: `create-shopify-sample-order` (picks the variant by SKU, else the most-stocked active one; refuses if stock is short and marks the sample "out of stock"), `check-shopify-sample-order` ("Check Shopify for updates" button, backup for missed webhooks).
- Webhooks: `orders/create` finds the sample by tag or note attribute → "order created" (order id, source Shopify). `fulfillments/*` → shipped / delivered / delayed / lost, and `orders/cancelled` → cancelled, matched by the order id. The usual sample rules apply (moves that don't make sense are skipped).
- TikTok Shop samples can never get a Shopify order (the database refuses).
