/**
 * The Books Library — every prescribed text per exam with a study guide.
 * Copyright discipline: full text is stored ONLY for public-domain works
 * (Shakespeare, pre-1930 poems). Copyrighted novels get guides, facts and
 * drills — never the book itself. That keeps the product legitimate.
 */
import { withCatalogFallback, snap } from "@/lib/catalog-fallback";
import { query, queryOne } from "@/lib/db";

export type LibraryText = {
  id: string;
  slug: string;
  exam_slug: string;
  category: string;
  title: string;
  author: string;
  year_from: number;
  year_to: number;
  summary_md: string;
  public_domain: number;
  full_text: string | null;
  /** Hub rows carry the flag instead of the whole book. */
  has_full?: number | boolean;
  source_url: string | null;
  sort: number;
};

export async function listLibrary(): Promise<LibraryText[]> {
  // full_text is heavy (whole novels) — the hub only needs to know it exists.
  return withCatalogFallback(
    () =>
      query<LibraryText>(
        `SELECT id, slug, exam_slug, category, title, author, year_from, year_to,
                summary_md, public_domain, source_url, sort,
                (full_text IS NOT NULL) AS has_full
           FROM library_texts ORDER BY exam_slug, sort, title LIMIT 200`,
      ),
    () => snap.library() as unknown as LibraryText[],
    { emptyIsMiss: true },
  );
}

export async function getLibraryText(slug: string): Promise<LibraryText | null> {
  return withCatalogFallback(
    () => queryOne<LibraryText>(`SELECT * FROM library_texts WHERE slug = ?1`, [slug]),
    () => snap.libraryText(slug) as unknown as LibraryText | null,
    { emptyIsMiss: true },
  );
}
