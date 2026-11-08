"use client";

import { useEffect } from "react";

/** Opens the collapsed section that holds the #target from the link (e.g. /data#google_campaigns), then scrolls to it. */
export function HashOpener() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      const d = el?.closest("details");
      if (d && !d.open) d.open = true;
      el?.scrollIntoView({ block: "start" });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
