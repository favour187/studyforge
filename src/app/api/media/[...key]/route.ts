import { NextRequest } from "next/server";
import { getObject, sanitizeKey } from "@/lib/media";

export const runtime = "nodejs";

/**
 * GET /api/media/<key> — serve a stored object.
 *
 * Keys are immutable (a new upload always gets a fresh key), so the response
 * can be cached forever at the edge.
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ key: string[] }> },
): Promise<Response> {
  const { key: parts } = await ctx.params;
  const key = sanitizeKey(Array.isArray(parts) ? parts.join("/") : String(parts ?? ""));
  if (!key) return new Response("Bad media key", { status: 400 });

  const obj = await getObject(key);
  if (!obj) return new Response("Not found", { status: 404 });

  return new Response(obj.body as BodyInit, {
    headers: {
      "Content-Type": obj.contentType,
      "Content-Length": String(obj.size),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
