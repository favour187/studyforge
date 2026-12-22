import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { loadRoomState } from "@/realtime/core";
import { RoomWorkspace } from "@/components/room-workspace";

export const metadata: Metadata = { title: "Study room" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = (await getCurrentUser())!;

  const room = await queryOne<{ id: string; code: string; owner_id: string; visibility: string; archived_at: Date | null }>(
    `SELECT id, code, owner_id, visibility, archived_at FROM study_rooms WHERE id = ?1`,
    [id],
  );
  if (!room) notFound();

  const membership = await queryOne<{ status: string; role: "owner" | "moderator" | "participant" }>(
    `SELECT status, role FROM room_participants WHERE room_id = ?1 AND user_id = ?2`,
    [id, user.id],
  );

  const isOwner = room.owner_id === user.id;
  const isActiveMember = membership?.status === "active";
  const canView = isActiveMember || isOwner || room.visibility === "public";
  // Only the host (or a moderator) may approve drawing requests.
  const isHost = isOwner || membership?.role === "moderator";

  if (!canView) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-xl font-semibold">This is a private room</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Enter the 6-digit code to join, or ask the host for an invite link.
        </p>
        <Link href="/rooms" className="btn btn-primary mt-5 inline-flex">
          Enter a room code
        </Link>
      </div>
    );
  }

  if (room.archived_at) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-xl font-semibold">This room has been archived</h1>
        <p className="mt-2 text-sm text-ink-muted">The host closed it. Start a fresh one to keep studying.</p>
        <Link href="/rooms" className="btn btn-primary mt-5 inline-flex">
          Back to rooms
        </Link>
      </div>
    );
  }

  const state = await loadRoomState(id, user.id);
  if (!state) notFound();

  // Live AI teacher class attached to this room?
  // Live/scheduled first, else the most recent ended class — ended classes
  // can be replayed on demand by anyone in the room.
  const aiClass = await queryOne<{ teacher_name: string; subject_name: string; topic: string; status: string }>(
    `SELECT teacher_name, subject_name, topic, status FROM ai_classes
      WHERE room_id = ?1 ORDER BY (status = 'ended') ASC, starts_at DESC LIMIT 1`,
    [id],
  );

  return (
    <RoomWorkspace
      roomId={id}
      initialState={state}
      canChat={isActiveMember || isOwner || Boolean(aiClass)}
      isHost={isHost}
      currentUserId={user.id}
      roomCode={room.code}
      aiClass={
        aiClass
          ? { teacherName: aiClass.teacher_name, subjectName: aiClass.subject_name, topic: aiClass.topic, status: aiClass.status }
          : null
      }
    />
  );
}
