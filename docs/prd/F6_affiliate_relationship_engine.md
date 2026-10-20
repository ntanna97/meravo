# Meravo PRD Enhancement — Affiliate Growth & Fulfillment

I would upgrade the existing Creators feature into a complete Affiliate Relationship Engine. This could become one of Meravo's strongest differentiators: helping brands find creators, build genuine relationships, get products into their hands, and turn those relationships into measurable TikTok Shop sales.

Importantly, this shouldn't be another mass-DM tool. It should optimize for profitable creator partnerships, not the number of messages sent.

There is a meaningful technical opportunity here. TikTok Shop now documents APIs for creator marketplace discovery, personalized affiliate messaging, targeted collaborations, sample application approvals, and fulfillment tracking. Its October 2026 outreach changes also introduce more granular creator-level quotas. All of this remains subject to Meravo obtaining the required partner approvals and scopes.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://partner.tiktokshop.com\&sz=32)

partner.tiktokshop.com

+4



## Proposed end-to-end journey

MERAVO / AFFILIATE OPERATIONS

The key design principle is that these aren't seven disconnected pages. They're one creator relationship, with a persistent history from the first discovery to their fifth or tenth successful video.

## 1. New PRD module: Affiliate Relationship Engine

This would replace the current lightweight creator discovery and manual pipeline section of the Meravo PRD.

# F6 — Affiliate Relationship & Fulfillment Engine

**Priority:** P1, with an early pilot MVP\
**Goal:** Turn creator discovery into a measurable, repeatable affiliate acquisition and relationship-management process.

## 6.1 Creator discovery and qualification

Meravo identifies potential affiliates using TikTok Creator Marketplace, existing brand relationships, and creative intelligence.

The platform should rank creators for a *specific product and campaign*, not simply recommend popular creators.

**Creator scoring dimensions:**

| Dimension                                                       | Proposed weight |
| --------------------------------------------------------------- | --------------- |
| Product and audience fit                                        | 25%             |
| Historical selling performance                                  | 25%             |
| Creative fit with the brand's current hypotheses                | 20%             |
| Engagement and content consistency                              | 10%             |
| Commercial feasibility (sample cost, commission, likely return) | 10%             |
| Relationship history and reliability                            | 10%             |

Weights are initial product hypotheses and should be validated against actual creator outcomes.

Each creator profile should include their relevant videos, category experience, available performance data, past collaborations, estimated costs, contact status, and specific reasons for being recommended.

The user can move selected creators into an outreach campaign, with duplicate contacts and creator eligibility checked first.

## 6.2 Personalized outreach agent

Meravo drafts individual outreach using:

- The creator's actual content and demonstrated style.
- Why a specific product fits their audience.
- The campaign's creative hypothesis.
- The brand's positioning, voice, and verified claims.
- Commission or flat-fee terms approved by the brand.
- Previous conversations and partnerships.

Every personal detail must be grounded in available information. The AI must not invent a creator's interests, experiences, performance, or relationship with the brand.

**Example:**

"Hey Maya! Saw your recent GRWM where you compared different lip products. Loved that you actually showed the texture instead of just talking through the ingredients.

We're working on a new lip treatment and think that hands-on style could be a great fit. We'd love to send you one to try, with a 20% TikTok Shop commission if you decide to collaborate. Interested?"

The commission in this example is illustrative, not a default recommendation.

**Requirements:**

- Short, natural messages rather than generic AI pitches.
- Creator-specific explanation of fit.
- Configurable brand voice and offer terms.
- Human approval before initial outreach.
- Duplicate prevention and TikTok outreach quota checks.
- Support for TikTok affiliate IM and target collaborations when permissions are granted.
- Alternative copy-and-send workflow before API activation.

Meravo records the message, time, channel, delivery status, and subsequent response.

## 6.3 Creator inbox and relationship management

Meravo maintains a persistent conversation history for each creator and brand.

The AI categorizes inbound replies into actionable intents:

- Interested in collaborating.
- Interested but requesting different commercial terms.
- Requests product details.
- Requests a sample.
- Declines or opts out.
- Requires a human response.

The agent can propose a reply using the current conversation and approved brand policies.

**Commercial negotiation guardrail:** Meravo may suggest alternative commissions, product selections, or deliverable structures, but cannot commit the brand beyond its approved limits without authorization.

The platform should also preserve relationship memory: previous samples, products tested, successful content, preferences the creator explicitly shared, and any communication restrictions.

## 6.4 Sample approval and inventory checks

A creator may request a sample through TikTok Shop's affiliate flow or accept an explicitly offered off-platform seeding arrangement.

These must be treated as two different fulfillment paths.

### Path A: TikTok Shop-native sample

1. Receive or synchronize the creator's sample application.
2. Match the application to the campaign, creator, and SKU.
3. Check eligibility, duplicate applications, inventory, estimated costs, and available sample budget.
4. Present the request to an authorized brand user.
5. Approve or reject through TikTok's supported API when enabled.
6. Associate the resulting TikTok Shop sample order with the creator relationship.

**TikTok Shop remains the system of record for the sample application and native order.**

### Path B: Off-platform gifted product

1. The creator agrees to receive a product outside the TikTok native sample process.
2. The brand approves the recipient, SKU, shipping destination, and seeding cost.
3. Meravo creates a tagged seeding order in the merchant's connected order-management system.
4. The merchant's existing fulfillment workflow picks, packs, and ships the sample.
5. Meravo records the corresponding order ID and fulfillment updates.

For Shopify-based merchants, the integration may use a properly authorized order-creation workflow.

**Important:** A TikTok-native sample order must not trigger a second physical shipment merely because the same merchant also uses Shopify.

### Sample approval rules

- No automatic physical shipment without a brand-approved policy.
- Cap total samples and costs per campaign.
- Allow product-level inventory reservations where supported.
- Detect duplicate creator/product requests.
- Verify address and shipping eligibility without unnecessarily exposing private addresses.
- Record product cost, shipping cost, and fulfillment outcome.

## 6.5 Supply chain and fulfillment integrations

Meravo should not become a warehouse-management system. It should orchestrate the brand's existing fulfillment stack.

**Recommended initial integrations:**

**TikTok Shop:** Native sample applications, sample orders, shipping status, and creator fulfillment status.

**Shopify:** Product catalog, inventory, authorized off-platform seeding orders, fulfillment status, and tracking.

**3PL / OMS:** Start with fulfillment data flowing through TikTok Shop or Shopify. Add direct 3PL connectors only when a pilot customer's configuration requires them.

**Generic connector:** Webhook or API adapter for other warehouse and order-management systems.

### Fulfillment status model

Requested → Awaiting approval → Approved → Order created → Processing → Shipped → Delivered

Exception states include:

- Out of stock.
- Address issue.
- Approval expired.
- Shipment delayed.
- Lost or failed delivery.
- Cancelled.
- Duplicate request.

Meravo should synchronize actual fulfillment updates from the provider, rather than infer delivery from time elapsed.

Every order must have a stable external identifier, an idempotency key, a source system, and a clear fulfillment owner.

## 6.6 Personalized follow-up engine

Follow-ups should react to real events, not just a fixed number of days passing.

| Event                           | Meravo action                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------ |
| Creator hasn't replied          | Suggest one relevant follow-up, subject to communication limits                |
| Creator asks for details        | Draft a product-specific response                                              |
| Sample approved                 | Confirm next steps and estimated shipping process                              |
| Shipment delayed                | Explain the known issue and revised status                                     |
| Package delivered               | Draft a friendly check-in with useful product guidance                         |
| Creator asks how to use product | Provide an approved usage guide or creative brief                              |
| Creator hasn't posted           | Check accepted commitments and appropriate timing before suggesting a reminder |
| Creator publishes a video       | Thank them, capture the content, and begin performance measurement             |
| Creator generates strong sales  | Recommend renewed collaboration or a new test                                  |
| Creator opts out                | Stop all outreach and preserve suppression status                              |

### Personalized delivery follow-up example

"Hey Maya! Looks like your package was delivered. Excited to hear what you think once you've tried it.

One thing we thought might suit your videos is showing the texture straight out of the tube. No pressure to use that idea, though—we'd love to see your own take."

Messages should remain optional for creators without a binding deliverable commitment.

### Automation modes

**Assist:** AI drafts; the brand reviews and sends every message.

**Approved sequences:** The brand approves a specific set of follow-up rules and message boundaries. Meravo sends eligible messages through authorized APIs.

**Exception escalation:** Negotiations, complaints, negative feedback, deliverable disputes, and unusual fulfillment situations always require human review.

A creator reply, opt-out, unresolved delivery issue, or relationship-status change must cancel inappropriate pending follow-ups.

## 6.7 Content publishing and commercial measurement

When a creator posts, Meravo should connect the published content to:

- The creator and partnership.
- The original campaign and creative hypothesis.
- The sampled product and fulfillment cost.
- Agreed fees and commissions.
- Relevant video, LIVE, and product performance.
- Sales and attributed GMV where available.
- Actual contribution economics.

**Creator campaign costs** should include samples, shipping, paid fees, affiliate commissions, other attributable charges, and paid amplification.

### Decision framework

For every creator, Meravo should distinguish:

1. **Activity:** Were they contacted, did they reply, and did they post?
2. **Efficiency:** How much did it cost to acquire and activate the creator?
3. **Commercial performance:** What attributed revenue and contribution did the partnership produce?
4. **Incrementality:** Is there credible evidence that the partnership created additional sales rather than capturing existing demand?

Meravo can then recommend whether to continue the relationship, test a new creative direction, negotiate new terms, or stop investing.

## 6.8 Creator relationship workspace

The interface should center on one record per creator, with multiple partnerships and campaigns underneath it.

Each creator detail page contains:

**Overview:** Profile, category fit, commercial performance, relationship status.

**Conversation:** Communication history, AI-suggested responses, approvals and suppression status.

**Products and samples:** Requested products, inventory checks, approvals, order references, shipments and delivery exceptions.

**Creative briefs:** Approved hypotheses, brand guidance, deliverables and historical content.

**Performance:** Posts, sales, commissions, total costs, contribution and relationship history.

**Next action:** The most valuable permissible next step for this creator.

This should feel like a focused creator CRM, not a collection of unrelated forms.

## 6.9 Data model

Extend Meravo's existing `brand_creators`, `creator_matches`, `creator_outreach_approvals`, and `creator_pipeline_events`.

Add these proposed entities:

| Entity                          | Purpose                                                  |
| ------------------------------- | -------------------------------------------------------- |
| `affiliate_campaigns`           | Product, objectives, commission terms, budget and owners |
| `creator_relationships`         | Persistent relationship across campaigns                 |
| `creator_conversations`         | Channel and authorized conversation identifiers          |
| `creator_messages`              | Message history, status, provenance and approvals        |
| `creator_offers`                | Product, commission, fee, deliverables and acceptance    |
| `sample_requests`               | TikTok-native or off-platform sample requests            |
| `sample_fulfillments`           | External order mapping, tracking and exceptions          |
| `fulfillment_connections`       | Authorized OMS and commerce-system configuration         |
| `affiliate_automation_rules`    | Brand-approved events, delays and sending constraints    |
| `creator_deliverables`          | Published content and accepted deliverable commitments   |
| `creator_performance_snapshots` | Versioned activity, financial and performance evidence   |

All records must be organization-scoped and maintain appropriate access controls.

Shipping addresses and other sensitive creator information should remain in the originating fulfillment platform wherever possible. Store only the minimum necessary identifiers and operational metadata in Meravo.

## 6.10 Rollout plan

### Release 1 — Managed affiliate operations

- Improve discovery and creator ranking.
- Generate genuinely personalized outreach.
- Introduce a shared creator CRM.
- Add approval-based outreach and follow-up queues.
- Track sample requests and shipments through manual updates or imports.
- Display a complete creator funnel.

**Success:** A brand can manage real creator relationships from discovery through content publication without relying on spreadsheets.

### Release 2 — TikTok Shop automation

Requires approved scopes and real-account acceptance testing.

- Marketplace creator search.
- Outreach eligibility and quota synchronization.
- TikTok affiliate IM integration.
- Target collaboration invitations.
- Sample application synchronization and approval.
- TikTok sample order and fulfillment status synchronization.
- Event-based messaging with explicit brand controls.

**Success:** Routine outreach and native sample administration require materially less manual work.

### Release 3 — Supply chain integration

- Shopify connection for applicable off-platform seeding.
- Inventory checks and warehouse mapping.
- Fulfillment event synchronization.
- Delivery tracking and exception alerts.
- Direct OMS or 3PL integrations based on pilot demand.
- Sample-level landed-cost accounting.

**Success:** Approved samples reach creators without duplicate fulfillment or manual re-entry.

### Release 4 — Affiliate intelligence

- Creator-level contribution analysis.
- Re-engagement recommendations.
- Creator retention and repeat-collaboration workflows.
- Experiment-linked affiliate creative briefs.
- Forecasting based on actual creator outcomes and uncertainty.

**Success:** Brands can allocate creator and sample budgets using observed economics rather than follower counts or outreach volume.

## 6.11 Key product metrics

**North-star:** Profitable, activated creator partnerships per brand per month.

**Funnel metrics:**

- Qualified creators discovered.
- Outreach-to-reply rate.
- Reply-to-accepted-collaboration rate.
- Sample approval rate.
- Sample delivered rate.
- Delivered-to-published rate.
- Time from first contact to published content.
- Cost per creator who publishes.
- Repeat-collaboration rate.
- Contribution after creator and sample costs.

**Operational guardrails:**

- Duplicate shipments: zero.
- Unapproved shipment creation: zero.
- Messages sent after opt-out: zero.
- Critical unauthorized actions: zero.
- Unresolved fulfillment exceptions surfaced promptly.

## 6.12 Definition of done

A real brand can select a creator, send an approved personal invitation, manage the response, process a legitimate sample request, trigger or synchronize fulfillment through its existing infrastructure, track delivery, send appropriate follow-ups, identify the resulting content, and evaluate the partnership's commercial outcome.

The experience should be usable without the founder manually coordinating every step.

## 2. How it fits into your existing Meravo codebase

The existing implementation gives us a useful foundation, but the gaps are specific.

Already in Meravo

`lib/creators/match.ts` already ranks creators, generates message templates and recognizes stages such as Found, Invited, Accepted, Sample Sent, Posted and Measured. `creator_outreach_approvals` also stores approved messages, while the database preserves stage-change history.

What needs to change

`app/app/[orgId]/creators/` currently asks users to send messages themselves and manually advance each creator's status. There is no integrated inbox, no live sample request synchronization, no warehouse handoff, and no event-driven follow-up engine.

The first engineering changes should be to introduce persistent creator relationships, campaign/offer records, outbound message state, sample requests, and fulfillment records. I'd retain the existing append-only approval and event-history patterns and add new background jobs in Trigger.dev for synchronization and approved follow-ups.

## 3. An especially important integration decision

TikTok-native samples should flow through TikTok Shop first—not Shopify.

TikTok's documentation confirms that an approved affiliate sample request results in a sample order in Seller Center. TikTok also exposes sample application statuses, including awaiting shipment, shipped, content pending and completed.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://partner.tiktokshop.com\&sz=32)

partner.tiktokshop.com

+2



Meravo can synchronize that order with the brand's existing fulfillment pipeline. Shopify-based seeding orders are a separate path for off-platform gifting. Shopify supports draft-order creation and fulfillment tracking, subject to the appropriate access scopes.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://shopify.dev\&sz=32)

GraphQL Admin

+1



A second important finding: TikTok's October 9 developer notice describes creator-level outreach quotas taking effect around October 15. Meravo should check actual quotas and eligibility before sending invitations—not hardcode an assumed weekly limit.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://partner.tiktokshop.com\&sz=32)

partner.tiktokshop.com



## 4. What the affiliate dashboard should actually show

## Affiliate Operations

Illustrative interface · sample data, not Meravo production metrics

Concept

Creators contacted

# 120

Samples delivered

# 34

Creators posted

# 21

Partnership pipeline

Contacted

120

Replied

62

Accepted

43

Sample delivered

34

Published content

21

Requires attention

3 approved samples awaiting shipment

Inventory and warehouse handoff required

5 creator replies to review

Personalized responses ready for approval

2 new creator videos to evaluate

Connect their performance to campaign briefs

## 5. The bigger strategic opportunity

I see this developing into two reinforcing parts of Meravo:

Creative Intelligence answers: What should brands and creators make to generate profitable sales?

Affiliate Relationship Engine answers: Who should make it, how do we build that partnership, and how do we get the product into their hands?

Together, these become much more compelling than either a standalone creator CRM or an AI creative tool.

For example, Meravo might discover that a particular type of texture demonstration consistently outperforms other videos for a skincare brand. It could then identify creators whose past work demonstrates that skill, draft individual invitations referencing those videos, manage samples through the brand's fulfillment system, follow up once delivery is confirmed, and measure whether the resulting videos outperform the original creative hypothesis.

That's the product I would aim for: Meravo doesn't just recommend creators. It helps brands turn the right creators into repeatable, profitable partnerships.