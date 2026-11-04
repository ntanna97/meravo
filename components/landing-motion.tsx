"use client";

import { useEffect } from "react";

/**
 * Motion helpers for the public homepage only.
 * - Adds `js` to <html> so reveal styles apply only when this script runs (no-JS visitors see everything).
 * - Reveals [data-reveal] blocks once as they enter the viewport.
 * - Pauses the sources marquee and the hero drift while they are off screen.
 * Reduced motion is handled in CSS: every travel lives inside `prefers-reduced-motion: no-preference`.
 */
export function LandingMotion() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("js");

    const reveal = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            reveal.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.1 },
    );
    const blocks = document.querySelectorAll("[data-reveal]");
    blocks.forEach((el) => {
      // Anything already on screen at load is shown at once (nothing above the fold waits for scroll).
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.88) el.classList.add("is-in");
      else reveal.observe(el);
    });

    const loops = new IntersectionObserver((entries) => {
      for (const e of entries) e.target.classList.toggle("is-paused", !e.isIntersecting);
    });
    document.querySelectorAll("[data-loop]").forEach((el) => loops.observe(el));

    return () => {
      reveal.disconnect();
      loops.disconnect();
      root.classList.remove("js");
    };
  }, []);
  return null;
}
