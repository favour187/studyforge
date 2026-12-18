/**
 * Media storage.
 *
 * Production writes to the `MEDIA` R2 bucket bound in wrangler.jsonc. During
 * `next dev` there is no binding, so objects land in `public/uploads` and are
 * served back off disk — the API surface (`/api/media/<key>`) is identical in
 * both environments, so stored URLs never have to be rewritten.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type StoredObject = {
  body: ReadableStream | Buffer;
  contentType: string;
  size: number;
};

type R2Object = {
  body: ReadableStream;
  size: number;
  httpMetadata?: { contentType?: string };
};

type R2Bucket = {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView,
    opts?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2Object | null>;
};

const LOCAL_ROOT = path.join(process.cwd(), "public");

/** The R2 binding only exists inside the Workers runtime. */
export async function getMediaBucket(): Promise<R2Bucket | null> {
  try {
    const mod = (await import("@opennextjs/cloudflare")) as unknown as {
      getCloudflareContext?: () => { env?: Record<string, unknown> };
    };
    return (mod.getCloudflareContext?.()?.env?.MEDIA as R2Bucket | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function putObject(key: string, data: Buffer, contentType: string): Promise<void> {
  const bucket = await getMediaBucket();
  if (bucket) {
    await bucket.put(key, new Uint8Array(data), { httpMetadata: { contentType } });
    return;
  }
  const target = path.join(LOCAL_ROOT, key);
  if (!target.startsWith(LOCAL_ROOT)) throw new Error("Invalid media key");
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);
}

export async function getObject(key: string): Promise<StoredObject | null> {
  const bucket = await getMediaBucket();
  if (bucket) {
    const obj = await bucket.get(key);
    if (!obj) return null;
    return {
      body: obj.body,
      contentType: obj.httpMetadata?.contentType ?? "application/octet-stream",
      size: obj.size,
    };
  }
  const target = path.join(LOCAL_ROOT, key);
  if (!target.startsWith(LOCAL_ROOT)) return null;
  try {
    const data = await readFile(target);
    return {
      body: data,
      contentType: contentTypeFor(key),
      size: data.length,
    };
  } catch {
    return null;
  }
}

const EXT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  avif: "image/avif",
};

function contentTypeFor(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPES[ext] ?? "application/octet-stream";
}

/** Upload extensions we accept, keyed by the MIME type the browser reports. */
export const UPLOAD_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Reject traversal and absolute paths before anything touches storage. */
export function sanitizeKey(raw: string): string | null {
  const key = raw.replace(/^\/+/, "").trim();
  if (!key) return null;
  if (key.includes("..") || key.includes("\0") || key.startsWith(".")) return null;
  if (!/^[A-Za-z0-9/_\-.]+$/.test(key)) return null;
  return key;
}
