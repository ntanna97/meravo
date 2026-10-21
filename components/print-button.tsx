"use client";

/** Opens the browser's print window, where "Save as PDF" makes the PDF. */
export function PrintButton({ label = "Download PDF" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="secondary-button print:hidden">
      {label}
    </button>
  );
}
