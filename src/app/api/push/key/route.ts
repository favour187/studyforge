import { handler, ok } from "@/lib/api";
import { env } from "@/lib/env";

export const runtime = "nodejs";

/**
 * The VAPID public key — browsers need it to create a push subscription.
 * Public by definition (the private half is a Worker secret), so no auth.
 */
export const GET = handler(async () => ok({ publicKey: env().VAPID_PUBLIC_KEY || null }));
