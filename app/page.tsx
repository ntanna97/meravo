import Image from "next/image";
import Link from "next/link";
import localFont from "next/font/local";
import { Wordmark } from "@/components/identity";
import { DemoButton } from "@/app/demo/demo-button";
import { LandingMotion } from "@/components/landing-motion";
import creator1 from "@/public/images/ugc/creator-1.webp";
import creator2 from "@/public/images/ugc/creator-2.webp";
import creator3 from "@/public/images/ugc/creator-3.webp";
import "./landing.css";

// Public page. Audience: the CMO / VP Marketing of a beauty or personal-care brand deciding
// whether Meravo deserves a place in how their team runs TikTok Shop.
// Art direction: "Colour chapters" (tasteskill v2). Each section is one day of the week Meravo
// runs for a brand, in its own flat colour. Creators, handles and numbers are illustrative
// sample data (see public/images/ARTWORK.md) and are labelled as such on the page.

// Bricolage Grotesque (variable, SIL Open Font License, app/fonts/bricolage-OFL.txt).
// Used on this public page only; the workspace keeps its own type.
const grotesk = localFont({
  src: [{ path: "./fonts/bricolage-grotesque-variable.woff2", weight: "200 800", style: "normal" }],
  variable: "--font-grotesk",
  display: "swap",
});

// One sample product ($28 serum). Sales = orders × $28; per 1,000 views = sales ÷ views × 1,000.
// Ranked by views: curls, dan, mara. Ranked by sales: mara, dan, curls.
const clips = [
  { id: "mara", img: creator1, handle: "@mara.skinnotes", hook: "Day 3 of the serum, no filter", views: "148,000", orders: 214, sales: "$5,992", perK: "$40", viewRank: 3, salesRank: 1 },
  { id: "dan", img: creator3, handle: "@dan.resets", hook: "Guys, stop skipping this step", views: "236,000", orders: 158, sales: "$4,424", perK: "$19", viewRank: 2, salesRank: 2 },
  { id: "curls", img: creator2, handle: "@curlsandspf", hook: "The SPF I actually reapply", views: "412,000", orders: 132, sales: "$3,696", perK: "$9", viewRank: 1, salesRank: 3 },
];

const heroClips = [clips[0], clips[2], clips[1]];

const sources = ["Seller Center", "Ads Manager", "Shopify", "Amazon Seller Central", "TikTok Shop sold counts", "Creative Center"];

// The sales-per-1,000 ranking: kinds of video, sample week. Lift = per-1,000 ÷ the $25 average.
const styles = [
  { name: "Problem first, texture in two seconds", videos: 9, perK: 41, lift: 1.6, img: creator1 },
  { name: "Day-3 honest check-in", videos: 7, perK: 33, lift: 1.3, img: creator2 },
  { name: "Routine with the step people skip", videos: 8, perK: 27, lift: 1.1, img: creator3 },
  { name: "Unboxing", videos: 8, perK: 14, lift: 0.6, img: null },
  { name: "Price first", videos: 6, perK: 9, lift: 0.4, img: null },
];

type Line = { k: string; v: string };
const week: { day: string; clause: string; status: string; lines: Line[] }[] = [
  {
    day: "Monday,",
    clause: "the brief lands.",
    status: "Waiting for approval",
    lines: [{ k: "Will this sell?", v: "1.6× your average" }, { k: "Confidence", v: "Medium · 38 videos" }],
  },
  {
    day: "Tuesday,",
    clause: "creators take it.",
    status: "Approved by Ana R.",
    lines: [{ k: "Will this sell?", v: "1.6× your average" }, { k: "Creators", v: "4 matched · 2 said yes" }, { k: "Samples", v: "2 shipped" }],
  },
  {
    day: "Thursday,",
    clause: "the sales show up.",
    status: "2 of 2 posted",
    lines: [{ k: "Creators", v: "4 matched · 2 said yes" }, { k: "Sold count", v: "3.4× the next day" }, { k: "Orders credited", v: "214 to @mara.skinnotes" }],
  },
  {
    day: "Monday again,",
    clause: "a test settles it.",
    status: "Proven · fund it",
    lines: [{ k: "Test", v: "MRV-4K7Q2D, locked Nov 12" }, { k: "Result", v: "+38% sales per 1,000 views" }, { k: "Next week", v: "$1,200 behind this brief" }],
  },
];

const questions = [
  { q: "Do we need TikTok API access to start?", a: "No. Start with the exports your team already pulls from Seller Center and Ads Manager. Connections come later, once TikTok approves them." },
  { q: "How does Meravo know which video caused a sale?", a: "It lines up your sales by video with when each video went live, and watches public sold counts for jumps in the days after a post. Then a test with a held-back group settles whether the video really caused the lift." },
  { q: "Will Meravo post, message creators or spend for us?", a: "Never on its own. It prepares the work and the evidence. Your team approves and presses the button." },
  { q: "What do we upload on day one?", a: "Your product list and the last 30 days of TikTok Shop video and order exports. Drop them on one page and Meravo works out which file is which." },
  { q: "How soon is the first brief?", a: "The same day you upload. After that, three new briefs arrive every Monday, each with the videos that prove it." },
  { q: "How is this different from TikTok Shop analytics tools?", a: "Analytics tools show what's trending across the market. Meravo starts from your products, your claims and your sales to decide what your brand should make and fund next, with the reasoning attached." },
  { q: "Is it only for skincare?", a: "Meravo starts with beauty and personal care, where claims rules are strictest. The public market tracker covers skincare today; everything built on your own sales works in any category." },
  { q: "Who can see our data?", a: "Only the people you invite to your brand's workspace. Each brand is sealed off from every other, and shopper names, phones and addresses are never collected." },
];

export default function Home() {
  return (
    <div className={`landing ${grotesk.variable}`}>
      <LandingMotion />
      <a className="skip-link" href="#main-content">Skip to content</a>

      <header className="lp-header">
        <Wordmark />
        <nav aria-label="Main navigation">
          <a href="#week" className="lp-link lp-hide-phone">How it works</a>
          <a href="#questions" className="lp-link lp-hide-phone">Questions</a>
          <Link href="/login" className="lp-link">Sign in</Link>
        </nav>
      </header>

      <main id="main-content">
        {/* Hero: one giant petal from the Meravo rosette, cropped by the right edge, carrying the creator videos. */}
        <section className="lp-hero" aria-labelledby="hero-heading" data-loop>
          <div className="lp-hero-copy">
            <h1 id="hero-heading" className="lp-display">
              Know which video
              <br />
              sold it.
            </h1>
            <p className="lp-lead">
              Meravo reads your TikTok Shop orders, creator videos and ads, then tells your team what to film next and what has earned budget.
            </p>
            <div className="lp-hero-action">
              <DemoButton className="lp-button" label="Try the demo brand" />
              <p className="lp-note">No sign-up. Eight weeks of sample beauty-brand data.</p>
            </div>
          </div>
          <div className="lp-hero-phones" aria-label="Three sample creator videos with their sales per 1,000 views">
            <div className="lp-petal" aria-hidden="true" />
            {heroClips.map((c, i) => (
              <figure key={c.id} className={`lp-phone lp-phone-${i + 1}`}>
                <div className="lp-phone-frame">
                  <Image src={c.img} alt={`Sample creator video: ${c.hook}`} fill sizes="(max-width: 760px) 30vw, 252px" priority />
                  <span className="lp-phone-hook">{c.hook}</span>
                  <figcaption>
                    <span>{c.handle}</span>
                    <strong>{c.perK} per 1,000 views</strong>
                  </figcaption>
                </div>
              </figure>
            ))}
          </div>
        </section>

        {/* Showcase: the one control the product turns on, at poster size. Works without script (radio + :has). */}
        <section className="lp-rank" aria-labelledby="rank-heading">
          <div className="lp-rank-copy" data-reveal>
            <h2 id="rank-heading" className="lp-head">
              Ranked by <span className="lp-when-views">views</span>
              <span className="lp-when-sales">sales</span>
            </h2>
            <p className="lp-body lp-when-views">This is what most tools show you. The loudest video wins, and your budget follows it.</p>
            <p className="lp-body lp-when-sales">Meravo counts the orders each video brought in. The quietest of the three sold the most.</p>
            <p className="lp-small">Sample creators and numbers, one $28 serum.</p>
          </div>
          <div className="lp-rank-list" data-reveal style={{ ["--d" as string]: "90ms" }}>
            <ol className="lp-ranking" aria-live="polite">
              {clips.map((c) => (
                <li key={c.id} style={{ ["--views" as string]: c.viewRank, ["--sales" as string]: c.salesRank }}>
                  <span className="lp-ranking-thumb">
                    <Image src={c.img} alt="" fill sizes="56px" />
                  </span>
                  <span className="lp-ranking-name">{c.handle}</span>
                  <span className="lp-ranking-figure lp-when-views">{c.views} views</span>
                  <span className="lp-ranking-figure lp-when-sales">{c.sales} · {c.orders} orders</span>
                </li>
              ))}
            </ol>
          </div>
          <fieldset className="lp-switch" data-ui>
            <legend className="sr-only">Rank the videos by</legend>
            <input className="lp-radio" type="radio" name="rank" id="rank-views" defaultChecked />
            <input className="lp-radio" type="radio" name="rank" id="rank-sales" />
            <label htmlFor="rank-views">Views</label>
            <label htmlFor="rank-sales">Sales</label>
          </fieldset>
        </section>

        {/* The house number, as a ranking: which styles of video sold the most per 1,000 views this week. */}
        <section className="lp-board" aria-labelledby="board-heading">
          <div className="lp-board-copy" data-reveal>
            <h2 id="board-heading" className="lp-head">Sales per 1,000&nbsp;views</h2>
            <p className="lp-body">
              The one number Meravo ranks everything by. Views tell you who was loud; this tells you which kind of video sold, so the
              next brief copies the right thing.
            </p>
            <p className="lp-small">Sample week, one $28 serum, 38 videos.</p>
          </div>
          <ol className="lp-board-list" data-reveal style={{ ["--d" as string]: "90ms" }}>
            {styles.map((st, i) => (
              <li key={st.name} style={{ ["--w" as string]: `${Math.round((st.perK / styles[0].perK) * 100)}%` }}>
                <span className="lp-board-rank">{i + 1}</span>
                <span className="lp-board-thumb">{st.img ? <Image src={st.img} alt="" fill sizes="32px" /> : null}</span>
                <span className="lp-board-name">
                  {st.name}
                  <small>{st.videos} videos</small>
                </span>
                <span className="lp-board-figure">
                  <b>${st.perK}</b>
                  <small className={st.lift >= 1 ? "is-up" : "is-down"}>{st.lift.toFixed(1)}×</small>
                </span>
                <span className="lp-board-bar" aria-hidden="true" />
              </li>
            ))}
          </ol>
          <p className="lp-board-sources" data-reveal>
            Read from the exports your team already pulls: {sources.slice(0, -1).join(", ")} and {sources.at(-1)}. No API access needed on day one.
          </p>
        </section>

        {/* How it works: one brief card, further along in each field. */}
        <section id="week" className="lp-week" aria-labelledby="week-heading">
          {week.map((w, i) => (
            <div key={w.day} className={`lp-day lp-day-${i + 1}`}>
              {i === 0 && <h2 id="week-heading" className="lp-week-heading">One brief, one week</h2>}
              <article className="lp-card" data-ui data-reveal style={{ ["--d" as string]: `${i * 80}ms` }}>
                <p className="lp-card-top">
                  <span>Brief 1 of 3</span>
                  <span>Week of Nov 9</span>
                </p>
                <h3 className="lp-card-title">Open on the problem. Show the texture in two seconds.</h3>
                <dl>
                  {w.lines.map((l) => (
                    <div key={l.k}>
                      <dt>{l.k}</dt>
                      <dd>{l.v}</dd>
                    </div>
                  ))}
                </dl>
                <p className={`lp-card-status${i === 3 ? " is-done" : ""}`}>{w.status}</p>
              </article>
              <p className="lp-clause">
                <span>{w.day}</span> {w.clause}
              </p>
            </div>
          ))}
        </section>

        {/* The controls a brand, legal and finance review asks about, each shown as the record Meravo keeps. */}
        <section className="lp-guards" aria-labelledby="guards-heading">
          <h2 id="guards-heading" className="lp-head lp-guards-heading" data-reveal>Ready for legal review</h2>
          <ul className="lp-records">
            <li className="lp-record lp-record-claims" data-reveal>
              <p className="lp-record-title">Unbacked claims never reach a draft.</p>
              <div className="lp-paper">
                <p className="lp-paper-top"><span>Brief 2 of 3 · Dew Serum</span><span>Safety check</span></p>
                <p className="lp-paper-line">&ldquo;My skin felt <del>clinically proven</del> smoother by day 7.&rdquo;</p>
                <p className="lp-paper-note">Removed: no study on file. Taken out of 3 drafts last week.</p>
              </div>
            </li>
            <li className="lp-record lp-record-signoff" data-reveal style={{ ["--d" as string]: "70ms" }}>
              <p className="lp-record-title">Nothing posts, sends or spends alone.</p>
              <div className="lp-paper">
                <p className="lp-paper-top"><span>Invitation to @mara.skinnotes</span><span>Email</span></p>
                <p className="lp-paper-line">&ldquo;Loved your day-3 serum check-in. Would you try Dew Serum on the same idea? 15% commission.&rdquo;</p>
                <p className="lp-paper-stamp">Approved by Ana R. · Nov 9, 09:14</p>
              </div>
            </li>
            <li className="lp-record lp-record-lock" data-reveal style={{ ["--d" as string]: "140ms" }}>
              <p className="lp-record-title">Test plans lock before money moves.</p>
              <div className="lp-paper">
                <p className="lp-paper-top"><span>Test MRV-4K7Q2D</span><span>Sealed Nov 12</span></p>
                <dl className="lp-paper-facts">
                  <div><dt>Budget</dt><dd>$1,200 max</dd></div>
                  <div><dt>Window</dt><dd>14 days</dd></div>
                  <div><dt>Fingerprint</dt><dd>3f9a…c21e</dd></div>
                </dl>
                <p className="lp-paper-note">Changes refused after sealing, admins included.</p>
              </div>
            </li>
            <li className="lp-record lp-record-log" data-reveal>
              <p className="lp-record-title">Every decision stays on the record.</p>
              <div className="lp-paper">
                <ol className="lp-paper-log">
                  <li><time>Nov 9</time> Ana R. approved brief 1 of 3</li>
                  <li><time>Nov 10</time> Leo M. sent the invitation to @dan.resets</li>
                  <li><time>Nov 12</time> Ana R. sealed test MRV-4K7Q2D</li>
                </ol>
                <p className="lp-paper-note">Entries are added, never rubbed out.</p>
              </div>
            </li>
            <li className="lp-record lp-record-privacy" data-reveal style={{ ["--d" as string]: "70ms" }}>
              <p className="lp-record-title">Shopper names and addresses stay out.</p>
              <div className="lp-paper">
                <p className="lp-paper-top"><span>orders-oct.csv</span><span>Read in your browser</span></p>
                <p className="lp-paper-cols">
                  {["Order ID", "Date", "SKU", "Quantity", "Price"].map((c) => <span key={c}>{c}</span>)}
                  {["Name", "Phone", "Address"].map((c) => <del key={c}>{c}</del>)}
                </p>
                <p className="lp-paper-note">The file itself is never stored.</p>
              </div>
            </li>
          </ul>
        </section>

        <section id="questions" className="lp-faq" aria-labelledby="questions-heading">
          <h2 id="questions-heading" className="lp-head lp-faq-heading" data-reveal>Questions, answered</h2>
          <div className="lp-faq-list" data-reveal style={{ ["--d" as string]: "90ms" }}>
            {questions.map((x, i) => (
              <details key={x.q} name="faq" open={i === 1}>
                <summary>
                  {x.q}
                  <span className="lp-plus" aria-hidden="true" />
                </summary>
                <p>{x.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Close: the product's first step, already open. */}
        <section className="lp-start" aria-labelledby="start-heading">
          <div className="lp-start-copy" data-reveal>
            <h2 id="start-heading" className="lp-display lp-start-heading">
              Start with
              <br />
              one SKU.
            </h2>
            <p className="lp-body">Drop in your last 30 days of exports. Your first brief is ready the same day.</p>
          </div>
          <div className="lp-dialog" data-ui data-reveal style={{ ["--d" as string]: "120ms" }} role="group" aria-labelledby="dialog-title">
            <p id="dialog-title" className="lp-dialog-title">Open Meravo</p>
            <fieldset className="lp-segments">
              <legend className="sr-only">Start with</legend>
              <input className="lp-radio" type="radio" name="route" id="route-demo" defaultChecked />
              <input className="lp-radio" type="radio" name="route" id="route-own" />
              <label htmlFor="route-demo">The demo brand</label>
              <label htmlFor="route-own">Our own data</label>
            </fieldset>
            <div className="lp-route lp-route-demo">
              <p>Demo Beauty Co., with eight weeks of TikTok Shop sales, briefs, creators and a finished A/B test. Look around; nothing is sent or spent.</p>
              <DemoButton className="lp-button lp-button-wide" label="Try the demo brand" />
            </div>
            <div className="lp-route lp-route-own">
              <p>Create an account with your work email. Once we approve it, upload your exports on one page and Meravo sorts them for you.</p>
              <Link href="/login" className="lp-button lp-button-wide">Create an account</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <ol className="lp-loop" aria-label="Every week with Meravo" data-reveal>
          {week.map((w, i) => (
            <li key={w.day} className={`lp-loop-${i + 1}`}>
              <p><span>{w.day}</span> {w.clause}</p>
            </li>
          ))}
        </ol>
        <div className="lp-footer-sign">
          <Wordmark />
          <p>Then it starts again, with what the test proved.</p>
        </div>
        <div className="lp-footer-grid">
          <div>
            <p className="lp-footer-label">Meravo</p>
            <a href="#week" className="lp-link">How it works</a>
            <a href="#questions" className="lp-link">Questions</a>
          </div>
          <div>
            <p className="lp-footer-label">Your workspace</p>
            <Link href="/login" className="lp-link">Sign in</Link>
            <Link href="/login" className="lp-link">Create an account</Link>
          </div>
          <p className="lp-footer-legal">Growth for beauty brands on TikTok Shop. Independent: not affiliated with or endorsed by TikTok.</p>
        </div>
        <p className="lp-footer-bottom">
          <span>© 2026 Meravo</span>
          <a href="#main-content" className="lp-link">Back to top</a>
        </p>
      </footer>
    </div>
  );
}
