import { NextRequest } from "next/server";
import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { loadRoomState } from "@/realtime/core";

export const runtime = "nodejs";

/**
 * GET /api/rooms/state?roomId=…
 * Server-rendered room state + degraded-mode refresh when the WebSocket is down.
 */
export const GET = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const roomId = req.nextUrl.searchParams.get("roomId");
  if (!roomId) throw new HttpError(400, "roomId is required.");
  const state = await loadRoomState(roomId, user.id);
  if (!state) throw new HttpError(404, "Room not found or you do not have access.", "not_found");
  return ok({ state });
});
