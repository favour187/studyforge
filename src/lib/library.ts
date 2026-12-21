/**
 * The Books Library — every prescribed text per exam with a study guide.
 * Copyright discipline: full text is stored ONLY for public-domain works
 * (Shakespeare, pre-1930 poems). Copyrighted novels get guides, facts and
 * drills — never the book itself. That keeps the product legitimate.
 */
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
  source_url: string | null;
  sort: number;
};

export async function listLibrary(): Promise<LibraryText[]> {
  return query<LibraryText>(
    `SELECT * FROM library_texts ORDER BY exam_slug, sort, title LIMIT 200`,
  );
}

export async function getLibraryText(slug: string): Promise<LibraryText | null> {
  return queryOne<LibraryText>(`SELECT * FROM library_texts WHERE slug = ?1`, [slug]);
}
