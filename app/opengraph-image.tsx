import { ImageResponse } from "next/og";

export const alt = "Meravo: what sells on TikTok Shop, and why";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Social share card in the brand palette: oxblood, cream, one teal signal.
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#61263b",
          color: "#fbf3e8",
          padding: "72px 80px",
          fontFamily: "Georgia, serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 40 }}>
          <span style={{ color: "#f3e6a3", fontSize: 44 }}>✦</span> meravo
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 84, lineHeight: 1.02, letterSpacing: -2 }}>What sells on TikTok Shop, and why.</div>
          <div style={{ fontSize: 28, color: "#e7c8ce", fontFamily: "sans-serif" }}>
            Weekly briefs, creator matching and tests for beauty brands.
          </div>
        </div>
      </div>
    ),
    size,
  );
}
