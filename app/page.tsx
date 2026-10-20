import Link from "next/link";
import { Wordmark, Icon } from "@/components/identity";

export default function Home() {
  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="public-header">
        <Wordmark />
        <nav aria-label="Main navigation">
          <a className="process-link" href="#approach">
            The approach
          </a>
          <Link href="/login" className="secondary-button">
            Enter workspace <Icon name="arrow" />
          </Link>
        </nav>
      </header>
      <main id="main-content">
        <section className="landing-hero">
          <div>
            <p className="eyebrow">
              For beauty brands building what comes next
            </p>
            <h1>
              Good instincts.
              <br />
              <em>Better evidence.</em>
              <br />
              Real growth.
            </h1>
            <p>
              Turn product knowledge, creative signals and creator partnerships
              into a repeatable growth practice on TikTok Shop.
            </p>
            <div className="hero-actions">
              <Link href="/login" className="primary-button">
                Open your workspace <Icon name="arrow" />
              </Link>
              <a href="#approach" className="secondary-button">
                Explore the approach
              </a>
            </div>
            <div className="hero-footnote">
              Built around your brand. Every decision stays yours.
            </div>
          </div>
          <div
            className="growth-map"
            aria-label="Meravo workflow: product knowledge, creative experiments, measured outcomes"
          >
            <div className="map-heading">
              <h2>THE GROWTH PRACTICE</h2>
              <span>01 — 03</span>
            </div>
            <div className="map-card">
              <span className="eyebrow">01 / Foundation</span>
              <h3>Know what makes you different.</h3>
              <p>
                Your products, verified claims and brand voice. One shared
                source of context.
              </p>
            </div>
            <div className="map-line" aria-hidden="true">
              ↓
            </div>
            <div className="map-card">
              <span className="eyebrow">02 / Exploration</span>
              <h3>Find a signal. Test an idea.</h3>
              <p>
                Creative patterns → approved hypotheses → controlled
                experiments.
              </p>
            </div>
            <div className="map-line" aria-hidden="true">
              ↓
            </div>
            <div className="map-card map-card-dark">
              <span className="eyebrow">03 / Evidence</span>
              <h3>Learn what earns its place.</h3>
              <p>
                Measure outcomes. Understand costs. Put the learning into your
                next move.
              </p>
            </div>
          </div>
        </section>
        <section id="approach" className="landing-process">
          <div>
            <p className="eyebrow">A connected system, from signal to sale</p>
            <h2>
              Less guesswork.
              <br />A more considered way to grow.
            </h2>
            <div className="process-grid">
              <article>
                <span className="eyebrow">01 / Intelligence</span>
                <h3>Start with what you know.</h3>
                <p>
                  Build a private memory of your brand and products. Bring
                  creative patterns into focus, with expert review and verified
                  claims behind every idea.
                </p>
              </article>
              <article>
                <span className="eyebrow">02 / Activation</span>
                <h3>Give every idea a fair test.</h3>
                <p>
                  Approve creative directions, plan experiments and find
                  creators who fit. Keep budgets, messages and next steps under
                  human control.
                </p>
              </article>
              <article>
                <span className="eyebrow">03 / Measurement</span>
                <h3>Follow the evidence.</h3>
                <p>
                  Bring in test results, orders and ad spend. Understand what
                  happened, what it cost and what deserves another round.
                </p>
              </article>
            </div>
          </div>
        </section>
      </main>
      <footer className="public-footer">
        <span>Meravo — Growth, with evidence.</span>
        <span>Built for beauty. Designed for considered decisions.</span>
      </footer>
    </>
  );
}
