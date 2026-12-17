import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * The product is a heavily authenticated, dynamic application
   * (sessions, live rooms, real-time results). Full-route cache components
   * would force Suspense around every authenticated read with no benefit,
   * so caching stays opt-in via `"use cache"` where it genuinely helps.
   */
  cacheComponents: false,
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.r2.cloudflarestorage.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "**.githubusercontent.com" },
    ],
    // Low-end devices: keep the client bundle lean
    formats: ["image/avif", "image/webp"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
