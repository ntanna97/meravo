# Meravo Build Log (the simple version)

This file tells the story of how Meravo gets built, in words a 5-year-old could follow. Claude Code adds a new entry at the top of the **Log** every time it works on the project. Newest entries go first.

---

## The big picture: Meravo is a restaurant

| Part of the app | Tool | It's like… |
|---|---|---|
| What brands see and click | Next.js on **Vercel** | The **dining room**. It's where guests sit, read the menu and place orders. |
| Login | **Supabase Auth** | The **host at the door** who checks your name before you sit down. |
| Where all the information lives | **Supabase Postgres** | The **pantry**. Every brand gets its own locked cupboard. |
| The locks on each cupboard | **Row-Level Security (RLS)** | A **lock with a name tag**. Brand A's key can never open Brand B's cupboard, even by accident. |
| Where passwords to TikTok/Shopify are kept | **Supabase Vault** | A **safe inside the pantry**. Even the cooks only open it when they need to, and they lock it again right away. |
| Photos and videos | **Supabase Storage** | The **freezer** for big stuff. |
| Finding "things like this one" | **pgvector** | A **librarian** who can find examples that look or sound alike. |
| Work that happens in the background | **Trigger.dev** | The **kitchen staff**. Guests don't see them, but they do the slow work: importing products, watching videos, crunching numbers. If someone drops a plate, they try again. |
| The smart helpers | **Claude** and **Gemini** (AI) | **Two expert chefs.** Claude is great at thinking and writing. Gemini is great at watching videos. |
| Writing down every AI request and its cost | **Langfuse** | The **receipt book**. We always know what each brand's meals cost us. |
| Counting visits and clicks | **PostHog** | A **clicker counter** at the door. |
| Telling us when something breaks | **Sentry** | The **smoke alarm**. |
| Taking payment | **Stripe** | The **cash register**. Comes later. |
| Big history for fancy math | **BigQuery** | A **giant warehouse down the road**. We only rent it much later. |
| Our code's home and history | **GitHub** | A **recipe book with every version saved**, so we can always go back. |

---

## Words we use

- **Client:** a brand the agency runs ads for. In Meravo each client is one brand with its own locked cupboard.
- **Media plan:** the month's ad budget, split by channel, with the targets. Like a shopping budget written down before going to the market.
- **Pacing:** checking whether spending is on course to match the plan by month end. Like checking the fuel gauge halfway through a trip.
- **Change set:** a list of changes to one ad account (budgets, pauses, blocked search words) that is approved as a whole. Like an order slip the manager signs.
- **Guardrail:** a limit the software won't let anyone cross, like "no budget moves more than 20% in a day".
- **Bulk import file:** a spreadsheet an ad platform can read to make many changes at once, after showing a preview.
- **Marketing mix model (MMM):** maths that looks at daily sales and every channel's spend together to work out what each channel added. Like tasting a soup and working out how much each spice did.
- **Geo test:** turning a channel off in a few regions and comparing them with similar regions where it stayed on. Like closing one of two matching restaurants for a week to see how many diners the ad really brought.
- **SKU:** one sellable product (or one size or shade of it). Like one dish on the menu.
- **Test kit:** pretend sales files in the real export format, for practising without client data. Like play money in a practice shop.
- **Attribution:** deciding which video gets credit for a sale. Like working out which critic's review brought in the extra diners.
- **Shopify Partner app:** Meravo's one official "key-card design" that every brand's store can say yes to.
- **Resend:** the service that sends and receives the brand's creator emails. Like the restaurant's delivery driver.
- **DNS records:** little settings at your domain provider that prove an email really comes from you. Like a signed delivery note.
- **Vault:** the locked safe where each brand’s TikTok access keys are encrypted.
- **Callback:** the return door TikTok uses after a brand approves access.

- **Repo (repository):** the folder that holds all our code, with its full history saved on GitHub.
- **Branch:** a copy of the recipe book where we try a new dish without messing up the real menu.
- **Pull request (PR):** asking "can we add this new dish to the real menu?" Vercel makes a **preview link** so you can taste it first.
- **Deploy:** putting the newest version in the dining room for guests.
- **Commit:** saving one page in the recipe book, with a note saying what changed.
- **Push:** sending our saved pages up to GitHub so the copy online matches ours.
- **Build:** turning our recipe into a real meal. Vercel does this every time we push. If the build fails, the old meal stays on the table.
- **Publishable key:** the pantry's street address sign. Anyone can see it. It gets you to the door, but the locks (RLS) decide what you can open.
- **Status page:** a page that checks every part of the restaurant is switched on and shows green or red lights.
- **Magic link:** a one-time door key sent to your email. Click it and you're in. No password to forget or steal.
- **Session:** the wristband you get after signing in, so the host doesn't stop you at every door.
- **Policy (RLS policy):** the rule written on a lock, like "only people on Brand A's list can open this."
- **Tenancy test (lock test):** a pretend break-in we run on purpose. It must fail to get in every single time.
- **Claim:** something a brand says its product does, like "reduces redness." It needs a source before Meravo will use it.
- **Audit history (the diary):** a list of every change, with who and when. You can only add to it, never rub anything out.
- **Task (job):** one recipe the kitchen knows how to cook, like "import these products." You send it an order, and it cooks in the background.
- **Development environment:** a practice kitchen on Neil's laptop. It only works while its Terminal window is open. The real kitchen (production) lives in the cloud.
- **Deploy pipeline:** the conveyor belt that carries new code from GitHub to the live website and kitchen, automatically, every time we merge.
- **Kitchen key (worker login):** the kitchen's own pantry key. It works for one brand per job and never has master powers.
- **CSV:** a plain spreadsheet file that almost every shop can export, like Shopify's product export.
- **All-or-nothing:** if anything goes wrong halfway, nothing is saved. You never end up with half an import.
- **Brand memory:** what Meravo knows about a brand's voice and rules. The AI reads it before every suggestion.
- **AI doorway:** the one door every AI request must walk through. It checks the budget, checks the answer and writes the receipt.
- **Receipt book (cost ledger + Langfuse):** a record of every AI request, which brand it was for, and what it cost.
- **Token:** the tiny pieces of words that AI companies charge for. Roughly 4 letters each.
- **Apify:** a service that collects public information from websites for us. We use it for public TikTok videos.
- **Engagement rate:** how many people liked, commented, shared or saved, divided by how many watched. Higher means people cared more.
- **Label (tag):** a sticker the AI puts on a video, like "before/after" or "question hook," so we can group and count videos.
- **Hook:** the first second or two of a video, the part that stops people from scrolling.
- **Lift:** how much better a group of videos does than the library's usual video. A lift of 2× means twice as good.
- **Reviewer / expert review:** a person the brand trusts, like an esthetician, who checks the AI's labels. Their answer beats the AI's.
- **Rubric:** the cheat sheet that explains what each label means, so every reviewer judges the same way. It has a version number.
- **Hypothesis (creative idea to test):** a guess we can prove right or wrong, like "videos that show the cream's texture will get more likes than talking-head reviews."
- **Control:** the "normal" version we compare a new idea against, so we know if the new idea really won.
- **Safety check (guard):** rules written in code that block risky ideas. The AI can't talk its way past them.
- **A/B test:** showing two versions (A and B) to similar people at the same time, to see which one really does better.
- **Locked plan / fingerprint:** once approved, the test's rules can't change. The fingerprint is a code that would change if anyone tried, so we'd notice.
- **Inconclusive:** the test couldn't tell which version is better. That's an honest answer, not a failure.
- **Partitioned by month:** a big table split into one drawer per month, so it stays fast and tidy as it grows.
- **Likely range:** the span where the real number probably sits. A narrow range means we're more sure.
- **Shortlist:** a short, ranked list of creators picked for one idea, each with the reasons why.
- **Pipeline (stages):** the steps a creator goes through, from "Found" to "Posted" to "Measured," like a parcel tracker.
- **Profit after all costs (contribution):** sales minus refunds, fees, product costs and ad spend. What's really left.
- **ROAS (return on ad spend):** sales divided by ad spend. 3× means $3 of sales for every $1 on ads.
- **Transcript / spoken script:** the words said out loud in a video, written down.
- **Migration:** a saved instruction for changing the pantry shelves, such as adding a new shelf. We never move shelves by hand.
- **Environment variable / `.env.local`:** a secret note with keys and passwords. It stays on your computer and in the tools' settings, **never** on GitHub.
- **API:** a service window where one restaurant can politely ask another for ingredients, like TikTok handing us order data.
- **OAuth:** the brand saying "yes, Meravo may use my TikTok/Shopify window." It gives us a key without ever telling us their password.
- **Tenant / org:** one brand, meaning one customer with its own cupboard.
- **Webhook:** a doorbell another service rings when something happens, such as "new order!"
- **Queue:** the line of tickets waiting for the kitchen.
- **GMV per 1,000 views:** how many dollars of sales a video makes for every 1,000 people who watch it. The fairest way to compare a small video with a viral one.
- **Weekly brief:** a one-page filming plan: the idea, hook lines to try, the shots to film and the creator to hire.
- **Anonymous sign-in:** a guest pass. The demo visitor gets in without an email or password, but only to the demo brand.
- **Demo brand:** a pretend brand filled with sample numbers, for showing Meravo to people. Nothing in it is real.
- **Teardown:** taking a video apart second by second to see exactly what makes it work.
- **Still frame:** one picture taken from a moment in a video, like pausing it and taking a photo.
- **Gemini:** Google's AI that can watch videos. Claude reads and writes; Gemini watches.
- **Invite-only:** only people Neil has said yes to can use Meravo for real.
- **MER (marketing efficiency ratio):** all store sales divided by all ad spend. 5× means $5 of sales for every $1 on ads, counting sales ads didn't cause too.
- **Marginal ROAS:** what the next dollar of ad spend brings back, not the average. When it drops below break-even, that channel is full.
- **Daily pull (sync):** Meravo fetching a connected platform's reports by itself every morning, like a newspaper delivered to the door.
- **Developer app review:** each ad platform checks Meravo's app before letting brands connect it, like a landlord checking references before handing over keys.
- **Ad account checks:** the new name for the 49 skills in the menu (under Measure).
- **Skill:** one specialist check Meravo runs on a brand's ad data, like "find wasted spend". Each one ends with what to do and how much money it's worth.
- **Data feed:** one report a skill reads, like "Google Ads search terms". It can be the sample or the brand's own uploaded export.
- **Synthetic sample:** a pretend ad account with problems hidden in it on purpose, so we can check the skills find them.
- **Negative keyword:** a word you tell Google never to show your ads for, like "jobs" for a skincare brand.
- **Service-role key:** the master key to every cupboard. Only used to build shelves, never for everyday cooking.

---

- **Sales per 1,000 views**: how much a video sold for every 1,000 people who watched it. Meravo's main score for a video, shown with a yellow stripe.
- **Weekly loop**: the four steps Meravo runs every week: brief, creators, sales, test.

## Log

### 2026-11-12 — Meravo can now run an agency's clients, with a lock on every change
**What we did:** Meravo got four new pages for running a client's ads: Onboarding (what a new client still needs), Media plan (the month's budget by channel), Changes (every change to an ad account is proposed, approved by an owner, then downloaded as a file for the ad platform) and Client report (a weekly report with a private link). The first page after login now lists every client, most urgent first.
**Why:** Neil is starting a paid media agency. One person needs to see all clients at once, and no change should reach a client's ad account without a recorded yes.
**It's like…:** A restaurant group's head office. One board shows every branch. No branch changes its menu until the manager signs the order slip, and the slip is kept forever.
**How Neil can check it worked:** Open the preview link on the pull request, sign in, and look at the first page: it says "Your clients". Open a test brand and click "Media plan" and "Changes" in the menu under "Run the account".
**Anything scary or important?** Meravo still doesn't touch any ad account: it makes a file and a person imports it. Neil must paste one database recipe (`supabase/migrations/20261112000000_agency_os.sql`) and run lock test 044 in the Supabase SQL Editor before anything can be saved. The file column names for Google, Meta and TikTok imports haven't been tried on a real account yet; each platform shows a preview before it changes anything. Two parts of the plan are not built: Meravo making the changes itself (needs each platform's permission) and a read-only login for clients (they get a report link for now). No costs. No secrets.
**Next step:** Apply to Google and Meta for access, then try the whole flow on the first real client.

### 2026-11-09 — The homepage shows Meravo's own work instead of borrowed decorations
**What we did:** The scrolling strip of company names is now a ranking of video styles by sales per 1,000 views. The five on/off switches are now five little records Meravo really keeps: a removed claim, a named approval, a locked test, a decision log and the order columns it reads. The giant "meravo" word in the footer is now the four-day weekly loop.
**Why:** The strip, the giant footer word and the decorative switches show up on lots of AI-built websites. Meravo's own material says more about what it does.
**It's like…:** Taking down stock photos in the restaurant window and putting up the real menu and a photo of today's dishes.
**How Neil can check it worked:** Open https://meravo.vercel.app and scroll. After "Ranked by views/sales" comes a plum "Sales per 1,000 views" list, then "Ready for legal review" shows five cards, and the footer starts with four coloured days.
**Anything scary or important?** Nothing scary. The numbers are sample numbers and the page says so. No data, costs or secrets.
**Next step:** Neil clicks through the demo brand and tells Claude which screens still feel generic.

### 2026-11-09 — Today shows the weekly loop, and Meravo's own number looks the same everywhere
**What we did:** Today now opens with the same four-step week as the homepage (Monday the brief, Tuesday creators, Thursday sales, Monday again a test) and shows where each product is in it. "Sales per 1,000 views" is now always drawn the same way: the number on a yellow highlighter stripe, then "per 1,000 views". Videos now show as small tall phone shapes in the content library, the skincare tracker and weekly briefs.
**Why:** These are things only Meravo shows. Using them everywhere makes the app recognisably Meravo, not any analytics tool.
**It's like…:** A restaurant's signature dish, served on the same plate every time, so you know whose kitchen it came from.
**How Neil can check it worked:** Open the demo brand's Today page: the four coloured days sit at the top with products underneath. Open Weekly briefs: every "per 1,000 views" number has the yellow stripe. Open Content library: each video has a phone-shaped picture.
**Anything scary or important?** Nothing scary. No new tables, no costs, no secrets.
**Next step:** Replace the homepage's logo strip, giant footer word and decorative switches with Meravo's own material.

### 2026-11-09 — Numbers are big type, statuses are coloured words
**What we did:** Rows of little number boxes became one line of big numbers. Pill-shaped tags ("Urgent", "Sample data") became a coloured word with a dot. Numbers in tables line up on the right. The long grey paragraph at the top of each page became one line saying what that page found today, with "How this works" tucked under it when it matters.
**Why:** Boxes, pills and long intros are what make an app look machine-made. Plain big numbers and short sentences read faster.
**It's like…:** A menu that lists "Soup — $6" instead of putting every dish in its own little frame with a paragraph about the chef.
**How Neil can check it worked:** Open the demo brand's Economics page: the top shows big numbers on one line, no boxes. Open Creators: the line under the title says how many things need you.
**Anything scary or important?** Nothing scary. Only words and looks changed; no data, costs or secrets.
**Next step:** Show sales per 1,000 views the same way everywhere, show videos as phone shapes, and put the weekly loop on Today.

### 2026-11-09 — Every screen now sits in one calm frame
**What we did:** The menu and the top bar are now one soft tinted frame, and the work sits on a plain white sheet inside it. The thin grey outlines around every block are gone: blocks are now a slightly darker shade of the page instead. Titles use the homepage's bold, tight lettering, and the homepage's butter yellow marks where you are.
**Why:** The workspace looked like any analytics tool. Now it looks like the same product as the homepage.
**It's like…:** Swapping a dining room full of wire baskets for one tablecloth with plates on it. Same food, but it looks like one restaurant.
**How Neil can check it worked:** Open the demo brand. The menu on the left and the bar on top share one colour, the page is a white sheet, the page you're on has a small yellow dot, and the blocks have no outlines.
**Anything scary or important?** Nothing scary. Only looks changed; no data, costs or secrets.
**Next step:** Show numbers as big type and statuses as coloured words instead of tiles and pill tags.

### 2026-11-08 — Tidied the whole app so it's easier to follow
**What we did:** We checked every page and fixed what got in the way. Today stops shouting about old briefs and shows the same brief only once. Every file now goes in one place, "Your data", which also knows the 28 ad reports. The ad checks now use the TikTok numbers and Brand memory Meravo already has. The menu follows a customer's path: Start here, Find what sells, Make content, Creators, Measure.
**Why:** Brands had five places to upload, sales totals that didn't seem to match, and empty pages. That costs trust and time.
**It's like…:** Tidying a restaurant so guests walk in, sit, order and pay in one easy line. Before, there were five front doors and a menu in three languages.
**How Neil can check it worked:** Open a brand. The menu starts with Today, Your data, Connections. Click Your data and scroll down to "Ad reports for the skills". Click "Ad account checks" under Measure: the first row is "Start here".
**Anything scary or important?** Neil needs to paste one new demo recipe (`supabase/migrations/20261108010000_demo_seed_formats.sql`), then click "Reset demo" in the demo brand. That makes the sample videos more varied and brings the demo's dates up to this week. No costs. No secrets.
**Next step:** Apply to Google so the ad checks can fetch reports on their own.

### 2026-11-08 — One Connections page for every place your data comes from
**What we did:** The Connections page now shows every source of a brand's data. Google (Ads and Analytics together), Meta, LinkedIn and Reddit each have a Connect button. After a brand connects, Meravo fetches their reports every morning and the skills use those numbers instead of the sample. Everything without a sign-in (plans, website, competitors, AI answers, brand inputs) has its own card that says how to add it.
**Why:** Brands shouldn't have to download and upload reports every week. One click, then the data arrives on its own.
**It's like…:** Giving the restaurant a standing order with each supplier. Before, someone had to drive to the market for every meal. Now the vegetables arrive at the back door every morning.
**How Neil can check it worked:** Open a brand, then click Connections. You'll see four new cards under "Ad platforms", each saying "Waiting for approval". At the bottom you'll see six cards for the data you upload.
**Anything scary or important?** Every connection is switched off until that company approves Meravo's app. Google, Meta, LinkedIn and Reddit each review apps, and that takes days to weeks. The step-by-step guides are in `docs/integrations/` (google.md, meta.md, linkedin.md, reddit.md). Access is read only: Meravo can't change bids, budgets or ads. Login keys are locked in Vault. Neil needs to paste one database recipe and run lock test 043 before merging. Reddit's report names need one last check once Reddit gives access.
**Next step:** Apply to Google first (one approval unlocks 11 of the reports), using docs/integrations/google.md.

### 2026-11-07 — All 49 skills now work, each with its own data and charts
**What we did:** Every one of the 49 skills Neil added now runs inside Meravo. Each reads the reports it needs (28 kinds, from Google and Meta ads to AI answers and website pages), finds what to fix, shows charts and the money involved, and gives downloads you can upload to the ad platforms. A Data feeds page shows every report, its exact columns, a sample file, and an upload button.
**Why:** Brands want answers like "you waste $3,850 a month on these searches", not raw numbers. Until the real accounts are connected, every skill runs on a pretend account with problems hidden in it on purpose, and a test proves each skill finds them.
**It's like…:** A kitchen with 49 specialist chefs. Today they cook with practice ingredients; when a brand brings its own groceries (its export files), they cook with those instead, using the same recipes.
**How Neil can check it worked:** Open a brand, click "All skills" in the menu and open any skill, for example "Channel mix optimizer" or "AI visibility audit". Then open "Data feeds" and click "Download the sample" on any feed.
**Anything scary or important?** No running cost: it's all plain maths, no AI. Neil needs to paste one database recipe (`supabase/migrations/20261107000000_skill_datasets.sql`) into the Supabase SQL Editor before uploads can be saved; until then everything runs on the sample. Ten skills are mostly writing (emails, content, personas, SEO pages): they build drafts only from the brand's own inputs and say so; better wording waits for the AI step.
**Next step:** Neil pastes the database recipe, runs lock test 042 and merges; then we connect the first real ad account.

### 2026-11-07 — Checked every page one by one and fixed the odd ones out
**What we did:** We opened every page of the demo brand and looked at each one. Black buttons are now plum, file pickers are quiet pills, the creator numbers lost their little icons, the sales chart uses soft plum bars instead of green, and the demo notice keeps its button on one line.
**Why:** The first pass changed the shared look; a few pages still had leftovers from the old design.
**It's like…:** walking through every room after repainting and touching up the corners the roller missed.
**How Neil can check it worked:** Open the demo brand, go to Products or Brand memory, and check the save button is plum and rounded.
**Anything scary or important?** Nothing scary. Only the look changed.
**Next step:** Tell Claude about any page that still looks off.

### 2026-11-07 — Meravo got a cleaner, calmer look on every page
**What we did:** We redesigned the workspace, login, error pages, share pages and the model lab. It now uses one typeface (Bricolage Grotesque) and a soft plum colour scheme. We took out the little decorations that make a site look machine-made: tiny all-caps labels above headings, emoji and tick symbols used as icons, numbered "01 / 02" steps and arrows tacked onto links.
**Why:** The old look mixed two fancy fonts and lots of ornaments, so it read like a template. Brands should notice their numbers, not the decoration.
**It's like…:** repainting the restaurant and taking the clutter off the tables, so diners notice the food.
**How Neil can check it worked:** Open https://meravo.vercel.app/login and click "Try the demo brand". The Today page should have the brand switcher at the top right and a setup list on the right side.
**Anything scary or important?** Nothing scary. No database changes. Only the look and the wording changed.
**Next step:** Click through the demo brand and tell Claude about any screen that still looks off.

### 2026-11-06 — A "Brand view": what a brand would see once its data is plugged in
**What we did:** Added a new first tab to the lab, "Brand view". It shows a pretend brand the way a real customer would see Meravo:
- three actions for the week (where to move money, what to test, what data to connect)
- a channel table showing how sure we are about each number, and whether a test, the brand's own data, or similar brands back it up
- a budget slider with response curves
- a "next best test" card with a button that runs the test and shows how much it tightened the numbers
- a view of how sales split across Shopify, Amazon and TikTok Shop
- data health, showing what each missing connection costs in accuracy
- a "what changed this week" breakdown
- a "can you trust this?" panel

**Why:** The other tabs grade the maths against a hidden answer key. A real brand has no answer key, so this tab shows what the product looks like without one.

**It's like…:** The other tabs are the driving examiner's clipboard. This one is the car's dashboard.

**How Neil can check it worked:** Open https://meravo.vercel.app/lab. It opens on Brand view, or use the "Open the model lab" button on the admin page.
1. Click "Connect" on Inventory and pricing, and watch the numbers refit.
2. Click "Run this test" and see the result card show the range getting narrower.
3. Drag the budget slider.
4. Pick Velvetroot from the brand menu. It has only 90 days of data, so tests are locked.

**Anything scary or important?** Nothing scary. It's the same stand-alone page with made-up data. The "Connect" buttons are pretend: they switch on data the simulation already has. The test is replayed on a past 4-week window so the result shows straight away, and the page says so.

**Next step:** Decide with Lucus and Rishi which of these screens matter most to a real customer, then wire the first real data source into them.

### 2026-11-05 — The maths lab gets a much tougher exam, and a link in your admin page
**What we did:** Made the pretend world harder (budgets that chase sales, creators that ride demand swings, surprise competitors, three shops, tired ads, stockouts, price changes, missing tracking days). Ran 1,000 pretend brands through it. Added a planner that picks which regional test to run next. Fixed the "how sure are we" ranges so they're honest. Then had a separate reviewer check the work, and fixed what it found. Added an "Open the model lab" button to the Account approvals page.
**Why:** A maths that only works in an easy world is no good. We need to know how wrong it gets on messy, real-looking brands, and what fixes it.
**It's like…:** Moving driving lessons from an empty car park onto a busy road in the rain, and having a second examiner check the marking.
**How Neil can check it worked:** Open https://meravo.vercel.app/admin/access and click "Open the model lab". Then click "Benchmark" and scroll: you should see "1,000 brands, clean world vs. harsh world", "Test planner", "Making the ranges honest" and "Independent audit".
**Anything scary or important?** The reviewer found that our earlier "priors" (hints borrowed from similar brands) secretly used each brand's own answers, which made results look better than they were. That's fixed now, and the honest numbers are worse: priors still help a lot, but they hide wasted channels, so tests are needed to catch those. The lab page still uses only made-up data and touches nothing else. The admin button only shows for admins.
**Next step:** Finish the second round of the slow Bayesian engine with the honest priors, then start connecting a real brand's data.

### 2026-11-05 — A practice lab for Meravo's new "what really drove sales" maths
**What we did:** Added a new page at /lab. It makes up a pretend brand's sales, hides the true effect of every channel (ads, creators, email, TV), and lets the maths try to find it. You can upload your own CSV, change the data by hand, and run pretend regional tests that teach the maths the right answer.
**Why:** Meravo is becoming a tool that measures every channel at once, like Fospha. Before plugging in real accounts, we need to see where the maths works and where it gets fooled.
**It's like…:** A flight simulator. Pilots practise crashes in a fake cockpit before they fly real passengers.
**How Neil can check it worked:** Open https://meravo.vercel.app/lab. The dashboard fills in by itself. Click "Model lab" and press "Generate data and fit", then open "Experiments" and press "Run test".
**Anything scary or important?** Nothing scary. It is one stand-alone page with only made-up data. It does not touch the login, the pantry (database) or the kitchen (background jobs), and it costs nothing to run. Anyone with the link can open it.
**Next step:** Rebuild the maths properly in the kitchen (a Python job) so it can run on a real brand's connected data.

### 2026-11-04 — A new front window that shows which video really sold
**What we did:** Rebuilt the homepage. Each part of the page is now one day of a brand's week, in its own big block of colour: Monday's brief, the creators, the sales, the test. A giant switch lets visitors flip three sample creator videos from "ranked by views" to "ranked by sales", and the order turns upside down. We also added safety switches that explain what Meravo blocks, eight common questions, and a closing box that opens the demo brand.
**Why:** The old page looked like many other software pages. Meravo's special trick is knowing which video actually sold, so the page now shows that trick instead of just saying it.
**It's like…:** Swapping a plain shop window for one where you can press a button and watch the "most popular" dish turn out to be the one nobody ordered.
**How Neil can check it worked:** Open https://meravo.vercel.app, scroll to "Ranked by views", and click "Sales". The yellow block turns pink and the list flips. Try it on your phone too.
**Anything scary or important?** Only the homepage changed. The sign-in page, the workspace, the pantry and the kitchen are untouched. The creators and numbers on the page are samples and say so. The new lettering (Bricolage Grotesque) is free to use; its licence is saved in `app/fonts/`.
**Next step:** Swap the sample creator stills for real ones once a pilot brand gives permission.

### 2026-11-02 — One page for all your uploads, and Meravo fills in the blanks
**What we did:** A new "Upload your data" page (in the menu, and the button at the top right). You drop every export at once. Meravo works out what each file is from its column names, reads the Amazon report's dates from the file name (or uses the last 30 days), reads unit costs from Shopify's product export, and imports everything in the right order. A checklist shows what's still missing.
**Why:** Before, a brand had to know which of four pages each file belonged on, and type in dates and costs by hand. Now nothing has to be typed.
**It's like…:** Tipping all your shopping bags onto the counter and the kitchen puts each thing in the right cupboard, fridge first.
**How Neil can check it worked:** Open a test brand → Upload your data → drop all the Solenne Skin CSVs at once. Each file gets a card saying what it is, then click "Import". Every card should end with "Imported ✓".
**Anything scary or important?** Nothing scary. No database changes and nothing costs money. Amazon reports don't contain their own dates, so if the file name has none Meravo assumes the last 30 days and says so on the card (you can change it).
**Next step:** Run the paid part of the test: verify claims, then write listings for the top 3.

### 2026-11-02 — Fixed four problems found by testing with a pretend brand
**What we did:** We tested Meravo end to end with a made-up skincare brand ("Solenne Skin (test)") and fixed what broke. Growth now compares Amazon with Amazon (not Amazon + website vs Amazon only). Website sales are counted over the days the file really covers, not whole months. Uploads try again by themselves when the storage is slow. The import page now separates "skipped" rows from rows that were added with a note.
**Why:** The SKU ranking showed a falling product (down 25–30%) as only down 9%, and website sales looked about a quarter smaller than they were. One slow moment at Supabase also made a good upload fail.
**It's like…:** Comparing this October's sales with last October's, not with a month that had an extra shop open. And if the fridge door sticks, you push it again instead of giving up on dinner.
**How Neil can check it worked:** Open Solenne Skin (test) → SKU priority. Mineral SPF should now say "Slowing: down about 25% on the previous Amazon report". Then re-upload the Shopify file (SKU priority → Website sales) and Vitamin C should show about 48 units a month instead of about 36.
**Anything scary or important?** Nothing scary. No database changes and nothing costs money. Website sales uploaded before today keep the old whole-month dates until the file is uploaded again.
**Next step:** Put all the uploads on one page that recognises each file by itself.

### 2026-10-26 — One button writes the TikTok listings for your top 3 products
**What we did:** The "port these 3 first" box on SKU priority now shows where each product's TikTok Shop listing stands (none, writing, ready, approved). One button writes listings for all three, or only for the ones still missing.
**Why:** The pitch promises listings for the whole first launch, not one product at a time. The button skips anything already being written, ready or approved, so it never pays twice.
**It's like…:** Instead of asking the chef for each new dish's menu card one by one, you hand over the three new dishes and get all three cards back to check.
**How Neil can check it worked:** Open a test brand → SKU priority. Each of the top 3 cards has a "TikTok Shop listing" line at the bottom, and there's a "Write TikTok Shop listings for all 3" button. (Don't click it until the paid test run: it costs about $0.03 per product.)
**Anything scary or important?** Uses AI (about $0.03 each), inside the brand's monthly AI budget. Only verified claims are used, every listing gets the same safety check, and Meravo still never publishes: you approve, then copy into Seller Center.
**Next step:** The free audit: a version a brand can get before paying.

### 2026-10-25 — Meravo tells a brand which products to bring to TikTok Shop first
**What we did:** A new "SKU priority" page reads a brand's Amazon sales report and its Shopify orders. It ranks every product by how well it sells, its margin after TikTok Shop fees, whether it's growing, and whether its claims and facts are ready, and shows the reasons. The top three become the recommended first launch.
**Why:** This is the first job in the new pitch narrative: "port these SKUs first, and here's why". It also gets brands to connect their Amazon and website sales, which the later features need.
**It's like…:** Before opening a new restaurant branch, you look at which dishes already sell best and make the most money at the old branches, and put those on the new menu first.
**How Neil can check it worked:** Open a test brand → "SKU priority" in the menu. Download the Amazon and Shopify test files from the test checklist, upload them, and see the ranked list and the "port these 3 first" box.
**Anything scary or important?** No AI and no cost. Shopify order files contain shoppers' details, so only the product, date, quantity, price and status columns are read and the file is never stored.
**Next step:** Draft the TikTok listings for the top three in one go, and build the free audit.

### 2026-10-23 — You can now add a second brand
**What we did:** The brand list page now has a "+ Create another brand" box under "Your brands".
**Why:** The create box only showed for people with no brands yet, so Neil couldn't add a test brand.
**It's like…:** The restaurant only had a "open your first branch" sign; now there's a door to open another one.
**How Neil can check it worked:** Log in, go to the brand list, click "+ Create another brand", type a name and press Create.
**Anything scary or important?** Nothing scary.
**Next step:** Create the test brand and start the test checklist.

### 2026-10-22 — A checklist that shows which parts of Meravo really work
**What we did:** We made an admin-only "Test checklist" page that lists every Meravo step and turns green when the database shows it worked, or red with the reason when it failed. We also made a "test kit": files that look exactly like TikTok Shop and TikTok Ads exports, using a brand's real public videos with made-up sales.
**Why:** We have no client data yet, but we need to prove every step works with real services before showing Meravo to brands.
**It's like…:** A practice night at the restaurant: real ovens and real cooks, but the customers are friends with pretend money.
**How Neil can check it worked:** Open a brand's Today page → "Admin: test checklist and test kit". Download a test file and upload it on the page it names; the matching row turns green.
**Anything scary or important?** Testing now spends real money, capped at $25 in total with spending limits in Trigger.dev. The test files' sales are fake and every file name starts with TEST.
**Next step:** Work through the checklist top to bottom and fix whatever turns red.

### 2026-10-21 — Meravo checks its own guesses against a brand's real sales
**What we did:** Approved ideas and briefs now show a "Prediction check" once creators have posted videos for them. It looks like "predicted 1.4× → actually 1.5× your average ✓". The Weekly briefs page has a report card: "the score called it right for 7 of 9 ideas", plus its biggest misses.
**Why:** A brand will only trust the score if they see it work on their own sales. This shows them, honestly, including when it's wrong.
**It's like…:** A weather forecaster who pins up last week's forecasts next to what the weather actually did.
**How Neil can check it worked:** Approve an idea, record a creator's posted video link for it, then upload a TikTok Shop video export that includes that video. The idea shows the prediction check, and the report card appears on Weekly briefs.
**Anything scary or important?** No cost (plain maths). It only uses the score an idea got when it was written, so it can't cheat with hindsight. It waits until an idea's videos have at least 10,000 views.
**Next step:** Use the hits and misses to tune the score automatically.

### 2026-10-21 — The AI now aims for ideas that sell
**What we did:** Before Claude writes ideas or weekly briefs, Meravo now shows it the style combinations that score best for selling, and the styles that score badly. Every new idea saves its "Will this sell?" score. Ideas and briefs are shown best first, and the Today page asks you to decide on the strongest one first.
**Why:** Before, the score only graded ideas after they were written. Now it guides the writing, so the first idea you see is the one most likely to make money.
**It's like…:** Telling the chef "spicy dishes sell best here" before they plan tomorrow's specials, instead of only after.
**How Neil can check it worked:** Write fresh creative ideas for a product that has sales data. The ideas appear best-scoring first, and the Today page shows "predicted 1.4× average" next to them.
**Anything scary or important?** No new cost worth counting (a slightly longer message to Claude). Scores still only use strong evidence, so a brand without sales data gets the same ideas as before.
**Next step:** Show brands, after a test or a creator post, how close the score's prediction was, so trust is earned in front of them.

### 2026-10-21 — Top content shows which trending videos are likely to sell
**What we did:** Every video on the Top content page now has a "Likely to sell: 1.3×" tag when Meravo knows enough about its style. A new "Likely to sell first" button puts the videos with the best sales styles at the top, instead of just the most viewed.
**Why:** A video with 10 million views can still sell nothing. Brands should copy the styles that sell, not just the ones that get watched.
**It's like…:** Looking at the busiest restaurants in town, but sorting them by how much money they make, not by how long the queue is.
**How Neil can check it worked:** Open Top content and click "Likely to sell first". Click a green tag to see why it scored that way. Videos without enough evidence show no tag.
**Anything scary or important?** No cost (plain maths). The score comes from the video's style, not from that video's own sales, which we usually can't see.
**Next step:** Use the score inside Meravo's AI briefs so it aims for the styles most likely to sell.

### 2026-10-21 — Every idea and brief gets a "Will this sell?" score
**What we did:** Each creative idea and weekly brief now shows a score like "Predicted 1.4× your average". Click it to see why: which hook, format or demo helped or hurt, and how many videos that's based on. The Skincare sales page also shows the score's track record: how often it guessed right on videos it hadn't seen.
**Why:** Brands want to know which idea to film first. This turns everything Meravo has learned about what sells into one simple number, and proves whether that number can be trusted.
**It's like…:** A chef rating new dishes from what sold before. "Spicy dishes sell 40% more here, soups sell less." Then we keep score of how often the chef's guesses come true.
**How Neil can check it worked:** Open a product → "Creative ideas to test" or the Weekly briefs page. Each idea has a "Will this sell?" line. It says "Not enough sales data" until a brand has uploaded sales or the skincare tracker has data.
**Anything scary or important?** No cost: it's plain maths, no AI. The first version adds up each style's effect separately, so it can't yet spot two styles that work especially well together. It's a guide, not a promise; tests still decide.
**Next step:** Show the score on Top content videos too, so brands can see which trending videos are likely to sell, not just get views.

### 2026-10-21 — Meravo learns which video styles sell skincare
**What we did:** Every video that helped make a sales jump now gets labels: its hook, format, who made it, how long it is and how big the creator is. The "Skincare sales" page has a new "What sells in skincare" box showing which styles sell the most units per 1,000 views. Skincare brands' weekly briefs now use these results as extra evidence.
**Why:** Likes don't pay the bills. This tells brands which kinds of videos actually sell, measured across the whole skincare market, not just their own shop.
**It's like…:** After counting which critics brought in diners, we notice the ones who show a "before and after" photo bring in twice as many people. So we tell our cooks to ask for that.
**How Neil can check it worked:** Open "Skincare sales". For now it says "Not enough yet". Once the tracker has run for a few weeks, the boxes fill in, and rows with only a few videos say "early signal".
**Anything scary or important?** The labels come from AI reading captions and spoken words, not from watching the video, so they can be wrong. It costs about 0.2 cents per video and comes out of the tracker's $15 a month. Nothing runs until the tracker is switched on.
**Next step:** Turn these patterns into a simple "will this sell?" score for a brand's own video ideas.

### 2026-10-21 — Meravo works out which videos made a product's sales jump
**What we did:** After each daily sales count, Meravo looks at any product whose sales suddenly jumped. It searches TikTok for recent videos about that product and keeps only the ones that link to it. Then it splits the extra sales between the videos posted in the 3 days before, giving bigger shares to videos with more views. The "Skincare sales" page now has "Videos that moved the most units", and each jump on a product page lists its videos.
**Why:** This is what nobody else shows: which videos actually sold, not just which got likes. Over time it becomes our own list of "videos that sell", the start of a sales score.
**It's like…:** A dish suddenly sells 5× more on Tuesday. We check which food critics posted about that exact dish on Saturday to Tuesday, and give the most credit to the one most people read.
**How Neil can check it worked:** Open "Skincare sales". Once the tracker has a few days of history and a jump happens, the "Videos that moved the most units" table fills in. Click a product to see "~X units" next to each video under its jumps.
**Anything scary or important?** It only runs when the tracker is on (SALES_TRACKER_ENABLED). Each search costs about 30 cents, at most once a day. The monthly cap for the tracker went from $5 to $15 and now covers counting and matching together. The numbers are estimates: ads and LIVEs are invisible to us, so some jumps stay unexplained.
**Next step:** Use these "videos that sold" to find which hooks and styles sell best in skincare.

### 2026-10-21 — Meravo starts counting skincare sales on TikTok Shop every day
**What we did:** We built a daily tracker that reads the public "sold" number on the top ~600 skincare products on TikTok Shop. It works out how many units each sold per day, and spots the days when sales suddenly jumped. A new "Skincare sales" page shows the top sellers, their last 4 weeks, and the biggest jumps.
**Why:** We need to know which videos actually sell, not just which get likes, and we can't wait for clients' data. This builds our own sales history, starting now.
**It's like…:** Counting how many of each dish every restaurant in town sold each day. When one dish suddenly sells 5× more, we go and look at what happened right before.
**How Neil can check it worked:** Open a brand → "Skincare sales" in the sidebar. It says "Not yet" until the tracker is switched on (see below). After two days it shows units per day.
**Anything scary or important?** It's off until Neil sets SALES_TRACKER_ENABLED to true in Trigger.dev. It then costs about 25 cents a day, with a $5 monthly cap. It reads public TikTok Shop pages through Apify, which TikTok doesn't officially allow, and it's estimates, not shop reports.
**Next step:** Match each sales jump to the videos posted just before it.

### 2026-10-21 — Send an approved brief to a creator or agency with one link
**What we did:** An approved brief now has a "Share it" box. It makes a private link, for the creator version or the agency version, that opens without logging in. You can see how often it was opened and turn it off any time. Each brief also has a "Download PDF" button.
**Why:** Creators and agencies don't have Meravo logins, but they need the brief.
**It's like…:** Handing the cook a printed recipe card instead of inviting them into the kitchen's office.
**How Neil can check it worked:** Approve a brief, click "Make a share link", copy the link and open it in a private browser window. Then click "Turn off" and reload: it should say the link isn't working.
**Anything scary or important?** Anyone who has the link can read that brief until it's turned off, expires (30 days) or the brief is rejected. The agency version shows other creators' frames with credits, so share it only with people you work with. Nothing costs money.
**Next step:** Walk through the whole journey (top content → breakdown → compare → brief → share) on a real test brand.

### 2026-10-21 — Turn the videos you studied into a brief
**What we did:** On the compare page (or any single breakdown) there's now a "Write a brief" button. Pick the product, and Meravo writes one brief modelled on those videos: three opening lines, a shot list timed to the second, do's and don'ts, and what the creator may say about the product. Each brief has two buttons: "For a creator" (simple) and "For an agency" (with the reference frames, credits and why it works).
**Why:** Studying great videos only helps if it turns into clear instructions someone can film from.
**It's like…:** After tasting the best dishes in town, the head chef writes a recipe card for the cooks: what to make, in what order, and how to make it your own.
**How Neil can check it worked:** Open Briefs and look for the new "Briefs from videos you studied" section. Writing a real one costs about 4 cents, so it's best tested once the kitchen keys are in.
**Anything scary or important?** Only verified product claims can be used. The safety check blocks medical wording and made-up numbers, and flags lines copied word for word from someone else's video. A person must approve a brief before it can be shared.
**Next step:** Share an approved brief with a private link and a PDF.

### 2026-10-20 — Pick any video, break it down, and compare up to 4 side by side
**What we did:** Every video on Top content (and every kept top ad, and every library video) now has a "Break this down" button. You can also tick up to 4 and break them down together. A new Compare page puts 2–4 breakdowns next to each other, lined up by the first 3 seconds, the middle and the ending, and highlights where they differ.
**Why:** So a brand can study exactly the videos it admires, not only the ones Meravo picks, and see what the winners have in common.
**It's like…:** Laying four winning recipes side by side on the kitchen counter to spot the ingredient they all share.
**How Neil can check it worked:** Open Creative teardown and click "Compare side by side" (it needs at least 2 finished breakdowns). On Top content, each video shows "Pick" and "Break this down" (they cost money, so don't press them yet).
**Anything scary or important?** Each breakdown costs about 10 cents from the brand's AI budget. Your own picks never change the "what your best sellers do" findings or the weekly briefs.
**Next step:** Turn 1–4 breakdowns into a brief, with a button for creators and one for agencies.

### 2026-10-20 — A "Top content" page shows what's winning on TikTok right now
**What we did:** A new page called Top content shows the most-viewed recent TikTok videos in the brand's category, the top videos across TikTok this week, and TikTok's own top ads. When an owner switches it on, it refreshes by itself every Monday.
**Why:** Brands should start from proof of what's working, not a blank page. Next, they'll be able to break any of these videos down frame by frame and turn that into a brief.
**It's like…:** Before planning the menu, the chef walks around the busiest restaurants in town to see which dishes everyone is ordering.
**How Neil can check it worked:** Open a brand, click "Top content" in the sidebar, open "Weekly refresh", check the hashtags and click Save. It stays empty until a refresh runs (it costs money, so we don't test it yet).
**Anything scary or important?** Each weekly refresh costs about $0.50–$1 per brand, taken from the brand's $10 monthly collection budget. It reads TikTok Creative Center through Apify, which TikTok doesn't officially allow. The top ad videos are kept privately for 14 days, then deleted.
**Next step:** Add a "Break this down" button on any video here.

### 2026-10-20 — Free sample orders go straight into the brand's Shopify store
**What we did:** An approved gifted sample now has a "Create Shopify order" button. Meravo makes a $0 order in the brand's own store, and Shopify can email the creator a free checkout link where they type their own address. When the warehouse ships it or it arrives, the sample in Meravo moves along by itself.
**Why:** Before, someone had to copy each sample into Shopify by hand and type back every shipping update.
**It's like…:** The restaurant phones the order straight to the delivery company, and the delivery company texts back "on the way" and "delivered", so nobody has to run back and forth.
**How Neil can check it worked:** Open a creator's "Products & samples" tab. On a gifted sample that is approved, with Shopify connected, you'll see the "Shopify order" box with the two choices. (Without a connected store the box stays hidden.)
**Anything scary or important?** Meravo still never sees the creator's address: it lives only in Shopify. TikTok Shop samples can never get a second order in Shopify. Stores connected before today must click Connect again once, to allow reading shipping updates.
**Next step:** Wait for TikTok's partner approval to pull TikTok Shop samples and affiliate messages in automatically.

### 2026-10-20 — Brands can connect their Shopify store
**What we did:** The Connections page has a new Shopify section. A brand owner types their store address, approves Meravo inside Shopify, and Meravo reads their products, prices and stock. Gifted sample cards now show "Shopify stock: 12 left" or "out of stock" before anyone approves a sample.
**Why:** So brands don't promise a sample they can't ship, and so the next step can create sample orders right in their store.
**It's like…:** Giving the restaurant a window into the storeroom, so the host knows what's on the shelves before promising a dish.
**How Neil can check it worked:** After the one-time setup in docs/integrations/shopify.md, open a test brand → Connections → Shopify → Connect.
**Anything scary or important?** Shopify's access key is locked in the Vault, and only that brand's own background jobs can use it. Meravo only asks to read products, stock and orders, and to create draft orders. It never sees creators' addresses. Neil needs to create the Meravo app in Shopify and add four settings (see the setup doc).
**Next step:** Create gifted sample orders in Shopify and track their delivery automatically.

### 2026-10-20 — Creator messages by email, Instagram or WhatsApp
**What we did:** Each creator now has a "How to reach them" list (email, Instagram, WhatsApp, and where each came from). Once a message is approved, the brand can press "Send by email" and Meravo emails it from the brand's own domain, then brings the creator's email reply straight into the inbox. For Instagram and WhatsApp there are one-click buttons that open the chat with the message ready. A new "Email settings" page walks the brand through a 15-minute setup with Resend (the email-sending service).
**Why:** Many creators answer email or Instagram faster than TikTok messages, and the brand shouldn't have to copy and paste every time.
**It's like…:** A restaurant that takes orders by phone, by app and at the door, and puts them all on the same ticket rail.
**How Neil can check it worked:** Open a creator, add an email on the Overview tab, approve a message, and you'll see "Send by email". Open "Email settings" from the Creators page to see the setup steps.
**Anything scary or important?** Every email has the brand's postal address and an unsubscribe link (the law requires both). Unsubscribing or marking as spam puts the creator on do-not-contact automatically. There's a daily limit (40 by default) to stay out of spam folders. Instagram and WhatsApp are never sent automatically: their rules forbid automated cold messages, and breaking them can get the brand's account banned. SMS is left out because texting people who haven't opted in is illegal in the US. Two new secrets are needed: RESEND_API_KEY (Trigger.dev) and RESEND_WEBHOOK_SECRET (Vercel).
**Next step:** Connect Shopify for products, stock and gifted sample orders.

### 2026-10-20 — Is each creator worth it? Meravo does the maths
**What we did:** Each creator's "Performance" tab now adds up everything they cost (samples, shipping, fees, paid boosts and commission) and compares it with the sales from their videos, after product cost and TikTok Shop fees. It then suggests the next move: keep working together, renegotiate, try a new idea, stop, or wait. A new "Creator results" page ranks every creator and shows the big numbers, like how many active creators are profitable and the cost per creator who posts. Brands can now record what they paid each creator.
**Why:** So brands spend their creator budget on the people who actually sell, not on follower counts.
**It's like…:** A restaurant checking which suppliers' ingredients made the most popular dishes, after paying for them.
**How Neil can check it worked:** Click "Creator results" on the Creators page, or open a creator's "Performance" tab.
**Anything scary or important?** Commission is an estimate (from the campaign %) until the brand records what it paid, and the page says so. Meravo never claims a creator caused extra sales without a proper test. Payments can't be edited, only corrected with a new line.
**Next step:** Release 1 of the affiliate plan is complete; next is choosing between the TikTok/Shopify connections (once approved) and earlier items like "Already talking about you".

### 2026-10-20 — Meravo suggests the right follow-up at the right time
**What we did:** Meravo now watches for real events: no reply after 5 days, a sample approved, delayed or delivered, a long quiet spell after delivery, a new post, or strong sales. For each one it suggests one short, friendly message. The brand clicks "Write this follow-up", edits, approves, sends it, and presses "I sent it". There's a new "Follow-ups" page, and suggestions also appear on each creator's Conversation tab.
**Why:** Timely, relevant check-ins turn a one-off sample into a lasting partnership, without nagging.
**It's like…:** A good host who notices when a guest's plate is empty, instead of asking every five minutes.
**How Neil can check it worked:** Open "Follow-ups" from the Creators page. (Writing one costs under a cent.)
**Anything scary or important?** Meravo never nags: one nudge at most after no reply, and "no post yet" messages always say posting is optional. If a creator replies or opts out, pending follow-ups are cancelled. Meravo still never sends anything itself.
**Next step:** Creator results: costs, sales and a keep-or-stop recommendation for each creator.

### 2026-10-20 — Sending samples to creators, safely
**What we did:** On a creator's page (Products & samples tab) the brand requests a sample, either a TikTok Shop sample (TikTok makes the order) or a gifted one (sent from the brand's own store). A brand owner approves it, within the campaign's sample limit and budget. Then each step is recorded: order created (with its order ID), processing, shipped, delivered, plus problems like out of stock, address issue, delayed or lost. A new "Samples" page shows every sample, and you can paste a status report from Seller Center, Shopify or a warehouse to update many at once.
**Why:** Getting the product into the right hands, once, on budget, is the step most brands lose track of in spreadsheets.
**It's like…:** A restaurant's order tickets: each one is approved, cooked, sent out and ticked off, and the kitchen never makes the same order twice.
**How Neil can check it worked:** Open a creator, click "Products & samples", and request a sample. Then open "Samples" from the Creators page.
**Anything scary or important?** Meravo never stores addresses: the order and address stay in TikTok Shop or your store. It refuses a second sample of the same product to the same creator, a second order for a TikTok sample, and reusing an order ID. Nothing is shipped by Meravo.
**Next step:** Follow-up suggestions that react to real events (delivered, no reply, posted).

### 2026-10-20 — An inbox for creator replies
**What we did:** On a creator's Conversation tab, the brand pastes the creator's reply. Meravo sorts it (interested, wants different terms, wants details, wants a sample, declined, asked not to be contacted, or needs a person), suggests a short answer that stays within the campaign's limits, and offers to save anything the creator said about themselves. A new "Creator inbox" page lists every reply, with the ones that need a person at the top.
**Why:** Replies are where deals are won or lost. Fast, careful answers that never promise too much keep relationships healthy.
**It's like…:** A host who reads each note from a guest, sorts it into the right pile, and drafts a polite answer for the manager to sign.
**How Neil can check it worked:** Open a creator's Conversation tab and look for "Paste their reply", or click "Open the creator inbox" on the Creators page. (Sorting a reply costs under a cent.)
**Anything scary or important?** If a creator asks not to be contacted, Meravo puts them on the do-not-contact list straight away. If they ask for more than the campaign allows, Meravo won't agree: it says a person should decide. Meravo still never sends anything itself.
**Next step:** Samples: approving, tracking and delivering products to creators.

### 2026-10-20 — Meravo writes each creator a personal invitation
**What we did:** On a creator's page (Conversation tab), "Write invitation" asks the AI to write a short, personal message. It may only mention things from that creator's real videos, and it shows which video each detail came from. The brand edits it, approves it, sends it themselves, then presses "I sent it". Meravo keeps a log of every message: when, where and who.
**Why:** Personal messages that show you actually watched someone's videos get far more replies than copy-paste pitches.
**It's like…:** A waiter who remembers your usual order, instead of reading the same menu speech to every table.
**How Neil can check it worked:** Open a creator who's in a campaign, click "Conversation", and you'll see the "Write invitation" button. (Writing costs about 2 cents, so only press it when ready.)
**Anything scary or important?** The safety check blocks a message that offers more than the campaign's limit, uses medical words, or mentions a "video" that doesn't exist. Only the exact approved text can be marked as sent. Meravo still never sends anything itself.
**Next step:** The creator inbox: paste their reply and get a suggested answer.

### 2026-10-20 — One home for every creator relationship
**What we did:** The Creators page is now "Affiliate operations": headline numbers, a pipeline from Contacted to Published, and a "Requires attention" list. Each creator has their own page with tabs (Overview, Conversation, Products & samples, Creative briefs, Performance) and a "Next action" box. Brands can create campaigns with the commission and fee they offer, the most they'd go to, and a sample cap and budget. A creator can be put on a "do not contact" list that only an owner can lift. Creator ranking now uses the six scores from the new plan, including real sales and past history.
**Why:** So a brand can run creator partnerships from first hello to published video without a spreadsheet.
**It's like…:** Moving from sticky notes on the fridge to a proper address book, where each friend has a page with everything you've done together.
**How Neil can check it worked:** Open a brand, click "Creators". Create a campaign at the bottom, then open any creator to see their page.
**Anything scary or important?** Nothing scary. No money is spent and nothing is sent. "Likely cost" in the ranking is an estimate from audience size, and says so.
**Next step:** The personal outreach writer: invitations built from each creator's real videos.

### 2026-10-20 — Meravo checks creators' posted videos for risky words
**What we did:** When a creator is marked "Posted" on the Creators page, the brand can paste the TikTok link. Meravo reads the caption and listens to the video, then says Pass, Have a look, Needs a fix or Take it down, with the exact second of each problem. If something needs fixing, a polite message to the creator is ready to copy.
**Why:** One video that says "cures acne" or forgets #ad can get a product pulled from TikTok Shop. This catches it fast.
**It's like…:** A manager tasting every plate before it leaves the kitchen, and writing a kind note to the cook if the salt is wrong.
**How Neil can check it worked:** Open a creator list, move a creator to "Posted", and you'll see the "Posted video check" box under them. (Pressing "Check this video" costs about 10 cents, so only press it when you're ready.)
**Anything scary or important?** The video file is downloaded only to be listened to, then deleted everywhere straight away; no pictures are kept. The AI only writes down what it hears; plain rules decide the verdict. Meravo never messages the creator. It's a helpful check, not legal advice.
**Next step:** Find creators who already talk about the brand without being asked.

### 2026-10-20 — Watch your rivals' best videos
**What we did:** On the "Creative teardown" page there's a new "Competitors" section. A brand types in a rival's TikTok username, Meravo collects that rival's most popular public videos, breaks down their top 8 the same way as the brand's own, and lists what the rival's winners do that the brand's best videos don't.
**Why:** Learning from what already works for a competitor is the fastest way to find new ideas worth testing.
**It's like…:** A chef tasting the best dish at the restaurant across the street and writing down exactly what's different from their own.
**How Neil can check it worked:** Open a real brand, click "Creative teardown", scroll to "Competitors" and add a username. (Collecting and breaking down cost a few cents, so only press those when you're ready to spend.)
**Anything scary or important?** Only public videos are used. Which rivals a brand watches stays private to that brand. Rival findings are kept separate, so they never get mixed into the brand's own "best vs weaker" results.
**Next step:** Check posted creator videos for risky wording and missing #ad tags.

### 2026-10-20 — Experts rate videos like scrolling TikTok
**What we did:** We added a "Rating feed" under Expert review. Experts watch a brand's TikTok videos one by one and tap 1–5 for "Would this sell?", plus an optional hook score and warning flags. Every fifth card shows two videos and asks which would sell more. A new "Expert scores" page combines everyone's answers and checks each expert against real sales, so experts who call it right count for more. The weekly briefs now use these scores too.
**Why:** Many quick expert opinions, checked against what really sold, make Meravo's advice smarter than any one person's guess.
**It's like…:** A cooking competition with several judges, where the judges who keep picking the real winners get a louder vote.
**How Neil can check it worked:** Open a brand, click "Expert review", then "Rating feed". (It needs videos in the Content library or a sales export.)
**Anything scary or important?** Videos play from TikTok's own player, so nothing is downloaded. Raters don't see views or sales, so the numbers can't sway them. Ratings stay private to each brand.
**Next step:** Competitor teardowns.

### 2026-10-20 — New accounts wait for Neil's OK
**What we did:** Anyone can still sign up and look at the demo brand, but they can't create or open a real brand until Neil approves them. Neil gets a new "Account approvals" page with Approve and Decline buttons.
**Why:** So Neil can share the link freely without strangers using Meravo for real.
**It's like…:** A members' club: anyone can peek through the window at the show room, but only members get a key.
**How Neil can check it worked:** Sign in, open your brand list and click "Approve new accounts". Sign up with a second email in a private window: it should say "waiting for approval".
**Anything scary or important?** The database itself enforces this, so it can't be skipped by clicking around. Existing accounts were approved automatically.
**Next step:** Build the TikTok-style expert rating feed.

### 2026-10-20 — Easier-to-read words everywhere
**What we did:** We made small text bigger (nothing is tiny anymore), made the grey text darker, and made the faded text in the workspace less faded. We also swapped the fancy heading font for a smarter version of the same font that draws thicker lines when the words are smaller.
**Why:** The style looked good but some words were too thin and too pale to read easily on the cream background.
**It's like…:** Keeping the same handwriting but using a darker pen and writing a little bigger.
**How Neil can check it worked:** Open https://meravo.vercel.app and any brand page. Small labels, grey notes and mid-size headings should be easier to read.
**Anything scary or important?** Nothing scary.
**Next step:** Build the "approve new accounts" gate.

### 2026-10-20 — Teardowns work even before a brand shares its sales
**What we did:** If a brand hasn't uploaded its TikTok Shop sales file yet, the Creative teardown now uses the public videos in its Content library. It ranks them by views and likes instead of sales, and says so clearly on the page.
**Why:** So we can test with a brand like Liquid I.V. using only public TikTok videos, and so new brands get value on day one.
**It's like…:** Judging a bakery by its queue before you've seen its till receipts. Useful, but the receipts are better, and the page says which one it used.
**How Neil can check it worked:** Create the "Liquid I.V. (test)" brand, collect "liquid iv" in Content library, then open Creative teardown. The button appears even without a sales file.
**Anything scary or important?** Neil asked for one real paid test run (about $2–3) on public data only. No private or internal Liquid I.V. numbers are used.
**Next step:** Run the Liquid I.V. test together and fix whatever the first real run shows.

### 2026-10-20 — The demo brand now shows teardowns with pictures
**What we did:** The demo brand now has 10 sample video breakdowns: 6 best sellers and 4 weaker videos, each with 4–6 still pictures, a second-by-second timeline and the six themes filled in. The pictures are drawings, labelled "Sample illustration", so no real person's video is used.
**Why:** So people can see how the teardown works in a meeting, before any brand connects its own videos.
**It's like…:** A show home with the furniture already in it, so you can picture living there.
**How Neil can check it worked:** After pasting the new demo file into Supabase and pressing "Reset demo", open the demo brand and click "Creative teardown".
**Anything scary or important?** Nothing scary. The drawings are public files because they're made up. Real brands' pictures stay in their locked folder.
**Next step:** Add the storage key in Trigger.dev, then run a real teardown on one brand together.

### 2026-10-20 — Meravo watches your best videos second by second
**What we did:** We added a "Creative teardown" page. Meravo takes a brand's 15 best-selling TikTok Shop videos and 5 weaker ones, watches and listens to each, and writes down what happens every second. It checks six things: the hook, the structure, the editing pace, the sound, how "made for TikTok" it feels, and the filming style. Each has 6–9 small, measurable points, like "the product appears at 1.4 seconds". Then it compares the winners with the weaker videos, and those differences go straight into the weekly briefs.
**Why:** "Use a problem hook" is too vague to film. "Show the bottle by 1.5 seconds and put text on screen in the first 2 seconds" is something a creator can actually do.
**It's like…:** A football coach replaying the winning goals frame by frame, then telling the team exactly what to repeat.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click "Creative teardown" in the left menu. You'll see the page and the button. (Running it needs the Gemini key and the storage key first, and it spends a little money, so we're not pressing it yet.)
**Anything scary or important?** Each video is downloaded, studied and deleted within minutes, everywhere it was copied. Only the written breakdown and a few still pictures are kept, in a locked folder only that brand can open. About 10 cents a video, inside the brand's monthly AI budget. The AI must point to the exact second for everything it claims, or that point is thrown away.
**Next step:** Neil adds the Gemini key and the storage key in Trigger.dev, then we run one brand together.

### 2026-10-20 — One front door for TikTok
**What we did:** Added a Connections page with one button to begin the TikTok approvals. It covers Shop, Ads, the brand’s own account, and seller affiliate access. Each area shows its own result.
**Why:** Clients should not have to find four different places or share their passwords with us.
**It's like…:** one front desk that walks you to three locked rooms; one room holds two of your tools.
**How Neil can check it worked:** Open Meravo, choose a brand, and choose Connections in the sidebar. The page explains which TikTok setup is still needed.
**Anything scary or important?** The feature stays off until Meravo’s TikTok apps are approved and their keys are added securely. No real TikTok account has been connected in this release. Access keys are encrypted in Vault. This step checks access; it does not import past reports, send messages, publish, or spend money. The demo brand can never connect TikTok. Builds and offline tests pass, and lock test 018 checks the locks. A real TikTok approval still needs checking after setup.
**Next step:** Finish the TikTok developer approvals and secure settings, then test one real brand before inviting clients.

### 2026-10-20 — A normal password login, and a demo brand anyone can try
**What we did:** You can now sign in with an email and a password, so you don't wait for an email each time. There's also a "Try the demo brand" button on the login page and the homepage. One click opens "Demo Beauty Co.", a made-up brand with eight weeks of sales, weekly briefs, a finished test, creators and a TikTok Shop listing. You're its owner, and you get a "Reset demo" button.
**Why:** The sign-in emails ran out ("too many emails"). And a demo lets you show Meravo to a brand in a meeting without using their data.
**It's like…:** A show home on a new street. Anyone can walk in and look around, the taps are switched off, and the builder can tidy it up with one button.
**How Neil can check it worked:** Go to https://meravo.vercel.app/login, click "Forgot it, or never set one?", set a password from the email, then sign in with it. Then open the site in a private window and click "Try the demo brand".
**Anything scary or important?** The demo costs nothing: the database itself refuses AI, collecting and imports for it. Demo visitors can't see real brands or make new ones, and a lock test proves it. Visitors can click approve and reject, which other visitors see, so use "Reset demo" before a meeting. We also found and closed an old gap: signed-in users still had a database "wipe this whole table" permission on a few early tables. Nobody used it, and now nobody can.
**Next step:** A guided run of the full flow on a real-looking brand, when you're happy to spend about 25 cents of AI.

### 2026-10-20 — Weekly briefs that copy what actually sold
**What we did:** We added a "Weekly briefs" page. The brand uploads the video report from TikTok Shop, which lists each video's views and sales. Meravo works out which kinds of video earn the most money per 1,000 views, such as problem hooks or before-and-after videos. Then, once a week, it writes one to three filming briefs. Each brief has hook lines to try, a shot list and the kind of creator to hire. The brand approves a brief and can go straight to "find creators" or "plan a test".
**Why:** Likes and views don't pay the bills. Briefs built on what sold give the brand a clear "film this next" every Monday.
**It's like…:** A baker who checks which cakes sold out last week and bakes more of those, instead of the ones people only looked at.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click "Weekly briefs" in the left menu. You can upload `docs/samples/sample-tiktok-shop-videos.csv` for free to see the "What's selling" numbers. Writing the briefs uses a little AI, so we're not pressing that yet.
**Anything scary or important?** The video file itself is never kept, only the numbers. Each brand's sales stay in its own cupboard, and a lock test proves it. Labelling videos costs about a cent per 15 videos (we copy labels we already have first, which is free). A set of briefs costs about 3 to 5 cents. The same safety checker as for ideas blocks doctor words and made-up numbers.
**Next step:** Neil runs lock tests 015 and 016, then we merge both.

### 2026-10-20 — A launch kit that gets each product ready for TikTok Shop
**What we did:** We added a "Launch kit" page. For any product, Meravo can write a TikTok Shop listing: the title, selling points, description, search words and a suggested category. It also writes a list of photos to take and a two-week launch plan. It shows which facts are still missing. The brand edits and approves the wording, then copies it into Seller Center with one button.
**Why:** Brands coming from Amazon or Shopify spend hours rebuilding listings for TikTok Shop. This gives them a safe first draft in under a minute.
**It's like…:** A shop assistant who writes the price tag and the sign for the window, using only facts from the box, then hands it to the owner to check.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click "Launch kit" in the left menu. Pick a product to see what's missing. (Writing a listing uses a little AI, so we're not pressing it yet.)
**Anything scary or important?** The AI only sees verified claims. The safety checker blocks doctor-style words, made-up numbers and banned words, and the database won't let a blocked draft be approved. Meravo never posts to TikTok Shop by itself. Each draft costs about 2 to 4 cents.
**Next step:** Build the weekly briefs that use real sales numbers.

### 2026-10-19 — The front page now says clearly what Meravo does on TikTok Shop
**What we did:** We kept the new beauty look: the fancy headline letters, the plum colours and the campaign photo. But we rewrote the words so a brand's head of marketing understands in seconds that Meravo is for TikTok Shop. It shows an example weekly brief, explains the four steps (launch, create, activate, prove), and lists the safety rules that a brand's legal and finance teams care about. It also answers the first questions they'd ask.
**Why:** The page was beautiful but never said "TikTok." A marketing boss at a beauty company needs to know what it is, what it does for sales, and whether it's safe, before they'll try it.
**It's like…:** A beautiful shop window that finally has a sign over the door saying what the shop sells.
**How Neil can check it worked:** Open https://meravo.vercel.app and read the top of the page. It should say "What sells on TikTok Shop, and why."
**Anything scary or important?** The page says Meravo is independent and not part of TikTok. That matters legally. The numbers in the example brief are labelled "Example."
**Next step:** Build the launch kit (TikTok Shop listings) and the weekly briefs based on sales.

### 2026-10-19 — A beauty-magazine look made just for Meravo
**What we did:** Made a new look with deep berry, soft pink, butter yellow, and warm ivory. Added special lettering, a flower-shaped mark, original beauty artwork, and a Daily Edit that uses each brand's own name and first letter. Gave the welcome page, menus, forms, tables, and phone layouts the same look.
**Why:** A beautiful brand should feel at home when it opens Meravo. The website should show care and personality before someone even signs in.
**It's like…:** Dressing the restaurant like a favorite design magazine while keeping the menus easy to read.
**How Neil can check it worked:** Open the preview or live Meravo link, then sign in and open Today. Check it on a phone too.
**Anything scary or important?** No recipes, pantry locks, customer records, or kitchen jobs changed. The artwork is made for Meravo, not a real client's product. The new lettering is saved with the app and its licenses are included. Build, small code checks, and browser checks are run before release.
**Next step:** Review the new look with a real brand and gather customer feedback.


### 2026-10-19 — A new front door and a clearer home for every brand
**What we did:** Gave Meravo a new look with warm paper colors, deep green, and clear menus. Added a helpful first-day checklist, real activity counts, clearer forms, a phone menu, and a way to try again when a page cannot load. Kept the pantry locks, recipes, and kitchen jobs in place.
**Why:** People should see what matters and know their next step. A new brand should get guidance instead of a blank room.
**It's like…:** Giving the restaurant a calm new dining room, signs to every table, and a menu that is easy to read.
**How Neil can check it worked:** Open the pull request's preview link. Sign in, open a brand, and visit Today, Products, Brand memory, Content library, Expert review, Experiments, Creators, and Economics. Try the phone menu with a narrow window.
**Anything scary or important?** No pantry recipes or customer records changed. All 12 small code checks and all 14 live lock checks passed; lock checks clean up after themselves. The website build passed. The protected Vercel preview was checked in the browser and through a signed-in connection. The preview has no kitchen key, as before; the live site has one and its connection checks passed. The existing tool packages have security advisories, including one critical issue in tar; these packages were not changed by the new look.
**Next step:** Release the checked change, then walk through a real brand on the live site.


### 2026-10-19 — One "Today" page shows everything waiting for a yes or no
**What we did:** Each brand now opens on a "Today" page. It lists everything that needs a person, most urgent first. That includes ideas to approve, test plans to lock, results to upload, decisions to make, creators to message or send samples to, videos to review, missing product costs, and anything that failed. Every item has one button that takes you straight to the right spot.
**Why:** Meravo never acts on its own, so people must never miss what's waiting for them. One list makes the whole loop easy to run every day.
**It's like…:** The order spike in a kitchen. Every ticket waiting for the chef is in one place, with the most urgent at the front.
**How Neil can check it worked:** Open any brand on https://meravo.vercel.app. It now lands on "Today." With nothing waiting, it says "You're all caught up."
**Anything scary or important?** Nothing scary. It only reads information the brand can already see, behind the same locks. It costs nothing. This finishes the list of MVP pieces in the plan.
**Next step:** Run the whole loop once for real with one brand and one product (this needs a little AI and Apify spend, with Neil's OK).

### 2026-10-19 — Meravo now shows how much money a brand really makes
**What we did:** We added an "Economics" tab. Brands upload two files: their TikTok Shop orders and their TikTok Ads spend. They type in what each product costs them and their TikTok fee. Meravo then shows sales, refunds, fees, product costs, ad spend and the profit left over. You can see it day by day and product by product.
**Why:** Sales numbers alone can fool you. A brand needs to know what's left after every cost, to decide where the next dollar should go.
**It's like…:** Counting the money in the till at night, then taking away what the ingredients, the rent and the flyers cost. What's left is what the restaurant really earned.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click "Economics." Upload the two practice files from docs/samples on GitHub, add product costs, and watch the numbers fill in.
**Anything scary or important?** Order files include shoppers' names and addresses. Meravo never takes those. It only reads the money, product and date columns, and it never stores the original orders file. Money rows are kept in monthly drawers, like the rules say. It costs nothing. The lock test passed, and it also checked the profit maths.
**Next step:** Build the "Today" page, one place showing everything waiting for a yes or no.

### 2026-10-19 — Meravo can now find the right creators for a winning idea
**What we did:** Approved ideas now have a "Find creators" button. Meravo looks at the creators behind the videos in the brand's library. It ranks them by how well their videos fit the idea, how well their videos do, and whether they talk about the same kind of product. Each creator gets a ready-to-edit message and a brief. The brand approves them, sends them itself, and tracks each creator from "Found" to "Measured." The whole list can be downloaded as a spreadsheet.
**Why:** The right creator telling the right story sells more than any ad. Brands need a short, explained list, not thousands of names.
**It's like…:** A casting director who has watched every audition tape. They hand you the best five actors for this exact role, with notes on why.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click the new "Creators" tab. Shortlists appear once an idea is approved.
**Anything scary or important?** Meravo never messages anyone. People send every message themselves. The database won't let a creator be marked "Invited" unless a message was approved, and it won't let the same creator be contacted twice about the same product. Messages get the same safety check as the AI's ideas. It costs nothing. The lock test passed.
**Next step:** Build the money page, with sales, ad costs, product costs and profit.

### 2026-10-19 — Meravo can now read test results and say who won
**What we did:** Each approved test now has an "Upload the TikTok Ads report" button. The brand uploads the report file from TikTok Ads Manager. Meravo matches each row to version A or B and saves the daily numbers. Then it shows a clear answer: "B won," "A won," "Too close to call" or "Still running." The brand then picks what happens next, and that choice helps the AI suggest better ideas next time.
**Why:** This closes the loop. Idea, then plan, then results, then a smarter next idea. It's the heart of "test how to sell it, learn what really works."
**It's like…:** A referee who checks the scoreboard only after the final whistle, using the rules written down before the game, and never calls the winner at half-time.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click "Tests." Once there's an approved test, its page shows the upload button and the results card. A practice file is in docs/samples on GitHub.
**Anything scary or important?** It costs nothing. There's no AI in this step. Ad spend numbers are stored in monthly drawers, like the rules say. We'll need to add new drawers before 2028. Every upload is kept, and only the newest one counts. The maths was checked against textbook answers. The lock test passed.
**Next step:** Build the creator shortlist, so brands can find and contact the right creators for a winning idea.

### 2026-10-19 — Meravo can now plan a fair, locked A/B test
**What we did:** Every approved idea now has a "Plan a test" button. Meravo plans a test with two versions: A is the brand's usual video, and B is the new idea. It works out whether the budget is big enough to tell them apart, and it writes down, before anything starts, how the winner will be picked. When the brand approves, the plan is locked forever and gets a fingerprint. Meravo also gives step-by-step setup instructions for TikTok Ads Manager. The lock test also found a small leak in how the database said "no" to other brands, and we fixed it.
**Why:** A test that's too small, or whose rules change after the results come in, can trick you. Locking the plan first keeps everyone honest.
**It's like…:** Writing down the rules of a race and sealing them in an envelope before the runners start, so nobody can move the finish line later.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click the new "Tests" tab. (A full plan appears once an idea is approved.)
**Anything scary or important?** Meravo never spends money itself. People set up the ads by hand using the steps. Approving a plan records who approved it and the most it can spend. The budget and benchmark numbers are rough guides, so a brand's own numbers make plans more accurate. The lock test passed after the fix.
**Next step:** Upload the TikTok Ads results file and show a clear "who won" page.

### 2026-10-19 — The AI now suggests video ideas to test for each product
**What we did:** Each product page has a "Get creative ideas" button. The AI reads the product's checked facts, the brand's memory and what works in the video library. Then it writes 2 to 4 test ideas, best first. Each idea says what to try, what to compare it with, and the one number that tells us who won. A safety checker then stops any idea that uses a rejected claim, a made-up number, doctor-style words or a banned word. The brand approves, edits or rejects each idea.
**Why:** Brands don't just need data. They need a clear "try this next" that is honest and safe. This is the first real advice Meravo gives.
**It's like…:** The head chef suggests three new dishes based on what diners love most. A food-safety inspector checks every recipe before it can go on the menu, and the owner gets the final say.
**How Neil can check it worked:** Open any product on https://meravo.vercel.app and scroll to "Creative ideas to test." You'll see the button and the explanation. (We aren't pressing it yet, to save money.)
**Anything scary or important?** Each run costs about 2 to 5 cents of AI. It counts against the brand's monthly AI budget. The AI only sees claims marked "verified." Ideas the safety checker blocked can never be approved, even by mistake. Every decision is written in the diary. The lock test passed.
**Next step:** Turn an approved idea into a ready-to-run test plan, with budget, time and setup steps for TikTok Ads.

### 2026-10-19 — Real experts can now check the AI's homework
**What we did:** We added an "Expert review" tab. A brand owner can mark people as reviewers, like an esthetician. Reviewers go through videos one by one, the ones the AI was least sure about first. They click "AI got it right", fix the labels, or mark the video "not usable." The "What works" panel now uses the expert's answer wherever there is one.
**Why:** The AI only reads text, so it sometimes guesses wrong. Expert knowledge makes the patterns trustworthy, and that's what makes Meravo's advice better than a guess.
**It's like…:** A head chef tasting each dish the new cook made. If it's wrong, the head chef's version goes on the menu. Every tasting is written in the diary, and nothing is rubbed out.
**How Neil can check it worked:** Open a brand on https://meravo.vercel.app and click the new "Expert review" tab. Add yourself as a reviewer. The queue fills up once we run a real collection.
**Anything scary or important?** A brand's expert corrections are private to that brand. Other brands still see the AI's labels. Reviews can never be edited or deleted, only replaced by a newer one. The rules for what each label means are saved as "version 1," so we can change them later without mixing up old reviews. It costs no money. The lock test passed.
**Next step:** Have the AI write creative ideas for a product, based on what works and on the brand's memory.

### 2026-10-19 — The AI now sorts every video and shows what works best
**What we did:** After a collection finishes, an AI helper now reads each video's caption, spoken script and top comments. It gives the video simple labels, such as how it opens (the hook), what kind of video it is, how the product is shown, and what it asks viewers to do. The library has a new "What works" panel. It shows which labels get more engagement than usual, with the best example for each.
**Why:** Thousands of videos are too many to read. Labels turn them into patterns, like "before/after videos get twice the engagement," which is what brands actually need.
**It's like…:** A librarian putting colored stickers on every cookbook, then counting which sticker colors are on the books people borrow most.
**How Neil can check it worked:** Open a brand's "Content library" tab on https://meravo.vercel.app. You'll see the new "What works" panel. It stays empty until we run a real collection, which we're saving for later.
**Anything scary or important?** The AI uses the cheapest Claude model, and it counts against each brand's monthly AI budget. Videos are labeled once and shared, so we never pay twice for the same video. The AI is told to ignore any instructions hidden in captions or comments. The lock test passed.
**Next step:** Let human experts check and fix the AI's labels, with their corrections winning over the AI's.

### 2026-10-19 — We built a library of real TikTok videos to learn from
**What we did:** Each brand has a new "Content library" tab. A brand types hashtags or keywords. The kitchen asks Apify, a data-collecting service, to bring back public TikTok videos with their stats, captions, creators and spoken scripts. In "Deep" mode it also brings the top comments. Everything lands in a sortable table, so the best-performing videos rise to the top.
**Why:** To suggest what content to make, Meravo first needs lots of examples of what's already working. This is the raw material for the "what works" engine.
**It's like…:** Sending a shopper to every market in town to write down which dishes sell best, including what the cooks said and what diners said. The shopper never takes the actual food, just notes.
**How Neil can check it worked:** Sign in at https://meravo.vercel.app, open a brand, then the "Content library" tab. You'll see the search form and a cost estimate. (We're not running real searches yet, to save money.)
**Anything scary or important?** Collecting public TikTok data goes against TikTok's rules. Neil chose to do it anyway, and the plan now records that choice. We only keep text and numbers, never the videos. Commenters' names are dropped. Each brand has a $10-a-month collection budget. Videos go in one shared library, but a brand can only see what its own searches found. Nobody can tell what another brand searched for. The lock test passed.
**Next step:** Have the AI label every video (hook, format, demo, claim, call to action) and show which labels perform best.

### 2026-10-19 — The first AI chef started work, with a receipt for every dish
**What we did:** We built one doorway that every AI request must go through. Before Claude does anything, the doorway checks the brand's monthly AI budget. It makes Claude answer in a strict format and writes a receipt for every request: which brand, which feature, and how much it cost. We also added the first AI job, "Fact-sheet check," on each product page. Claude reads the product's facts, claims and brand memory, then flags anything missing, any claim that's stronger than its proof, and anything that sounds medical. A simple rule also catches the brand's banned words.
**Why:** The AI must never make up facts about a product, and we must always know what each brand's AI use costs us.
**It's like…:** A new chef who's only allowed to taste and point out problems, never to change the recipe. The cashier writes a receipt for every taste.
**How Neil can check it worked:** Open any product on https://meravo.vercel.app and click "Run fact-sheet check." In about 20 seconds you'll see findings and the cost. The Brand memory tab shows "AI spend this month."
**Anything scary or important?** The AI keys live only in the kitchen's settings, never in code or chat. Each brand can spend at most $5 a month on AI for now; after that, checks pause instead of costing more. Claude only flags problems and never edits facts. Text from products is treated as information, never as instructions. The lock test passed.
**Next step:** Use the fact sheet and brand memory to have Claude suggest the first creative ideas to test.

### 2026-10-19 — Meravo now remembers who each brand is
**What we did:** Each brand has a new "Brand memory" page for its positioning, audience, tone of voice, words to avoid, channels and budget. Every brand and every product also shows a "% complete" score that lists exactly what's missing.
**Why:** The AI chefs come next. They need to know the brand's voice and which words are off-limits before they suggest anything. The scores show brands what to fill in first.
**It's like…:** A recipe card pinned to the kitchen wall that says "this customer likes it mild, and never use peanuts." Every chef reads it before cooking.
**How Neil can check it worked:** Sign in at https://meravo.vercel.app, click your brand, then the "Brand memory" tab. Fill a few boxes and save, and the % complete goes up. On the Products tab, each product shows its own score.
**Anything scary or important?** Nothing scary. Brand memory can't be deleted, and every change is saved in the history. The database records who made each change, so nobody can blame someone else. The kitchen can read brand memory but never change it. The lock test passed.
**Next step:** Build the AI doorway and the receipt book, then the first AI job that checks a product's facts.

### 2026-10-19 — Brands can bring in lots of products at once from a spreadsheet
**What we did:** We added an "Import from spreadsheet" button. A brand picks a file from Shopify, Amazon or anywhere else. Meravo guesses which column is the name, price, size and so on. The brand fixes any wrong guesses, checks a preview, then clicks Import. The kitchen does the importing in the background and reports back how many products were added and which rows were skipped, and why.
**Why:** Typing in products one by one is slow. Most brands already have a spreadsheet. This is the "import" part of the Launch plan.
**It's like…:** Handing the kitchen a box of groceries with a list on top. The kitchen puts each item on the right shelf. It sets aside anything without a label, or anything already on the shelf, and tells you what it set aside.
**How Neil can check it worked:** Sign in at https://meravo.vercel.app, click your brand, then "Import from spreadsheet." Pick the sample file, set Size to "Option1 Value," and click Import. You should see 4 added and 2 skipped.
**Anything scary or important?** Imports never overwrite existing products, and they're all-or-nothing, so a crash can't leave half an import. Each brand's spreadsheets go in their own locked folder. Only one import per brand runs at a time. The lock test passed. Imports only work on the live site, not on preview links.
**Next step:** Start on the brand memory and the first AI chef, beginning with Claude reading a product's facts.

### 2026-10-19 — The cloud kitchen proved its key works
**What we did:** Neil made a brand-new kitchen password that only he has seen. He put it in Vercel (for the status page) and in Trigger.dev (for the kitchen). Then he ran the "pantry-check" job in the cloud kitchen. It reached the pantry, had no master powers, and saw zero brands without being told which brand to work for.
**Why:** The first try failed because Vercel keeps secret settings locked away, and Trigger.dev can't copy locked ones. Putting the key straight into the kitchen's own settings fixed it.
**It's like…:** The cook's key card was locked in the manager's safe, so the cook couldn't get it. The manager handed a copy to the kitchen directly.
**How Neil can check it worked:** In Trigger.dev, go to Production, then Runs, and open the latest pantry-check run. It says "Locks hold." Also, https://meravo.vercel.app/status should show four green rows.
**Anything scary or important?** The kitchen password now lives in two places on purpose. If we ever change it, both need updating. The old password, which Claude had briefly handled, no longer works.
**Next step:** Build the first real kitchen job: importing products from a spreadsheet.

### 2026-10-19 — The kitchen got a key that only opens one cupboard at a time
**What we did:** We gave the kitchen its own pantry key. It has no master powers. Every kitchen job has to say "I'm working for Brand X," and the locks then only let it open Brand X's cupboard. If a job forgets to say a brand, it can't see anything at all. The status page has a new row that checks this every time you open it.
**Why:** Soon the kitchen will import products and run AI for many brands. One mistake must never let Brand A's data leak into Brand B's.
**It's like…:** A cook gets a different key card for each order. The card for Brand A's order can't open Brand B's cupboard. A cook who forgets to pick up a card can't open any cupboard.
**How Neil can check it worked:** Open https://meravo.vercel.app/status. The row "Kitchen key (one brand only)" should say "Works, and sees nothing without a brand."
**Anything scary or important?** The kitchen's password is stored only in Vercel's secret settings. It was never shown in chat or saved in the code. The lock test passed. A job for Brand A could not see, add to, change, delete or move anything into Brand B. The kitchen also couldn't create brands, fake diary entries or read the user list.
**Next step:** Use this key for the first real kitchen job: importing products from a spreadsheet.

### 2026-10-19 — The kitchen moved to the cloud and never closes
**What we did:** We connected Trigger.dev to GitHub and Vercel. Now, every time we save new code, the website and the kitchen update together, all by themselves. The secret key that lets the website send orders to the kitchen went straight into Vercel. It never passed through chat. The status page now has a third row that checks the kitchen.
**Why:** The practice kitchen on Neil's laptop only worked while a window was open. The real kitchen has to be on all the time.
**It's like…:** Moving from cooking in your home kitchen to renting a real restaurant kitchen with a staff that's always there.
**How Neil can check it worked:** Open https://meravo.vercel.app/status. You should see three green rows: Website, Supabase and Trigger.dev.
**Anything scary or important?** Nothing scary. The status check only reads the kitchen's order list and never starts a job, so it costs nothing. New website versions now wait a minute or two for the kitchen to finish building before going live, so the two never get out of step.
**Next step:** Give the kitchen a key that only opens one brand's cupboard per job.

### 2026-10-19 — We opened the kitchen
**What we did:** We connected Trigger.dev, which is Meravo's kitchen. We gave it its first tiny job, called "hello-kitchen." Neil started the kitchen on his laptop, sent it an order, and got back "Hello, Neil! The kitchen is open."
**Why:** Slow work, like importing hundreds of products or asking the AI chefs to think, must happen in the kitchen. If it ran in the dining room, guests would be stuck waiting.
**It's like…:** Hiring the first cook and asking them to make toast. It's not a real meal yet, but now we know the stove turns on and orders reach the kitchen.
**How Neil can check it worked:** Open the Trigger.dev dashboard, go to Development, then Runs. You'll see the hello-kitchen run with a green tick and the "Hello, Neil!" message.
**Anything scary or important?** Right now the kitchen only works while the Terminal window on Neil's laptop is open. Next we'll move it to Trigger.dev's cloud so it's always on. The free plan is enough for now.
**Next step:** Make the kitchen run in the cloud by itself every time we save new code.

### 2026-10-19 — We built the product shelf and the "where did you hear that?" rule
**What we did:** Brands can now add their products: name, price, size, ingredients and description. They can also add claims like "hydrates for 24 hours." Every claim starts as "unverified." The pantry itself refuses to mark a claim "verified" unless it has a source. Every change is also written in a diary that nobody can erase.
**Why:** Meravo's AI must never make up facts about a product. Starting now, every claim says where it came from.
**It's like…:** A recipe card where every ingredient lists the shop it came from. If you can't say where it came from, the chef isn't allowed to use it.
**How Neil can check it worked:** Sign in at https://meravo.vercel.app, click your brand, and add a product. Add a claim with no source and click "Mark verified." It should say you need a source first. Add a source link, and it works.
**Anything scary or important?** Nothing scary. The lock test passed. Brand B could not see, add to, change or delete Brand A's products, claims or diary. Nobody, not even the brand owner, could erase or fake a diary entry.
**Next step:** Let brands bring in many products at once from a spreadsheet (CSV upload).

### 2026-10-19 — We hired the host and put locks on the first cupboards
**What we did:** We made a sign-in page. You type your email, and we send you a magic link instead of asking for a password. We built the first two pantry shelves: one for brands and one for "who belongs to which brand." Both are locked from day one.
**Why:** Before brands can store anything, we have to know who they are. Each brand's stuff must stay in its own cupboard.
**It's like…:** The host checks your name at the door and hands you a key. That key only opens your own brand's cupboard, never anyone else's.
**How Neil can check it worked:** Open the preview link on pull request #2 and click "Sign in." Type your email, open the link in the email, and create a brand. You should see your brand's name and "owner."
**Anything scary or important?** We ran a lock test that pretends to be two different brands. Brand B could not see, join, change or delete Brand A. A stranger who isn't signed in couldn't see anything. The free email sender only sends a few sign-in emails per hour. We'll swap in a real one before launch.
**Next step:** Build the first real shelf for products (the product fact sheet).

### 2026-10-19 — We built the pantry and plugged it in
**What we did:** We made Meravo's own pantry (a Supabase project) and told the website where to find it. We added a page called "status" that checks, every time you open it, that the website and the pantry can talk.
**Why:** Every brand's products, logins and results will live in the pantry. The website has to reach it before we can build anything useful.
**It's like…:** Building the pantry next to the dining room and putting in an intercom. The status page is someone pressing the intercom button and hearing "yes, I'm here!"
**How Neil can check it worked:** Open the preview link on pull request #1 on GitHub and add `/status` to the end. Both rows should be green. When you say "merge," it will also work at https://meravo.vercel.app/status.
**Anything scary or important?** Nothing scary. The pantry is empty and free. The website uses the "publishable key," which is safe to show anyone. The master key (service-role key) is not used anywhere in the website.
**Next step:** Add the host at the door: login, plus the first locked cupboard for each brand.

### 2026-10-19 — We opened the dining room
**What we did:** We made the very first, empty version of the Meravo website and saved it on GitHub. Vercel now shows it at a real web address. It's one page that says "Meravo — coming soon."
**Why:** Every later step needs a home to live in. Now each change we save shows up online by itself.
**It's like…:** Unlocking the restaurant and putting a "coming soon" sign in the window. No tables or food yet, but the building is real and the lights are on.
**How Neil can check it worked:** Open https://meravo.vercel.app. You should see the word "Meravo" and the line "Launch a product. Test how to sell it. Learn what really works."
**Anything scary or important?** Nothing scary. It's free. To make room for Meravo's pantry, we paused the Overthink project in Supabase. Its data is safe, and it can be turned back on anytime.
**Next step:** Build the pantry: make the Meravo project in Supabase and connect it to the website.

### 2026-10-19 — We checked the plan and fixed the weak spots
**What we did:** We read the Meravo plan (the PRD) and looked at which tools it wanted to use. Most of them were good. We fixed nine things and saved a new version of the plan (v4).
**Why:** It's much cheaper to fix a drawing than to fix a building.
**It's like…:** Checking the restaurant blueprint before pouring concrete. We found a back door with no lock, a safe that was really just a sealed envelope, and too many different delivery companies.
**The nine fixes, simply:**
1. The number-crunching part (Python) had no kitchen to work in. Now it works in the Trigger.dev kitchen, along with video work. That means one fewer company to pay.
2. The kitchen staff had the master key to every cupboard. Now they only get the key for the brand they're cooking for, and we test that the locks hold.
3. Brand passwords were going to be "signed," which is like sealing an envelope. Anyone can still open it. Now they're **locked in a safe** (Vault).
4. We dropped a complicated way of recording history ("event sourcing"). Now we keep a simple diary you can only add to, never erase.
5. We picked a giant warehouse (BigQuery) for later, and we're organizing the order shelves by month from day one so the move is easy.
6. We picked which AI chef does what: Claude thinks and writes, Gemini watches videos.
7. We added a receipt book (Langfuse) so we know what each brand costs us in AI.
8. We stopped saying "this OR that." We chose Supabase Storage and Trigger.dev.
9. Doorbells (webhooks) now just write down "someone rang" and hand it to the kitchen. One big brand can't hog the kitchen.

**How Neil can check it worked:** Open `Commerce_Growth_PRD_v4.docx` in the Meravo Project and look at section 7. The table has the new choices.
**Anything scary or important?** Nothing is built yet, so nothing can break. The biggest risk is still TikTok saying "yes" to API access. That's why the plan starts with CSV uploads.
**Next step:** Set up your computer and accounts (Build Guide, Part 1).
