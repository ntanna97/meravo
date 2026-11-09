"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Tables everywhere: a column whose cells are all numbers (money, counts, %, ×) is right-aligned,
// header included, so figures line up by their last digit. Runs on every page change and when a
// table appears later (filters, tabs). Purely visual: it only adds the "num" class.
const NUMBER = /^[\s(+\-−–~≈<>]*[$€£]?\s*[\d][\d,.\s]*\s*(%|×|x|k|K|m|M|pp|s|d)?\)?\s*$/;

function mark(root: ParentNode) {
  for (const table of root.querySelectorAll("table")) {
    const rows = [...table.querySelectorAll("tbody tr")] as HTMLTableRowElement[];
    if (!rows.length) continue;
    const cols = Math.max(...rows.map((r) => r.cells.length));
    for (let c = 1; c < cols; c++) {
      let numbers = 0;
      let filled = 0;
      for (const r of rows) {
        const text = r.cells[c]?.textContent?.trim() ?? "";
        if (!text || text === "—" || text === "-") continue;
        filled++;
        if (NUMBER.test(text)) numbers++;
      }
      if (!filled || numbers / filled < 0.8) continue;
      for (const r of rows) r.cells[c]?.classList.add("num");
      for (const h of table.querySelectorAll("thead tr")) (h as HTMLTableRowElement).cells[c]?.classList.add("num");
    }
  }
}

export function NumberColumns() {
  const pathname = usePathname();
  useEffect(() => {
    const main = document.getElementById("workspace-content") ?? document.body;
    mark(main);
    let queued = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => mark(main));
    });
    observer.observe(main, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(queued);
    };
  }, [pathname]);
  return null;
}
