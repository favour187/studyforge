import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { tutorMessageSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { chat, providerStatus, tutorSystemPrompt, AiUnavailableError, type AiMessage } from "@/lib/ai";

export const runtime = "nodejs";
// Groq/local calls can take a few seconds on slow links
export const maxDuration = 60;

type QuestionContext = {
  id: string;
  stem: string;
  explanation: string | null;
  hint: string | null;
  subject_name: string;
  topic_name: string | null;
  options: { label: string; text: string }[];
  is_correct?: boolean;
  selected_label?: string | null;
  correct_label?: string | null;
};

async function loadQuestionContext(
  questionId: string,
  userId: string,
  attemptId?: string | null,
): Promise<QuestionContext | null> {
  const q = await queryOne<{
    id: string;
    stem: string;
    explanation: string | null;
    hint: string | null;
    subject_name: string;
    topic_name: string | null;
  }>(
    `SELECT q.id, q.stem, q.explanation, q.hint, s.name AS subject_name, t.name AS topic_name
       FROM questions q
       JOIN subjects s ON s.id = q.subject_id
       LEFT JOIN topics t ON t.id = q.topic_id
      WHERE q.id = $1`,
    [questionId],
  );
  if (!q) return null;

  const options = await query<{ label: string; text: string; is_correct: boolean }>(
    `SELECT label, text, is_correct FROM question_options WHERE question_id = $1 ORDER BY position`,
    [questionId],
  );

  // If this came from a review screen, include how the student answered
  let meta: { is_correct?: boolean; selected_label?: string | null; correct_label?: string | null } = {};
  if (attemptId) {
    const ans = await queryOne<{ option_id: string | null; is_correct: boolean | null }>(
      `SELECT option_id, is_correct FROM attempt_answers WHERE attempt_id = $1 AND question_id = $2`,
      [attemptId, questionId],
    );
    if (ans) {
      const selected = options.find((o) => o.text && ans.option_id);
      const selectedRow = ans.option_id
        ? await queryOne<{ label: string }>(`SELECT label FROM question_options WHERE id = $1`, [ans.option_id])
        : null;
      meta = {
        is_correct: ans.is_correct ?? undefined,
        selected_label: selectedRow?.label ?? null,
        correct_label: options.find((o) => o.is_correct)?.label ?? null,
      };
      void selected;
    }
  }

  return {
    ...q,
    options: options.map((o) => ({ label: o.label, text: o.text })),
    ...meta,
  };
}

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!rateLimit(clientKey(req, `tutor:${user.id}`), 24, 60_000)) {
    return rateLimitResponse(60_000);
  }

  const body = await readJson(req, tutorMessageSchema);

  // ---------------------------------------------------------- load context
  let question: QuestionContext | null = null;
  if (body.questionId) {
    question = await loadQuestionContext(body.questionId, user.id, null);
    if (!question) throw new HttpError(404, "Question not found.", "question_not_found");
  }

  const profile: { academic_level: string | null } | null = await queryOne(
    `SELECT academic_level FROM profiles WHERE user_id = $1`,
    [user.id],
  );

  // ------------------------------------------------------- conversation
  let conversationId = body.conversationId ?? null;
  if (conversationId) {
    const owns = await queryOne(
      `SELECT 1 FROM ai_conversations WHERE id = $1 AND user_id = $2`,
      [conversationId, user.id],
    );
    if (!owns) throw new HttpError(404, "Conversation not found.", "not_found");
  } else {
    const createdRow = await queryOne<{ id: string }>(
      `INSERT INTO ai_conversations (user_id, title, context_type, context_id, subject_id)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [
        user.id,
        body.message.slice(0, 60) || "New conversation",
        body.contextType,
        body.questionId ?? null,
        body.subjectId ?? question ? (body.subjectId ?? null) : null,
      ],
    );
    conversationId = createdRow?.id ?? null;
  }
  if (!conversationId) throw new HttpError(500, "Could not create a conversation.");

  // ---------------------------------------------------------- history
  const history = await query<{ role: "user" | "assistant"; content: string }>(
    `SELECT role, content FROM ai_messages
      WHERE conversation_id = $1 AND role IN ('user','assistant')
      ORDER BY created_at ASC
      LIMIT 20`,
    [conversationId],
  );

  const systemPrompt = tutorSystemPrompt({
    level: body.level ?? profile?.academic_level ?? null,
    subject: question?.subject_name ?? null,
    topic: question?.topic_name ?? null,
    question: question?.stem ?? null,
    options: question?.options ?? null,
    explanation: question?.explanation ?? null,
    hint: question?.hint ?? null,
    userMessage: body.message,
  });

  const messages: AiMessage[] = [
    { role: "system", content: systemPrompt },
    ...history.slice(-12).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: body.message },
  ];

  // ------------------------------------------------------------- call AI
  let reply: string;
  let provider = "unknown";
  let model = "unknown";
  let tokens: number | null = null;

  try {
    const res = await chat({ messages, purpose: "tutor" });
    reply = res.content;
    provider = res.provider;
    model = res.model;
    tokens = res.tokensUsed;
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      throw new HttpError(503, err.message, "ai_unavailable");
    }
    throw err;
  }

  // ----------------------------------------------------------- persist
  await query(
    `INSERT INTO ai_messages (conversation_id, role, content, provider, model, tokens_used, metadata)
     VALUES ($1,'user',$2,NULL,NULL,NULL,$3::jsonb)`,
    [conversationId, body.message, JSON.stringify({ questionId: body.questionId ?? null })],
  );
  await query(
    `INSERT INTO ai_messages (conversation_id, role, content, provider, model, tokens_used, metadata)
     VALUES ($1,'assistant',$2,$3,$4,$5::bigint,$6::jsonb)`,
    [conversationId, reply, provider, model, tokens, JSON.stringify({ contextType: body.contextType })],
  );
  await query(`UPDATE ai_conversations SET updated_at = now() WHERE id = $1`, [conversationId]);

  const status = providerStatus();

  return created({
    conversationId,
    reply,
    provider,
    model,
    status,
  });
});

export const GET = handler(async () => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const status = providerStatus();
  const conversations = await query<{
    id: string;
    title: string;
    context_type: string;
    updated_at: Date;
    message_count: number;
  }>(
    `SELECT c.id, c.title, c.context_type, c.updated_at,
            (SELECT count(*)::int FROM ai_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM ai_conversations c
      WHERE c.user_id = $1
      ORDER BY c.updated_at DESC
      LIMIT 30`,
    [user.id],
  );
  return ok({ conversations, status });
});
