import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The MMM model lab is one self-contained page in public/; serve it at /lab.
  async rewrites() {
    return [{ source: "/lab", destination: "/mmm-lab.html" }];
  },
  partialPrefetching: true,
  // Skills data feeds are uploaded as parsed rows through a server action (up to 20,000 rows).
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
