import Image from "next/image";
import Link from "next/link";
import { Wordmark, Icon } from "@/components/identity";
import { DemoButton } from "@/app/demo/demo-button";
import campaign from "@/public/images/meravo-campaign-still-life.png";

// Public page. Audience: the CMO / VP Marketing of a beauty or personal-care brand deciding
// whether Meravo deserves a place in how their team runs TikTok Shop.

const model = [
  {
    number: "01",
    label: "Launch",
    title: "Get every SKU TikTok Shop-ready.",
    text: "Bring products over from Shopify or Amazon. Meravo drafts the TikTok Shop listing, flags missing attributes and keeps every claim tied to its source, ready for Seller Center.",
    tag: "Launch kit / Listings / Claims",
  },
  {
    number: "02",
    label: "Create",
    title: "Brief what to film, every week.",
    text: "Three briefs every Monday, ranked by sales per 1,000 views across your own and your affiliates' videos, not by likes. Hooks, formats and demos your creators can shoot.",
    tag: "Weekly briefs / Content intelligence / Expert review",
  },
  {
    number: "03",
    label: "Activate",
    title: "Put the right creators on it.",
    text: "Affiliate creators matched to each brief, with the reasons and their own videos as evidence. Outreach, samples and posts tracked in one pipeline your team approves.",
    tag: "Creators / Outreach / Samples",
  },
  {
    number: "04",
    label: "Prove",
    title: "Fund what's proven, not what's loud.",
    text: "A/B tests with the plan locked before money moves, readouts that say “too close to call” when it is, and contribution margin by SKU after fees, product cost and ad spend.",
    tag: "Experiments / Economics",
  },
];

const governance = [
  { title: "Claims stay on-label", text: "Only verified, sourced claims reach the AI. Drug-style wording, unbacked “clinically proven” and invented numbers are blocked in code, not by prompt." },
  { title: "Nothing goes live without sign-off", text: "Listings, creator messages and test budgets each need a named approval. Meravo never posts, sends or spends on its own." },
  { title: "A record of every decision", text: "Approvals, edits and results are written to a history nobody can rewrite, so you can always see who decided what, and on what evidence." },
  { title: "Your data stays yours", text: "Each brand's workspace is sealed off from every other. Shopper names, phones and addresses are never collected from your order exports." },
];

const questions = [
  { q: "Do we need TikTok API access to start?", a: "No. Start with the exports your team already pulls from Seller Center and Ads Manager. Connections come later, once TikTok approves them." },
  { q: "Will Meravo post, message creators or spend for us?", a: "Never on its own. It prepares the work and the evidence. Your team approves and presses the button." },
  { q: "How is this different from TikTok Shop analytics tools?", a: "Analytics tools show what's trending across the market. Meravo works from your products, your claims and your sales to decide what your brand should make and fund next, with the reasoning attached." },
];

function BriefCard() {
  return (
    <div className="hero-brief" aria-label="Example of a Meravo weekly brief">
      <p className="hero-brief-kicker">Weekly brief · TikTok Shop · Example</p>
      <p className="hero-brief-title">Open on the problem. Show the texture in the first two seconds.</p>
      <dl className="hero-brief-stats">
        <div>
          <dt>Sales per 1,000 views</dt>
          <dd>$41 <span>vs $19 typical</span></dd>
        </div>
        <div>
          <dt>Creators to brief</dt>
          <dd>4 matched</dd>
        </div>
      </dl>
      <p className="hero-brief-check"><Icon name="review" /> Uses verified claims only</p>
    </div>
  );
}

export default function Home() {
  return (
    <div className="editorial-site">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <div className="edition-strip">
        <span>BUILT FOR TIKTOK SHOP</span>
        <span>BEAUTY &amp; PERSONAL CARE</span>
      </div>
      <header className="public-header">
        <Wordmark />
        <nav aria-label="Main navigation">
          <a className="process-link" href="#model">How it works</a>
          <Link href="/login" className="header-entry">Sign in <Icon name="arrow" /></Link>
        </nav>
      </header>

      <main id="main-content">
        <section className="atelier-hero" aria-labelledby="hero-heading">
          <div className="hero-copy">
            <p className="eyebrow">The growth system for beauty brands on TikTok Shop</p>
            <h1 id="hero-heading" className="hero-headline">
              What sells
              <br />
              on TikTok Shop,
              <br />
              and why.
            </h1>
            <p className="hero-description hero-description-lead">
              Meravo reads your TikTok Shop orders, creator videos and ad results, then tells your team what to film next, which
              creators to brief and which ideas have earned real budget.
            </p>
            <div className="hero-actions">
              <Link href="/login" className="primary-button">Open your workspace <Icon name="arrow" /></Link>
              <DemoButton className="secondary-button" label="Try the demo brand" />
            </div>
            <p className="hero-assurance">Every listing, creator message and dollar of test budget waits for your sign-off.</p>
          </div>
          <figure className="campaign-figure">
            <div className="campaign-image">
              <Image
                src={campaign}
                alt="Sculptural blush and oxblood beauty objects, a calla lily and burgundy satin in warm studio light"
                fill
                sizes="(max-width: 760px) 100vw, 52vw"
                preload
                placeholder="blur"
              />
            </div>
            <BriefCard />
          </figure>
        </section>

        <div className="perspective-ribbon" aria-label="What Meravo works from">
          <span>TikTok Shop orders</span>
          <span aria-hidden="true">✳</span>
          <span>Creator videos</span>
          <span aria-hidden="true">✳</span>
          <span>TikTok Ads</span>
          <span aria-hidden="true">✳</span>
          <span>Your claims &amp; brand rules</span>
        </div>

        <section id="model" className="brand-perspective" aria-labelledby="model-heading">
          <div className="perspective-intro">
            <p className="eyebrow">How it runs</p>
            <h2 id="model-heading">One loop, from listing to proof.</h2>
            <p>
              Most TikTok Shop teams stitch this together across Seller Center, Ads Manager, a creator spreadsheet and a lot of
              opinion. Meravo runs it as one weekly rhythm, and each round makes the next brief sharper.
            </p>
          </div>
          <div className="chapter-index">
            {model.map((m) => (
              <article className="chapter" key={m.number}>
                <span className="chapter-number">{m.number}</span>
                <div>
                  <p className="eyebrow">{m.label}</p>
                  <h3>{m.title}</h3>
                  <p className="chapter-description">{m.text}</p>
                  <span className="chapter-tag">{m.tag}</span>
                </div>
                <span />
              </article>
            ))}
          </div>
        </section>

        <section className="governance" aria-labelledby="governance-heading">
          <div className="governance-inner">
            <div className="governance-intro">
              <h2 id="governance-heading">Built to pass a brand, legal and finance review.</h2>
              <p>Beauty lives and dies on claims and trust. The controls are part of the product, not a policy document.</p>
            </div>
            <div className="governance-grid">
              {governance.map((g) => (
                <div key={g.title} className="governance-item">
                  <h3>{g.title}</h3>
                  <p>{g.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="questions" aria-labelledby="questions-heading">
          <h2 id="questions-heading">Questions marketing leaders ask first.</h2>
          <div className="questions-list">
            {questions.map((x) => (
              <details key={x.q}>
                <summary>{x.q}</summary>
                <p>{x.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="atelier-invitation">
          <h2>Plan your next TikTok Shop quarter on evidence.</h2>
          <p className="invitation-sub">Start with one hero SKU and your last 30 days of exports. Your first brief is ready the same day.</p>
          <div className="invitation-actions">
            <Link href="/login" className="invitation-link">Open your workspace <Icon name="arrow" /></Link>
            <DemoButton className="invitation-link invitation-demo" label="Or explore the demo brand →" />
          </div>
        </section>
      </main>

      <footer className="atelier-footer">
        <Wordmark />
        <span>Growth for beauty brands on TikTok Shop. Independent: not affiliated with or endorsed by TikTok.</span>
        <Link href="/login">Sign in <Icon name="arrow" /></Link>
      </footer>
    </div>
  );
}
