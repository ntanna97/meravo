import type { Metadata } from "next";
import localFont from "next/font/local";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import "./editorial.css";
import "./marketing.css";

const editorial = localFont({
  src: [
    { path: "./fonts/bodoni-moda-medium.ttf", weight: "500", style: "normal" },
    { path: "./fonts/bodoni-moda-italic.ttf", weight: "400", style: "italic" },
  ],
  variable: "--font-bodoni",
  display: "swap",
});
const sans = localFont({
  src: [
    { path: "./fonts/manrope-regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/manrope-semibold.ttf", weight: "600", style: "normal" },
  ],
  variable: "--font-manrope",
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
      className={`${sans.variable} ${editorial.variable} ${GeistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
