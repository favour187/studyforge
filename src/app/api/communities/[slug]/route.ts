import { handler, HttpError } from "@/lib/api";

export const runtime = "nodejs";

/**
 * Community detail: community + its posts.
 * Reuses the handler in ./posts/route.ts so both endpoints stay in sync.
 */
export { GET } from "./posts/route";

/** Creating communities lives at POST /api/communities. */
export const POST = handler(async () => {
  throw new HttpError(405, "Method not allowed.", "method_not_allowed");
});
