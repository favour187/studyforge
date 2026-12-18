import { NextRequest } from "next/server";
import { created, handler, HttpError, rateLimit, rateLimitResponse } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES, putObject } from "@/lib/media";

export const runtime = "nodejs";

/**
 * POST /api/media — store an image and get back a stable URL.
 *
 * The URL is same-origin (`/api/media/<key>`) in every environment, so an
 * image dropped into a whiteboard or a profile keeps working if the storage
 * backend behind it changes.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(`media:${user.id}`, 30, 60_000))) return rateLimitResponse();

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Send the image as multipart form data.", "bad_form");
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    throw new HttpError(400, "Attach an image in the `file` field.", "bad_file");
  }

  const ext = UPLOAD_TYPES[file.type];
  if (!ext) {
    throw new HttpError(
      415,
      "Only JPEG, PNG, WebP, GIF or SVG images can be uploaded.",
      "bad_type",
    );
  }
  if (file.size === 0) throw new HttpError(400, "That file is empty.", "empty_file");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new HttpError(413, "Images must be 5 MB or smaller.", "too_large");
  }

  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const key = `uploads/${user.id}/${Date.now()}-${id}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  await putObject(key, bytes, file.type);

  return created({
    url: `/api/media/${key}`,
    key,
    size: file.size,
    contentType: file.type,
  });
});
