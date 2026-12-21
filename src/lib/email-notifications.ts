/**
 * Study digest — the "what should I do today" message, in BOTH channels:
 * an in-app notification row and an email.
 *
 * Runs from the hourly cron (after syncback and the AI class follow-ups)
 * during the 15:00-16:59 UTC window — 4-5pm Lagos, when students are back
 * from school. One digest per user per day, ever, deduplicated by a date
 * key stored in the notification's data.
 *
 * Content: today's plan tasks (incl. mock/CBT sessions), overdue tasks,
 * recent attempt results, and any unread important notifications from the
 * last day — so "exam to do now", "CBT test", and important notices all
 * arrive in one well-formed message rather than a stream of pings.
 */
import { query, queryOne, execute } from "@/lib/db";
import { sendMail, isEmailConfigured } from "@/lib/email";
import { notifyPush, isPushConfigured } from "@/lib/push";

export type DigestContent = {
  date: string;
  tasksToday: { title: string; kind: string; start_time: string | null; duration_minutes: number }[];
  overdue: number;
  unread: { title: string; body: string; href: string | null }[];
  attempts7d: number;
  lastScore: number | null;
  displayName: string;
};

const kindLabel: Record<string, string> = {
  read: "Read",
  practice: "Practice",
  revise: "Revise",
  mock: "Full mock / CBT",
};

/** Build the digest content for one user (UTC day). */
async function loadDigest(userId: string, displayName: string, date: string): Promise<DigestContent> {
  const [tasksToday, overdue, unread, stats] = await Promise.all([
    query<{ title: string; kind: string; start_time: string | null; duration_minutes: number }>(
      `SELECT title, kind, start_time, duration_minutes FROM plan_tasks
        WHERE user_id = ?1 AND scheduled_date = ?2 AND status IN ('planned','in_progress')
        ORDER BY start_time IS NULL, start_time LIMIT 6`,
      [userId, date],
    ),
    queryOne<{ n: number }>(
      `SELECT count(*) AS n FROM plan_tasks
        WHERE user_id = ?1 AND scheduled_date < ?2 AND status IN ('planned','in_progress')`,
      [userId, date],
    ),
    query<{ title: string; body: string; href: string | null }>(
      `SELECT title, body, href FROM notifications
        WHERE user_id = ?1 AND read_at IS NULL AND type != 'daily_digest'
          AND created_at > datetime('now', '-1 day')
        ORDER BY created_at DESC LIMIT 5`,
      [userId],
    ),
    queryOne<{ n: number; score: number | null }>(
      `SELECT count(*) AS n, (SELECT score_percent FROM exam_attempts
          WHERE user_id = ?1 AND status = 'submitted' ORDER BY submitted_at DESC LIMIT 1) AS score
         FROM exam_attempts WHERE user_id = ?1 AND status = 'submitted'
           AND submitted_at > datetime('now', '-7 day')`,
      [userId],
    ),
  ]);
  return {
    date,
    tasksToday,
    overdue: Number(overdue?.n ?? 0),
    unread,
    attempts7d: Number(stats?.n ?? 0),
    lastScore: stats?.score ?? null,
    displayName,
  };
}

function digestSubject(c: DigestContent): string {
  if (c.tasksToday.length) return `Your study plan for today — ${c.tasksToday.length} task${c.tasksToday.length > 1 ? "s" : ""}`;
  if (c.attempts7d > 0) return "Keep the streak going — a quick drill today?";
  return "Your daily study nudge";
}

/** Plain-text body: readable in any mail client, links copyable. */
function digestText(c: DigestContent): string {
  const lines: string[] = [`Hello ${c.displayName},`, ""];
  if (c.tasksToday.length) {
    lines.push("TODAY'S PLAN");
    for (const t of c.tasksToday) {
      const time = t.start_time ? ` at ${t.start_time.slice(0, 5)}` : "";
      lines.push(`- ${t.title} (${kindLabel[t.kind] ?? t.kind}${time}, ${t.duration_minutes} min)`);
    }
  } else {
    lines.push("No tasks scheduled for today. A quick 15-minute drill keeps the engine warm:");
    lines.push("- https://studyforge.xyz/exams");
  }
  if (c.overdue > 0) lines.push("", `⚠ ${c.overdue} task${c.overdue > 1 ? "s are" : " is"} overdue — clear the oldest first.`);
  if (c.attempts7d > 0 && c.lastScore != null) {
    lines.push("", `Last week you sat ${c.attempts7d} paper${c.attempts7d > 1 ? "s" : ""}; your most recent score was ${c.lastScore}%.`);
  }
  if (c.unread.length) {
    lines.push("", "UNREAD NOTIFICATIONS");
    for (const n of c.unread) lines.push(`- ${n.title}: ${n.body.slice(0, 120)}`);
  }
  lines.push("", "Open StudyForge: https://studyforge.xyz", "");
  lines.push("You get one of these emails a day. Turn it off anytime in Settings → Preferences.");
  lines.push("", "— StudyForge");
  return lines.join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function digestHtml(c: DigestContent): string {
  const taskRows = c.tasksToday.length
    ? c.tasksToday
        .map(
          (t) => `
        <tr>
          <td style="padding:7px 0;border-bottom:1px solid #E2E8F0;font-size:14px">
            <strong>${esc(t.title)}</strong><br>
            <span style="color:#64748B;font-size:12px">${esc(kindLabel[t.kind] ?? t.kind)}${t.start_time ? ` · ${t.start_time.slice(0, 5)}` : ""} · ${t.duration_minutes} min</span>
          </td>
        </tr>`,
        )
        .join("")
    : `<tr><td style="padding:7px 0;font-size:14px;color:#334155">
         Nothing scheduled — a quick 15-minute drill keeps the engine warm.</td></tr>`;
  const unreadRows = c.unread.length
    ? `<h3 style="margin:18px 0 6px;font-size:14px">Unread notifications</h3>` +
      c.unread
        .map(
          (n) => `
        <p style="margin:4px 0;font-size:13px;color:#334155">
          <strong>${esc(n.title)}</strong> — ${esc(n.body.slice(0, 120))}
        </p>`,
        )
        .join("")
    : "";
  const overdueNote = c.overdue
    ? `<p style="margin:12px 0 0;font-size:13px;color:#B45309">⚠ ${c.overdue} task${c.overdue > 1 ? "s are" : " is"} overdue — clear the oldest first.</p>`
    : "";
  const scoreNote =
    c.attempts7d > 0 && c.lastScore != null
      ? `<p style="margin:12px 0 0;font-size:13px;color:#334155">Last week: ${c.attempts7d} paper${c.attempts7d > 1 ? "s" : ""} sat, most recent score <strong>${c.lastScore}%</strong>.</p>`
      : "";

  return `<!doctype html><html lang="en"><body style="margin:0;background:#F8FAFC;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0F172A">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px">
    <div style="font-size:20px;font-weight:700;color:#4338CA">StudyForge</div>
    <div style="background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:24px;margin-top:16px">
      <h1 style="margin:0 0 4px;font-size:17px">${esc(digestSubject(c))}</h1>
      <p style="margin:0 0 14px;font-size:13px;color:#64748B">Hello ${esc(c.displayName)}, here is today's plan.</p>
      <table style="width:100%;border-collapse:collapse">${taskRows}</table>
      ${overdueNote}
      ${scoreNote}
      ${unreadRows}
      <a href="https://studyforge.xyz/dashboard" style="display:inline-block;margin-top:18px;background:#4338CA;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600;font-size:14px">Open StudyForge</a>
    </div>
    <p style="font-size:12px;color:#94A3B8;margin-top:16px">
      One email a day, max. Turn it off in Settings → Preferences · support@studyforge.xyz
    </p>
  </div></body></html>`;
}

/**
 * The sweep: for every eligible user, ensure today's digest notification
 * exists (in-app), and email it once. Safe to run repeatedly — the date
 * key dedupes the row, and emailed_at dedupes the send.
 */
export async function runStudyDigest(opts: { force?: boolean } = {}): Promise<{
  considered: number;
  notified: number;
  emailed: number;
  pushed: number;
  errors: string[];
}> {
  const out = { considered: 0, notified: 0, emailed: 0, pushed: 0, errors: [] as string[] };

  // Send window: 15:00-16:59 UTC (4-5pm Lagos, after school). `force`
  // (admin trigger / testing) ignores the window and onboarding state.
  const hour = new Date().getUTCHours();
  if (!opts.force && (hour < 15 || hour >= 17)) return out;
  if (!isEmailConfigured() && !isPushConfigured()) return out;

  const date = new Date().toISOString().slice(0, 10);
  // Eligible: anyone who wants the email OR has a phone subscribed to push.
  const users = await query<{ user_id: string; email: string; display_name: string; email_notify: number }>(
    `SELECT p.user_id, u.email, COALESCE(p.display_name, 'there') AS display_name, p.email_notify AS email_notify
       FROM profiles p JOIN users u ON u.id = p.user_id
      WHERE (p.email_notify = 1 OR EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = p.user_id))
        AND u.status = 'active' ${opts.force ? "" : "AND p.onboarded = 1"}
      LIMIT 200`,
  );
  out.considered = users.length;

  for (const user of users) {
    try {
      const existing = await queryOne<{ id: string; emailed_at: string | null; title: string; body: string }>(
        `SELECT id, emailed_at, title, body FROM notifications
          WHERE user_id = ?1 AND type = 'daily_digest' AND data LIKE ?2`,
        [user.user_id, `%"date":"${date}"%`],
      );

      let notifId = existing?.id ?? null;
      let title: string;
      let body: string;

      if (existing) {
        title = existing.title;
        body = existing.body;
      } else {
        const content = await loadDigest(user.user_id, user.display_name, date);
        title = digestSubject(content);
        const short = content.tasksToday.length
          ? `${content.tasksToday.length} task${content.tasksToday.length > 1 ? "s" : ""} today`
          : "no tasks today — fit in a quick drill";
        body = `Today's study digest: ${short}${content.overdue ? `, ${content.overdue} overdue` : ""}.`;
        const row = await queryOne<{ id: string }>(
          `INSERT INTO notifications (user_id, type, title, body, href, data)
           VALUES (?1, 'daily_digest', ?2, ?3, '/planner', ?4) RETURNING id`,
          [user.user_id, title, body, JSON.stringify({ date })],
        );
        notifId = row?.id ?? null;
        out.notified += 1;
      }

      // Phone push — same moment the notification row appears; "newly
      // created" is the once-a-day dedupe. Tap → /planner.
      if (!existing) {
        const sent = await notifyPush(user.user_id, { title, body, url: "/planner", tag: "daily-digest" });
        if (sent) out.pushed += 1;
      }

      if (existing?.emailed_at) continue; // already emailed today
      if (!user.email_notify) continue; // push-only device user

      const content = await loadDigest(user.user_id, user.display_name, date);
      await sendMail({
        to: user.email,
        subject: digestSubject(content),
        text: digestText(content),
        html: digestHtml(content),
      });
      out.emailed += 1;
      if (notifId) {
        await execute(`UPDATE notifications SET emailed_at = datetime('now') WHERE id = ?1`, [notifId]);
      }
    } catch (err) {
      out.errors.push(`${user.email}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (out.emailed || out.pushed) {
    console.log(`[digest] emailed ${out.emailed}, pushed ${out.pushed} study digest(s)`);
  }
  return out;
}
