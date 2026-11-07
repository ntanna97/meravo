import { ImageResponse } from "next/og";

export const alt = "Meravo: know which video sold it";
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
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 40 }}>
          <svg width="40" height="40" viewBox="0 0 24 24"><path d="M12 2c.6 4.8 2.2 6.4 7 7-4.8.6-6.4 2.2-7 7-.6-4.8-2.2-6.4-7-7 4.8-.6 6.4-2.2 7-7z" fill="#f3e6a3" /></svg> meravo
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 84, lineHeight: 1.02, letterSpacing: -2 }}>Know which video sold it.</div>
          <div style={{ fontSize: 28, color: "#e7c8ce", fontFamily: "sans-serif" }}>
            Weekly briefs, creator matching and tests for beauty brands.
          </div>
        </div>
      </div>
    ),
    size,
  );
}
