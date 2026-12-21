/**
 * AI-generated practice questions, grounded in the real bank.
 *
 * "Make it feel real": every set is seeded with REAL past questions from
 * the chosen exam + subject + year, and the model is instructed to match
 * their style, difficulty, option count and syllabus — never to copy them.
 * For Literature-in-English the prescribed texts change by year, so the
 * prompt explicitly pins the model to texts actually prescribed for that
 * exam-year and forbids ones it is not confident about.
 *
 * Generated items are stored in ai_practice_* tables — never in the real
 * `questions` bank — and always labelled "AI-generated" in the UI.
 */
import { chat } from "@/lib/ai";
import { query, queryOne, execute } from "@/lib/db";

export type GeneratedQuestion = {
  stem: string;
  options: { label: string; text: string }[];
  correctLabel: string;
  explanation: string;
};

const LABELS = ["A", "B", "C", "D", "E"];

/** Real same-year questions used as style grounding for the generator. */
async function loadGrounding(
  examId: string,
  subjectId: string,
  year: number | null,
  count: number,
): Promise<{ stems: string[]; optionCount: number }> {
  const rows = await query<{ stem: string; n_options: number; year: number }>(
    `SELECT q.stem, (SELECT count(*) FROM question_options o WHERE o.question_id = q.id) AS n_options, q.year
       FROM questions q
      WHERE q.exam_id = ?1 AND q.subject_id = ?2 AND q.is_active
        AND (SELECT count(*) FROM question_options o WHERE o.question_id = q.id) BETWEEN 4 AND 5
        ${year ? "AND q.year = ?4" : ""}
      ORDER BY q.year DESC, random()
      LIMIT ?3`,
    year ? [examId, subjectId, Math.min(count, 8), year] : [examId, subjectId, Math.min(count, 8)],
  );
  const optionCount = rows[0]?.n_options ?? 4;
  return { stems: rows.map((r) => r.stem.slice(0, 500)), optionCount };
}

function systemPrompt(opts: {
  examName: string;
  subjectName: string;
  year: number | null;
  optionCount: number;
  isLiterature: boolean;
  count: number;
}): string {
  const lines = [
    `You generate practice questions for ${opts.examName} (${opts.subjectName}) in Nigeria, in the EXACT style of real past questions from that exam.`,
    "",
    "RULES — follow exactly:",
    `- Write ${opts.count} NEW multiple-choice questions. NEVER copy or lightly rephrase the sample questions — they are style references only.`,
    `- Each question has exactly ${opts.optionCount} options labelled ${LABELS.slice(0, opts.optionCount).join(", ")}, exactly ONE correct.`,
    "- Match the difficulty, phrasing style, length and syllabus coverage of the samples. Distractors must be genuinely plausible, not jokes.",
    "- Every question carries a short explanation (2-4 sentences) of why the correct option is right, written for a senior-secondary student.",
    "- The stem must be self-contained and answerable without seeing the options first where possible.",
    "- Content must be accurate for the Nigerian senior secondary curriculum. If you are not sure of a fact, do not write that question.",
  ];

  if (opts.year) {
    lines.push(
      `- These questions are styled on ${opts.examName} ${opts.year} papers. Factual content (laws, history, geography) must be answerable from the syllabus knowledge of a ${opts.year} candidate: nothing that post-dates ${opts.year}.`,
    );
  }

  if (opts.isLiterature) {
    lines.push(
      "",
      "LITERATURE-IN-ENGLISH — prescribed texts change BY YEAR:",
      `- Generate questions ONLY on texts that were actually prescribed for ${opts.examName}${opts.year ? ` in ${opts.year}` : " in recent years"}.`,
      "- The sample questions often reveal the prescribed anthology/texts — follow them.",
      "- If you are NOT confident a text was prescribed for that exam-year, DO NOT use it: write general literary-appreciation questions (figures of speech, drama terms, poetic devices, narrative technique) instead.",
      "- Never attribute a line, character or plot to the wrong text.",
    );
  }

  lines.push(
    "",
    `OUTPUT — valid JSON only, no markdown fences, no commentary:
{"questions":[{"stem":"...","options":[{"label":"A","text":"..."},...],"correctLabel":"A","explanation":"..."}]}`,
  );
  return lines.join("\n");
}

/** Parse the model output defensively: strip fences, validate each item. */
export function parseGenerated(raw: string, optionCount: number): GeneratedQuestion[] {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  const list = (parsed as { questions?: unknown }).questions;
  if (!Array.isArray(list)) return [];

  const out: GeneratedQuestion[] = [];
  for (const item of list) {
    const q = item as {
      stem?: unknown;
      options?: unknown;
      correctLabel?: unknown;
      explanation?: unknown;
    };
    if (typeof q.stem !== "string" || q.stem.trim().length < 12) continue;
    if (typeof q.correctLabel !== "string") continue;
    if (!Array.isArray(q.options)) continue;
    const opts: { label: string; text: string }[] = [];
    for (const o of q.options) {
      const opt = o as { label?: unknown; text?: unknown };
      if (typeof opt.label !== "string" || typeof opt.text !== "string") continue;
      const label = opt.label.trim().toUpperCase().slice(0, 1);
      if (!LABELS.includes(label) || opts.some((x) => x.label === label)) continue;
      opts.push({ label, text: opt.text.trim().slice(0, 400) });
    }
    const labels = opts.map((o) => o.label);
    // Accept 3-5 options (models sometimes write 4 for a 5-option exam);
    // the correct label must exist among them.
    if (opts.length < 3 || !labels.includes(q.correctLabel.trim().toUpperCase().slice(0, 1))) continue;
    out.push({
      stem: q.stem.trim().slice(0, 1200),
      options: opts,
      correctLabel: q.correctLabel.trim().toUpperCase().slice(0, 1),
      explanation: typeof q.explanation === "string" ? q.explanation.trim().slice(0, 900) : "",
    });
    if (out.length >= 15) break;
  }
  return out;
}

export type PracticeSetMeta = {
  id: string;
  examName: string;
  subjectName: string;
  year: number | null;
  total: number;
  answered: number;
  correct: number;
  status: string;
  createdAt: string;
};

/** Generate and persist a set for one user. Returns the new set id. */
export async function generatePracticeSet(
  userId: string,
  input: { examId: string; subjectId: string; year: number | null; count: number },
): Promise<{ setId: string; generated: number }> {
  const exam = await queryOne<{ id: string; name: string }>(
    `SELECT id, name FROM examinations WHERE id = ?1 AND is_active`,
    [input.examId],
  );
  const subject = await queryOne<{ id: string; name: string }>(
    `SELECT id, name FROM subjects WHERE id = ?1`,
    [input.subjectId],
  );
  if (!exam || !subject) throw new Error("bad_exam_or_subject");

  // If the caller did not pin a year, use the subject's most recent year.
  let year = input.year;
  if (year == null) {
    const row = await queryOne<{ y: number }>(
      `SELECT max(year) AS y FROM questions WHERE subject_id = ?1 AND year IS NOT NULL`,
      [input.subjectId],
    );
    year = row?.y ?? null;
  }

  const isLiterature = /literature/i.test(subject.name);
  const grounding = await loadGrounding(exam.id, subject.id, year, input.count);

  const userContent = [
    `Exam: ${exam.name} (${year ?? "recent"})`,
    `Subject: ${subject.name}`,
    `Questions to write: ${input.count}`,
    "",
    grounding.stems.length
      ? `SAMPLE REAL PAST QUESTIONS (style reference ONLY — do not copy):\n${grounding.stems
          .map((s, i) => `${i + 1}. ${s}`)
          .join("\n")}`
      : "No samples available — write in the standard WAEC/NECO/JAMB objective style.",
    "",
    "Respond with the JSON object now.",
  ].join("\n");

  // N questions with explanations ≈ 300 tokens each, plus JSON overhead —
  // the provider default (1200) truncates mid-JSON and wastes the call.
  // LLMs occasionally emit unusable output; one silent retry absorbs that
  // instead of showing the student an error.
  let questions: GeneratedQuestion[] = [];
  let lastRaw = "";
  for (let attempt = 0; attempt < 2 && questions.length < 3; attempt++) {
    const res = await chat({
      messages: [
        { role: "system", content: systemPrompt({ ...input, examName: exam.name, subjectName: subject.name, year, optionCount: grounding.optionCount, isLiterature, count: input.count }) },
        { role: "user", content: userContent },
      ],
      purpose: "generate",
      temperature: 0.7,
      maxTokens: 350 * input.count + 800,
    });
    lastRaw = res.content;
    questions = parseGenerated(res.content, grounding.optionCount);
  }
  if (questions.length < 3) {
    console.error(
      `[ai-practice] unusable output after retry (${questions.length} parsed of ${input.count}): ${lastRaw.slice(0, 500)}`,
    );
    throw new Error("generation_failed");
  }

  const setRow = await queryOne<{ id: string }>(
    `INSERT INTO ai_practice_sets (user_id, exam_id, subject_id, year, total)
     VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id`,
    [userId, exam.id, subject.id, year, questions.length],
  );
  if (!setRow) throw new Error("insert_failed");

  for (let i = 0; i < questions.length; i++) {
    await execute(
      `INSERT INTO ai_practice_questions (set_id, position, stem, options, correct_label, explanation)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      [
        setRow.id,
        i + 1,
        questions[i].stem,
        JSON.stringify(questions[i].options),
        questions[i].correctLabel,
        questions[i].explanation,
      ],
    );
  }
  return { setId: setRow.id, generated: questions.length };
}
