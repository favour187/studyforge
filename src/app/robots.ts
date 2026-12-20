import type { MetadataRoute } from "next";

/**
 * Crawl policy. Authenticated areas and APIs stay out; the marketing site,
 * /help and the auth pages are open. Cloudflare's zone-level "content
 * signals" robots.txt also applies (it grants/restricts AI scraping) —
 * this file is the app's own policy on top.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/dashboard", "/onboarding", "/exams/", "/rooms/", "/communities", "/planner", "/profile", "/tutor", "/results/"] }],
    sitemap: "https://studyforge.xyz/sitemap.xml",
  };
}
