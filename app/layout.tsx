import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// One typeface across Meravo: Bricolage Grotesque (variable: weight, width and optical size; SIL Open Font
// License, app/fonts/bricolage-OFL.txt). Has tabular figures for every number in the workspace.
const app = localFont({
  src: [{ path: "./fonts/bricolage-grotesque-variable.woff2", weight: "200 800", style: "normal" }],
  variable: "--font-app",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Meravo",
  description:
    "The growth system for beauty brands on TikTok Shop: weekly creative briefs from what sells, creator activation and tests you can trust.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${app.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
