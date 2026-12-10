import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Memoises components automatically, so a parent redrawing doesn't redraw everything under it (measured: see
  // .claude/docs/changelog.md, v0.9.0). The code follows its rules (eslint react-hooks).
  reactCompiler: true,
  // The renderer's headless browser loads caption fonts from another origin.
  async headers() {
    return [{ source: "/fonts/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] }];
  },
  partialPrefetching: true,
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
