import type { MetadataRoute } from "next";
import { listPublicExams, listPublicSubjects } from "@/lib/public-bank";
import { listClassrooms } from "@/lib/classrooms";
import { listLibrary } from "@/lib/library";

/**
 * Public, indexable routes. Everything under (app) sits behind auth and
 * would waste Google's crawl budget. /past-questions pages are the organic
 * search surface: hub + every exam + every subject, with live counts.
 *
 * DB failure degrades to the static route list — a sitemap that is briefly
 * smaller is better than a 500 that drops every URL from Google's queue.
 */
const BASE = "https://studyforge.xyz";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const routes: MetadataRoute.Sitemap = [
    { url: BASE, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${BASE}/past-questions`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${BASE}/classrooms`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE}/library`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${BASE}/help`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/register`, lastModified: now, changeFrequency: "yearly", priority: 0.5 },
    { url: `${BASE}/login`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
  ];
  try {
    const exams = await listPublicExams();
    for (const e of exams) {
      routes.push({
        url: `${BASE}/past-questions/${e.slug}`,
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.8,
      });
      const subjects = await listPublicSubjects(e.id, 60);
      for (const s of subjects) {
        routes.push({
          url: `${BASE}/past-questions/${e.slug}/${s.slug}`,
          lastModified: now,
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
    }
  } catch {
    /* DB unavailable — static routes still ship */
  }
  try {
    for (const c of await listClassrooms()) {
      routes.push({ url: `${BASE}/classrooms/${c.slug}`, lastModified: now, changeFrequency: "weekly", priority: 0.7 });
    }
    for (const t of await listLibrary()) {
      routes.push({ url: `${BASE}/library/${t.slug}`, lastModified: now, changeFrequency: "monthly", priority: 0.6 });
    }
  } catch {
    /* DB unavailable — static routes still ship */
  }
  return routes;
}
