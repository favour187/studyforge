import { handler, ok } from "@/lib/api";
import { query } from "@/lib/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public list of AI teacher classes — live and upcoming — for the rooms
 * page. No auth: the section is a teaser for signed-out visitors too.
 */
export const GET = handler(async () => {
  const classes = await query<{
    id: string;
    room_id: string;
    subject_name: string;
    topic: string;
    teacher_name: string;
    starts_at: string;
    status: string;
    duration_minutes: number;
  }>(
    `SELECT id, room_id, subject_name, topic, teacher_name, starts_at, status, duration_minutes
       FROM ai_classes
      WHERE status IN ('live','scheduled') AND starts_at > datetime('now', '-45 minutes')
      ORDER BY (status = 'live') DESC, starts_at ASC
      LIMIT 12`,
  );
  return ok({
    classes: classes.map((c) => ({
      id: c.id,
      roomId: c.room_id,
      subjectName: c.subject_name,
      topic: c.topic,
      teacherName: c.teacher_name,
      startsAt: c.starts_at,
      status: c.status,
      durationMinutes: c.duration_minutes,
    })),
  });
});
