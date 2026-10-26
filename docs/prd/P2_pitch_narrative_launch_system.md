# Meravo PRD: The brand-side launch system (from the Pitch Narrative)

**Source:** "Meravo: Pitch Narrative", Oct 25, 2026, by Lucus Dato. This PRD covers **only** the features that document describes. Where the document is silent on *how* something works, the method below is marked **Proposed** so it can be challenged without changing the scope.

**Positioning it serves:** Meravo tells brand managers what to sell on TikTok Shop, how to say it, and whether it pays, then runs the work through whatever creator tools they already use.

**Buyer and first users:** the brand manager or head of eCommerce at an established beauty or personal care brand with proven Amazon or DTC sales that hasn't cracked TikTok Shop yet. Market: US. The entry moment is the decision to launch.

---

## 1. The product in one picture

Four jobs chained into one outcome, with each launch feeding the next decision:

1. **SKU priority:** rank Amazon and DTC SKUs to bring over first.
2. **Content intelligence:** hooks and claims tied to sales and margin.
3. **Claims review:** an agent pre-screens, experts escalate, brand legal signs off.
4. **Creator launch:** pick, brief and approve, executed through any creator tool.

**Outcome:** profitable GMV, meaning GMV and contribution margin by SKU. Outcomes flow back to sharpen the next SKU, hook and claim decision.

Meravo owns the decisions and the approvals. Creator execution runs through partner tools, so Meravo stays vendor-agnostic.

---

## 2. Gap analysis: the narrative vs Meravo today

| Narrative feature | What Meravo has today | Gap |
|---|---|---|
| **SKU prioritization**: import Amazon or DTC catalog and sales, rank SKUs to port, "port these first, and here's why" | Catalog import from Shopify, Amazon or generic CSVs (product facts only). TikTok Shop orders and ad spend uploads. | **Missing.** No Amazon or DTC *sales* import, no SKU ranking, no "why" explanation. |
| **TikTok-native listings**: drafted and ready for approval; listing setup or migration | Launch kit writes a TikTok Shop listing per product from verified claims, with approval and "Copy for Seller Center". | **Mostly built.** Missing: drafting listings for the ranked SKUs as one launch batch. |
| **Content intelligence**: hooks and claims tied to the brand's sales, returns and margin by SKU | Hooks and formats tied to TikTok Shop sales per 1,000 views (`sales_patterns`), the "Will this sell?" score, video breakdowns, public market patterns. | **Partial.** Not tied to returns or margin, not broken down by SKU, and claims aren't measured against sales. |
| **Claims and legal agent**: pre-screens creator scripts and product claims against category rules and the brand's legal guidelines; experts handle edge cases; brand legal signs off; audit trail | Product claims marked verified or rejected with sources. Plain-code guards block banned words, medical wording, unbacked "clinically proven" and invented numbers in AI output. A posted-video check runs after posting. | **Major gap.** No brand legal guidelines, no category rule set, no claims-library import, no review queue for creator scripts, no routing to experts or brand legal, no sign-off record, no review-cycle timing. |
| **Creator orchestration**: selection, brief, approval and deal structure (commission, flat fee); execution through the brand's creator platform or TikTok's affiliate tools; manual handoff for the MVP | Creator matching, CRM, campaigns with offer and negotiation limits, outreach writer, samples, follow-ups, briefs and share links, CSV export. | **Mostly built.** Missing: a per-creator deal record and a clean handoff package for an outside creator tool. Meravo also *runs* outreach itself (email, Shopify samples); see §8. |
| **Profitable GMV**: contribution margin by SKU after fees, samples and commissions | Economics: profit by product after shop fee %, unit cost and ad spend. Creator results: costs per creator including samples and commission. | **Partial.** SKU margin doesn't yet subtract samples and commissions; the two views aren't joined. |
| **Creator impact measurement**: incremental contribution across TikTok, Amazon and DTC from view curves, lag, and staggered posts with and without content | Creator results use TikTok-attributed sales only and say "incrementality untested". A/B test engine for paid ads. | **Missing.** No cross-channel sales, no view curves, no lag model, no staggered-post holdouts. |
| **Category benchmarks**: seeded by public category data, the brand's Amazon/DTC history and an expert-built playbook; sharpened by every connected brand | Public skincare sales tracker and "What sells in skincare" (public estimates). | **Partial.** No benchmark built from connected brands, no expert playbook, no launch-GMV benchmark. |
| **Approval routing** across ecommerce, brand, legal and creator management | Two roles (owner, member) plus expert reviewers for labels. Approvals exist per object. | **Missing.** No functional roles and no routing of approvals to the right person. |
| **Proof metrics** measured from day one | Today feed, report card for the sell score. | **Missing.** None of the six metrics in §3.10 is tracked. |
| **Free audit and top-3 SKU pilot** | None. | **Missing.** |
| **Pricing**: platform fee, GMV share above a threshold with a margin floor, fixed-fee option with add-ons | None (billing is locked until the paid beta). | **Missing.** Needs GMV and margin tracking per brand; billing itself waits. |

---

## 3. Requirements (Phase 0 and Phase 1)

Requirement IDs (L1, L2…) are new and separate from the original PRD's F-numbers.

### L1. SKU prioritization (Phase 0, the entry point)

**Goal:** "A deliverable a brand manager can act on Monday: port these SKUs first, and here's why." It's also the cheapest way to get a brand to connect its Amazon, DTC and TikTok data.

**Must:**
1. **Import Amazon sales and catalog** from the brand's existing exports. Proposed: Seller Central Business Reports by child item (units, sales, sessions, conversion) plus the catalog file, and the returns report when available. Read in the browser; only SKU-level numbers are stored, no shopper data (same rule as TikTok orders today).
2. **Import DTC sales:** Shopify orders and products, via the existing Shopify connection or a CSV export.
3. **Rank SKUs to port**, each with plain reasons. Proposed inputs, all from the narrative's own logic:
   - sales history and trend on Amazon/DTC;
   - contribution margin and price headroom (21 of 27 TikTok Shop US categories have falling prices, so margin matters);
   - claims readiness (verified claims in the library, see L3);
   - category demand from the benchmarks (L8);
   - how demonstrable the product is on video, if an expert or AI rating exists.
4. **"Why" for every ranked SKU,** for example "High Amazon velocity, 52% margin, three approved claims, category growing 107% year on year".
5. **Top-3 SKU pilot:** the ranking ends in a recommended first wave of three SKUs that hands straight into L2 to L5.
6. **Free audit:** a version that works before a brand pays. It runs on uploaded exports plus public category data and delivers in week one.

**Done when:** a brand uploads its Amazon and/or Shopify export and gets a ranked list with reasons and a top-3 pilot recommendation in under 10 minutes.

### L2. TikTok-native listings for the launch wave (Phase 0)

**Goal:** listings drafted and ready for approval, as part of "listing setup or migration".

**Must:**
1. Draft listings for all pilot SKUs in one go, reusing the launch kit (verified claims only, safety guard, missing-facts check).
2. Each listing goes through the claims review (L3) before approval.
3. Approval and "Copy for Seller Center" stay as today. Meravo never publishes on its own.

### L3. Claims and legal agent (Phase 1, the lock-in)

**Goal:** turn a slow approval loop into a fast, auditable one. "Meravo flags and routes; brand legal signs off."

**Must:**
1. **Claims library per brand:**
   - import from a claims platform such as ClaimsHub, or from an existing database or spreadsheet;
   - each claim has its wording, approved variants, substantiation reference, status, approver and date.
2. **Brand legal guidelines:** upload the brand's own rules (words to avoid, required disclosures, approved phrasing). They're stored per brand and used in every check.
3. **Category rules:** a ruleset for beauty, maintained by Meravo's regulatory advisor and category specialists, versioned.
4. **Pre-screening of everything that goes out:**
   - creator scripts and briefs;
   - TikTok Shop listings (L2);
   - outreach messages that mention the product.

   Each check returns: pass, flag (with the exact sentence and the rule it breaks) or block, plus a suggested fix.
5. **Routing:**
   - clear passes go to the approver;
   - edge cases go to Meravo's expert bench and/or straight into the brand regulatory team's existing queue;
   - brand legal always gives the final sign-off.
6. **Audit trail:** every check, flag, routing, edit and sign-off is recorded append-only with who and when. It's exportable for the brand's legal team.
7. **Review-cycle clock:** days from creator script submitted to legal sign-off, shown per item and as an average. This feeds proof metric 2 in L10.
8. **Expert decisions become training data:** each human decision is stored with the rule and outcome so the agent's pre-screen improves. The goal is a falling human cost per account.
9. **Expert bench spot-checks:** Meravo's specialists see a sample of the agent's passes and flags to check quality.

**Guardrail:** Meravo is a workflow tool, not legal advice. Nothing ships without the brand's sign-off.

**Builds on today:** product claims and sources, the plain-code safety guards, the posted-video check, append-only decision tables.

### L4. Hook and content intelligence tied to sales, returns and margin by SKU (Phase 1)

**Goal:** tie hooks *and claims* to connected brands' actual sales, returns and margin by SKU, which nobody else can see.

**Must:**
1. Per SKU: which hooks, formats and claims drove sales per 1,000 views, and the return rate and contribution margin of those sales.
2. Claims as a dimension alongside hooks, for example "'hydrates for 72 hours' videos sell 1.4× and return less".
3. The "Will this sell?" score and the brief writer use margin- and return-adjusted results, not just GMV.
4. Public TikTok Shop data stays a commodity input; the edge is the brand's connected outcomes.

**Builds on today:** `sales_patterns`, the sell score, video breakdowns, weekly briefs, economics refunds.

### L5. Creator orchestration as the decision layer (Phase 1)

**Goal:** Meravo owns selection, brief, approval and deal structure. Execution runs through the brand's creator platform (for example Euka) or TikTok's native affiliate tools.

**Must:**
1. **Deal structure per creator:** commission %, flat fee, or both, plus samples, within campaign limits, approved by the brand.
2. **Handoff package (MVP = manual handoff):** for each approved creator, an export of the brief (already cleared by L3), the deal and the SKU. Formats: CSV/PDF, and a share link (already built for briefs).
3. Results come back by upload or integration so the loop closes (L6, L7).
4. Deeper integrations depend on creator-tool APIs (later).

**Builds on today:** creator matching, CRM, campaigns, briefs, share links, CSV export.

### L6. Profitable GMV: contribution margin by SKU (Phase 1)

**Goal:** the outcome the loop optimizes and the number brands buy.

**Must:**
1. Contribution margin by SKU = GMV − refunds − platform fees − product cost − samples − creator commissions and fees − ad spend.
2. A view by SKU and by launch wave, over time.
3. These results feed back into L1 (next SKUs), L4 (hooks and claims) and L8 (benchmarks).

**Builds on today:** economics by product, creator costs (samples, payments, commission estimates).

### L7. Creator impact measurement (Phase 1, the data asset)

**Goal:** show which creators actually drive sales, not just which get credited, across TikTok, Amazon and DTC. Brands use it to decide whom to rebook and fund, and to stop overpaying creators who only capture demand.

**Must:**
1. **Daily SKU sales** on TikTok Shop, Amazon and DTC, from the L1 imports plus TikTok orders.
2. **View curves** for each creator video over time (repeated view snapshots).
3. **Lift and lag model:** estimate each creator's incremental contribution across channels by relating SKU sales to their videos' view curves, allowing for delayed purchases.
4. **Staggered posts:** schedule creators so there are periods with and without content, to compare (holdout-style). Planned as part of the brief and handoff.
5. **Output per creator:**
   - estimated incremental units and GMV by channel, with a confidence range;
   - a "demand builder" or "demand capturer" label;
   - a rebook / fund / stop suggestion.
6. Every estimate is shown honestly as directional, and it gets more reliable with volume and holdout validation.

**Not in scope:** paying creators on modelled lift is undecided (see §6).

### L8. Category benchmarks (network effect)

**Goal:** every connected brand sharpens the benchmarks for the next brand in the category.

**Must:**
1. **Seeding before any brands are connected:**
   - public category data (the skincare tracker today);
   - the brand's own Amazon/DTC history;
   - an expert-built category playbook.
2. **Benchmarks:** launch GMV in the first 60 days, hook and claim performance, contribution margin ranges, claims review time.
3. **Pooled anonymously from connected brands** only once enough brands per category exist to keep each brand unidentifiable. Each brand opts in.
4. A category benchmark dashboard for the brand manager.

### L9. Approval routing across functions

**Goal:** connect ecommerce, brand, legal and creator management, which usually hand work back and forth.

**Must:**
1. Functional roles per brand: brand manager, ecommerce, legal/regulatory, creator management (alongside owner/member).
2. Each approval type routes to the right role: SKU wave → brand manager; listing → ecommerce plus legal; script or claim → legal; creator deal → brand manager or creator management.
3. One "waiting on you" queue per person, built on the existing Today feed, with reminders.

### L10. Proof metrics, measured from day one

**Goal:** what the first brands need to see.

**Must track, per brand:**

| Metric | How it's measured |
|---|---|
| Time to launch | Days from catalog import to the first live listings with creators posting |
| Claims review cycle | Days from creator script to legal sign-off, before vs after Meravo |
| Launch GMV | GMV in the first 60 days against a category benchmark (L8) |
| Contribution margin | Margin by SKU after fees, samples and commissions (L6) |
| Brand manager time saved | Hours per week on TikTok Shop work, before vs after (proposed: a short self-reported check-in plus time stamps from the workflow) |
| Retention | Brands still active and expanding SKUs after 6 months |

Attributed sales come first. Holdout tests (L7) are added where possible to show what's incremental.

### L11. Pricing support

**Goal:** support the business model; actual billing waits for the paid beta (Stripe, per the locked stack).

**Must, ready for the paid beta:**
1. Per-brand plan: monthly platform fee (scaled to brand spend), or the fixed-fee option with priced add-on agents.
2. GMV-linked tier: track GMV against the brand's agreed threshold and apply the share only on SKUs that clear the margin floor (from L6).
3. A monthly statement the brand can check.

---

## 4. Later phases (from the roadmap; to be specified when their gates are met)

**Gate after Phase 0:** beauty design partners commit to a TikTok Shop launch.
**Gate after Phase 1:** faster claims review, launch GMV above benchmark, brands expanding SKUs.

**Phase 2: cross-channel commerce**
- Add Amazon, Walmart Marketplace and Instagram shopping as channels.
- Shopify as a data source.
- Canada at launch.
- Pacvue or Skai integration for one SKU velocity view tied to conversion.

**Gate:** outcome data across two or more channels per brand.

**Phase 3: commerce planning and an agentic media strategy arm**
- Recommend budget and SKU mix across channels from accumulated outcome data.
- Grow into full planning and paid media, built on evidence rather than assumptions.

**Category expansion** into wellness, consumer goods and home runs alongside Phases 1 and 2. Each category gets its own claims rules (L3) and benchmarks (L8).

---

## 5. Principles and guardrails (from the narrative)

- **Brand legal always signs off.** Meravo flags and routes; every decision has an audit trail.
- **Decision layer, not the pipe.** Execution stays swappable across creator tools and TikTok's affiliate tools.
- **Built on brand data beyond TikTok's.** SKU prioritization, claims review and creator impact draw on Amazon and DTC data, so they hold value if TikTok changes its rules.
- **Honest estimates.** Creator impact is directional, validated by holdouts, and used for rebook/fund decisions, not for settling payments.
- **The moat is the closed loop:** connected brand data, outcome history by SKU and creator, each brand's claims library and approval rules, and category benchmarks. The models are interchangeable.

---

## 6. Open questions (carried from the narrative)

1. The revenue band that defines an "established" brand for the first design partners.
2. Sizing the gap directly by pulling the top Amazon beauty brands and checking their TikTok Shop GMV. This doubles as a demo.
3. Whether creator impact measurement should ever drive creator payments, such as opt-in bonuses for unattributed lift. Undecided; not built.
4. Who the third team member with Amazon advertising and commerce experience is.

---

## 7. Suggested build order

1. **L1 + L2** (Phase 0 MVP): Amazon and Shopify sales import, SKU ranking with reasons, top-3 pilot, batch listings, free audit.
2. **L3** claims and legal agent: library, guidelines, beauty rules, pre-screen, routing, sign-off, audit trail, review clock.
3. **L9 + L10:** roles, routing and proof metrics, so design partners see results from day one.
4. **L6 + L4:** margin by SKU, then hooks and claims tied to sales, returns and margin.
5. **L5:** deal structure and the handoff package.
6. **L7:** creator impact measurement (needs cross-channel daily sales and view curves first).
7. **L8 + L11:** benchmarks once several brands are connected; pricing support before the paid beta.

---

## 8. Meravo features the narrative doesn't mention (for a decision, not new scope)

These exist today but aren't part of the narrative. Each needs a keep / hide / remove decision before the design-partner pilots.

- **Public data collection:** Content library scraping, Top content feed and Top ads, the public skincare sales tracker and jump-to-video matching. The narrative treats public TikTok Shop data as a commodity input from analytics tools.
- **Meravo running creator execution itself:** automated outreach email, Instagram/WhatsApp links, Shopify sample orders. The narrative has execution running through the brand's creator tools.
- **Experimental creative tools:** video breakdowns and compare, expert rating feed, competitor breakdowns, the test planner for paid A/B ads, posted-video checks.
