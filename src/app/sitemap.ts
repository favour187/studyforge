import type { MetadataRoute } from "next";

/**
 * Public, indexable routes only — everything under (app) sits behind auth
 * and would waste Google's crawl budget. Exam/subject hubs become public
 * content pages later; they get added here the day they ship.
 */
const BASE = "https://studyforge.xyz";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: BASE, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${BASE}/help`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/login`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE}/register`, lastModified: now, changeFrequency: "yearly", priority: 0.5 },
  ];
}
