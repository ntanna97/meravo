import Image from "next/image";
import Link from "next/link";
import { Wordmark, Icon } from "@/components/identity";
import campaign from "@/public/images/meravo-campaign-still-life.png";

const chapters = [
  {
    number: "01",
    title: "Know your point of difference.",
    label: "The brand foundation",
    text: "Your products, your voice, your verified claims. A private brand memory that gives every creative decision its context.",
    tag: "Product truth / Brand memory",
  },
  {
    number: "02",
    title: "Find the signal in the culture.",
    label: "The creative intelligence",
    text: "Explore creative patterns and the people shaping them. Turn observations into considered hypotheses, with expert judgment in the loop.",
    tag: "Content intelligence / Creator fit",
  },
  {
    number: "03",
    title: "Make your next move mean more.",
    label: "The commercial clarity",
    text: "Give an idea a fair test. Bring results, orders and costs into focus, then carry what you learn into your next direction.",
    tag: "Experiments / Economics",
  },
];

export default function Home() {
  return (
    <div className="editorial-site">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <div className="edition-strip">
        <span>FOR THE BRANDS PEOPLE FEEL SOMETHING ABOUT.</span>
        <span>BEAUTY, WITH A POINT OF VIEW.</span>
      </div>
      <header className="public-header">
        <Wordmark />
        <nav aria-label="Main navigation">
          <a className="process-link" href="#approach">
            Our point of view
          </a>
          <Link href="/login" className="header-entry">
            Your workspace <Icon name="arrow" />
          </Link>
        </nav>
      </header>
      <main id="main-content">
        <section className="atelier-hero" aria-labelledby="hero-heading">
          <div className="hero-copy">
            <p className="eyebrow">
              A considered growth practice for beauty brands
            </p>
            <h1 id="hero-heading">
              For brands
              <br />
              with a <em>point</em>
              <br />
              of view<span className="headline-stop">.</span>
            </h1>
            <p className="hero-description">
              You bring the instinct. We bring the intelligence to turn your
              product truth, creative direction and creator partnerships into
              your next good move.
            </p>
            <Link href="/login" className="primary-button">
              Enter your brand world <Icon name="arrow" />
            </Link>
            <div className="hero-signature">
              <span className="signature-rule" />
              Good taste. Clear thinking. Growth with intention.
            </div>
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
            <div className="campaign-seal" aria-hidden="true">
              <span>INSTINCT</span>
              <span className="seal-flower">✳</span>
              <span>& INTELLIGENCE</span>
            </div>
            <figcaption>
              <span>THE MERAVO PERSPECTIVE</span>
              <span>01 / THE ART OF WHAT&apos;S NEXT</span>
            </figcaption>
          </figure>
        </section>
        <div className="perspective-ribbon" aria-label="Our connected approach">
          <span>Product truth</span>
          <span aria-hidden="true">✳</span>
          <span>Creative instinct</span>
          <span aria-hidden="true">✳</span>
          <span>Cultural signals</span>
          <span aria-hidden="true">✳</span>
          <span>Commercial clarity</span>
        </div>
        <section id="approach" className="brand-perspective">
          <div className="perspective-intro">
            <p className="eyebrow">THE PERSPECTIVE / 01—03</p>
            <h2>
              Your brand has a world.
              <br />
              <em>Let&apos;s help it grow.</em>
            </h2>
            <p>
              Beautiful brands deserve more than disconnected tools. Meravo
              brings the creative and the commercial into one thoughtful working
              rhythm.
            </p>
          </div>
          <div className="chapter-index">
            {chapters.map((chapter) => (
              <article className="chapter" key={chapter.number}>
                <span className="chapter-number">{chapter.number}</span>
                <div>
                  <p className="eyebrow">{chapter.label}</p>
                  <h3>{chapter.title}</h3>
                  <p className="chapter-description">{chapter.text}</p>
                  <span className="chapter-tag">{chapter.tag}</span>
                </div>
                <Icon name="arrow" />
              </article>
            ))}
          </div>
        </section>
        <section className="atelier-invitation">
          <div className="invitation-flower" aria-hidden="true">
            ✳
          </div>
          <p className="eyebrow">INSTINCT, MEET INTELLIGENCE.</p>
          <h2>
            A little more clarity.
            <br />
            <em>A world of possibility.</em>
          </h2>
          <p>
            A private workspace for your brand&apos;s next chapter.
            <br />
            Every decision stays yours.
          </p>
          <Link href="/login" className="invitation-link">
            Make yourself at home <Icon name="arrow" />
          </Link>
        </section>
      </main>
      <footer className="atelier-footer">
        <Wordmark />
        <span>A GROWTH PRACTICE. A POINT OF VIEW.</span>
        <Link href="/login">
          Your next chapter <Icon name="arrow" />
        </Link>
      </footer>
    </div>
  );
}
