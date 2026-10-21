import Link from "next/link";
import { Wordmark, Icon } from "@/components/identity";
import { DemoButton } from "@/app/demo/demo-button";
import { BriefStage } from "@/components/brief-stage";

// Public page. Audience: the CMO / VP Marketing of a beauty or personal-care brand deciding
// whether Meravo deserves a place in how their team runs TikTok Shop.

const model = [
  {
    label: "Find",
    title: "See what's selling, and why",
    text: "Your orders, your affiliates' videos and the wider skincare market, broken down by hook, format and demo. Ranked by sales per 1,000 views.",
  },
  {
    label: "Make",
    title: "Three briefs every Monday",
    text: "What to film next, with the videos that prove it. Listings drafted for Seller Center with every claim tied to its source.",
  },
  {
    label: "Sell",
    title: "The right creators on each brief",
    text: "Matched affiliates with their own videos as evidence. Outreach, samples and posts tracked in one pipeline.",
  },
  {
    label: "Prove",
    title: "Fund what's proven, not what's loud",
    text: "Tests with the plan locked before money moves, and margin by SKU after fees, product cost and ad spend.",
  },
];

const governance = [
  { title: "Claims stay on-label", text: "Only verified, sourced claims reach the AI. Drug-style wording, unbacked “clinically proven” and invented numbers are blocked in code." },
  { title: "Nothing goes live without sign-off", text: "Listings, creator messages and test budgets each need a named approval. Meravo never posts, sends or spends on its own." },
  { title: "A record of every decision", text: "Approvals, edits and results go into a history nobody can rewrite: who decided what, and on what evidence." },
  { title: "Your data stays yours", text: "Each brand's workspace is sealed off from every other. Shopper names, phones and addresses are never collected." },
];

const questions = [
  { q: "Do we need TikTok API access to start?", a: "No. Start with the exports your team already pulls from Seller Center and Ads Manager. Connections come later, once TikTok approves them." },
  { q: "Will Meravo post, message creators or spend for us?", a: "Never on its own. It prepares the work and the evidence. Your team approves and presses the button." },
  { q: "How is this different from TikTok Shop analytics tools?", a: "Analytics tools show what's trending across the market. Meravo starts from your products, your claims and your sales to decide what your brand should make and fund next, with the reasoning attached." },
];

function ScoreExplainer() {
  const rows = [
    { name: "Hook", value: "Problem first", lift: "+24%", w: 48, n: "38 videos · your sales" },
    { name: "Format", value: "Talking to camera", lift: "+15%", w: 30, n: "61 videos · skincare market" },
    { name: "Demo", value: "Texture close-up", lift: "+11%", w: 22, n: "17 videos · your sales" },
    { name: "Call to action", value: "Link in basket", lift: "−4%", w: 8, n: "44 videos · skincare market", down: true },
  ];
  return (
    <div className="score-demo" aria-label="Example sell score breakdown with sample data">
      <p className="score-demo-head">
        <span className="num score-demo-big">1.4×</span>
        <span>
          Expected 40% more sales than your average per 1,000 views
          <small>Medium confidence · sample data</small>
        </span>
      </p>
      <ul>
        {rows.map((r) => (
          <li key={r.name}>
            <span><em>{r.name}</em> {r.value}</span>
            <span className="score-bar" aria-hidden="true"><span className={r.down ? "down" : ""} style={{ width: `${r.w}%` }} /></span>
            <span className="num">{r.lift}<small>{r.n}</small></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Home() {
  return (
    <div className="editorial-site">
      <a className="skip-link" href="#main-content">Skip to content</a>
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
            <p className="hero-tag">For beauty brands on TikTok Shop</p>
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
          <BriefStage />
        </section>

        <section id="model" className="loop" aria-labelledby="model-heading">
          <div className="loop-head">
            <h2 id="model-heading">One weekly loop, from what sells to proof.</h2>
            <p>
              Most TikTok Shop teams stitch this together across Seller Center, Ads Manager, a creator spreadsheet and a lot of
              opinion. Meravo runs it as one rhythm, and each round sharpens the next brief.
            </p>
          </div>
          <ol className="loop-steps">
            {model.map((m) => (
              <li key={m.label}>
                <span className="loop-label">{m.label}</span>
                <h3>{m.title}</h3>
                <p>{m.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="score-band" aria-labelledby="score-heading">
          <div className="score-band-inner">
            <div>
              <h2 id="score-heading">Every idea gets a sell score, with its working shown.</h2>
              <p>
                Before a creator films anything, Meravo checks how videos with the same hook, format and demo actually sold.
                You see each reason, how many videos sit behind it, and how sure the call is. Then a test settles it.
              </p>
            </div>
            <ScoreExplainer />
          </div>
        </section>

        <section className="governance" aria-labelledby="governance-heading">
          <div className="governance-inner">
            <div className="governance-intro">
              <h2 id="governance-heading">Built to pass a brand, legal and finance review.</h2>
              <p>Beauty lives and dies on claims and trust, so the controls are built into the product.</p>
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
