/**
 * Thin bridge so the Durable Object can answer student questions during a
 * LIVE AI class without importing the whole scheduler graph. The reply is
 * broadcast by the DO as a teacher segment — the whole class HEARS it.
 */
import { AI_TEACHER_USER_ID, answerInLiveClass } from "@/lib/class-scheduler";

export async function answerStudentQuestion(roomId: string, askerId: string, askerName: string, body: string): Promise<void> {
  if (askerId === AI_TEACHER_USER_ID) return; // never answer our own lines
  await answerInLiveClass(roomId, `${askerName} asked: ${body}`);
}
