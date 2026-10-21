import Image from "next/image";
import { Icon } from "@/components/identity";
import creator1 from "@/public/images/ugc/creator-1.webp";
import creator2 from "@/public/images/ugc/creator-2.webp";
import creator3 from "@/public/images/ugc/creator-3.webp";

// A coded picture of the product: one weekly brief with the three creator videos behind it.
// Creators, handles and numbers are illustrative sample data (see public/images/ARTWORK.md).
const clips = [
  { img: creator1, handle: "@mara.skinnotes", hook: "Day 3 of the serum, no filter", perK: "$41", lift: "1.6×" },
  { img: creator2, handle: "@curlsandspf", hook: "The SPF I actually reapply", perK: "$33", lift: "1.3×" },
  { img: creator3, handle: "@dan.resets", hook: "Guys, stop skipping this step", perK: "$27", lift: "1.1×" },
];

export function BriefStage({ dark = false }: { dark?: boolean }) {
  return (
    <div className={`brief-stage${dark ? " brief-stage-dark" : ""}`} aria-label="Example of a Meravo weekly brief, with sample creators">
      <div className="stage-phones">
        {clips.map((c, i) => (
          <figure key={c.handle} className={`stage-phone stage-phone-${i + 1}`}>
            <Image src={c.img} alt="" fill sizes="(max-width: 760px) 34vw, 200px" priority={i === 0} />
            <span className="stage-hook">{c.hook}</span>
            <figcaption>
              <span className="stage-meta">
                <span>{c.handle}</span>
                <span className="num">{c.perK}<small>/1k views</small></span>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="stage-card">
        <p className="stage-kicker">
          <span>Brief 1 of 3 · Monday</span>
          <span className="stage-sample">Sample data</span>
        </p>
        <p className="stage-title">Open on the problem. Show the texture in the first two seconds.</p>
        <dl className="stage-stats">
          <div>
            <dt>Sales per 1,000 views</dt>
            <dd className="num">$41 <span>vs $19 typical</span></dd>
          </div>
          <div>
            <dt>Will this sell?</dt>
            <dd className="num">1.6× <span>medium confidence</span></dd>
          </div>
        </dl>
        <p className="stage-check"><Icon name="review" /> Uses verified claims only · 4 creators matched</p>
      </div>
    </div>
  );
}
