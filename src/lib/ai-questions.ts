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

/**
 * Prescribed Literature texts by exam and year — from official notices.
 * Sources: JAMB 2027 UTME sales notice (jamb.gov.ng, 4 Dec 2026) — "Wounds
 * to Wings"; WAEC harmonised list 2026-2030 (waecnigeria.org PDF); NECO 2026
 * syllabus (still the 2021-2025 cycle texts). A year with no entry falls
 * back to sample-driven generation; a year AFTER the last entry inherits
 * the latest known list (texts carry forward until the board announces a
 * change, so predicted years stay grounded).
 */
const W_2021_2025 = [
  "African prose: Second Class Citizen — Buchi Emecheta; Unexpected Joy at Dawn — Alex Agyei-Agyiri",
  "Non-African prose: Wuthering Heights — Emily Brontë; Invisible Man — Ralph Ellison",
  "African drama: The Lion and the Jewel — Wole Soyinka; Let Me Die Alone — John K. Kargbo",
  "Non-African drama: Look Back in Anger — John Osborne; Fences — August Wilson",
  "Shakespearean text: A Midsummer Night's Dream",
  "African poetry: Black Woman (Senghor), The Leader and the Led (Osundare), The Grieved Lands (Neto), The Song of the Woman of my Land (Sesay), Raider of the Treasure Trove (Wosomu), A Government Driver on His Retirement (Onu Chibuike)",
  "Non-African poetry: The Good-Morrow (Donne), Caged Bird (Angelou), The Journey of the Magi (Eliot), Do Not Go Gentle into That Good Night (Thomas), Binsey Poplars (Hopkins), Bat (Lawrence)",
];

const LITERATURE_TEXTS: { exam: string; from: number; to: number; label: string; texts: string[] }[] = [
  {
    exam: "jamb",
    from: 2027,
    to: 2027,
    label: "JAMB 2027 reading text (official sales notice, Dec 2026)",
    texts: ["Wounds to Wings: A Journey of Reclamation and Rise — Samuel Adekoya"],
  },
  { exam: "jamb", from: 2025, to: 2026, label: "JAMB 2025-2026 reading text", texts: ["The Lekki Headmaster — Kabir Alabi Garba"] },
  { exam: "jamb", from: 2021, to: 2024, label: "JAMB 2021-2024 reading text", texts: ["The Life Changer — Khadija Abubakar Al-Jalil"] },
  {
    exam: "waec",
    from: 2026,
    to: 2030,
    label: "WAEC harmonised list 2026-2030",
    texts: [
      "Shakespearean text: Antony and Cleopatra",
      "African prose: So the Path Does Not Die — Pede Hollist; Redemption Road — Elma Shaw",
      "Non-African prose: To Kill a Mockingbird — Harper Lee; Path of Lucas: The Journey He Endured — Susanne Bellefeuille",
      "African drama: Once Upon an Elephant — Bosede Ademilua-Afolayan; The Marriage of Anansewa — Efua Sutherland",
      "Non-African drama: An Inspector Calls — J.B. Priestley; A Man for All Seasons — Robert Bolt",
      "African poetry: Once Upon a Time (Okara), New Tongue (Kamara), Night (Soyinka), Not My Business (Osundare), Hearty Garlands (Afriyie-Vidza), The Breast of the Sea (Cheney-Coker)",
      "Non-African poetry: She Walks in Beauty (Byron), The Nun's Priest's Tale (Chaucer), Digging (Heaney), Still I Rise (Angelou), The Telephone Call (Adcock), The Stone (Gibson)",
    ],
  },
  { exam: "waec", from: 2021, to: 2025, label: "WAEC 2021-2025 list", texts: W_2021_2025 },
  { exam: "neco", from: 2024, to: 2026, label: "NECO current list (2021-2025 cycle)", texts: W_2021_2025 },
];

/** Texts prescribed for an exam-year, or null → let the real samples drive it. */
function prescribedTexts(examSlug: string, year: number | null): { label: string; texts: string[] } | null {
  if (year == null) return null;
  const rows = LITERATURE_TEXTS.filter((t) => t.exam === examSlug);
  const exact = rows.find((t) => year >= t.from && year <= t.to);
  if (exact) return { label: exact.label, texts: exact.texts };
  // Future year: the latest confirmed list carries forward until a new one
  // is announced.
  const latest = rows.filter((t) => t.from <= year).sort((a, b) => b.from - a.from)[0];
  return latest ? { label: latest.label, texts: latest.texts } : null;
}

/** Verified facts about the JAMB 2027 reading text (Dec 2026 sources). */
const WOUNDS_TO_WINGS_FACTS = [
  "Title: Wounds to Wings: A Journey of Reclamation and Rise. Author: Samuel Adekoya (a Nigerian nurse; JAMB lists him as Adekoya Samuel Ebunoluwa). Publisher: Centurion Communication.",
  "Narrator: a boy called Ade, telling the story in the first person.",
  "Plot: Ade loses both parents as a teenager and goes to live with his uncle's wife, Mrs Deji, who treats him cruelly — he is turned into a street hawker, is falsely accused and thrown out of the house, yet he holds on to his dream of becoming an eye doctor.",
  "Mentor: Mr Fredrick, whose message sums up the book — people who tell their stories with wounds win pity, but people who tell them with scars inspire.",
  "Other characters: Jimmy, who struggles with addiction; Mrs Bunmi, connected to a false legal accusation.",
  "Structure: eleven chapters, opening with 'Reality Check' and ending with 'Collision'.",
].join(" ");

/** Real same-year questions used as style grounding for the generator. */
async function loadGrounding(
  examId: string,
  subjectId: string,
  year: number | null,
  count: number,
): Promise<{ stems: string[]; optionCount: number; styledOn: number | null }> {
  type Row = { stem: string; n_options: number; year: number };
  const run = (withYear: boolean): Promise<Row[]> =>
    query<Row>(
      `SELECT q.stem, (SELECT count(*) FROM question_options o WHERE o.question_id = q.id) AS n_options, q.year
         FROM questions q
        WHERE q.exam_id = ?1 AND q.subject_id = ?2 AND q.is_active
          AND (SELECT count(*) FROM question_options o WHERE o.question_id = q.id) BETWEEN 4 AND 5
          ${withYear && year ? "AND q.year = ?4" : ""}
        ORDER BY q.year DESC, random()
        LIMIT ?3`,
      withYear && year
        ? [examId, subjectId, Math.min(count, 8), year]
        : [examId, subjectId, Math.min(count, 8)],
    );
  let rows = year ? await run(true) : await run(false);
  // A predicted future year (e.g. 2027) has no real paper yet — ground the
  // STYLE on the most recent real paper so it still feels authentic.
  let styledOn = year;
  if (year && !rows.length) {
    rows = await run(false);
    styledOn = rows[0]?.year ?? null;
  }
  const optionCount = rows[0]?.n_options ?? 4;
  return { stems: rows.map((r) => r.stem.slice(0, 500)), optionCount, styledOn };
}

function systemPrompt(opts: {
  examName: string;
  subjectName: string;
  year: number | null;
  optionCount: number;
  isLiterature: boolean;
  count: number;
  texts?: { label: string; texts: string[] } | null;
  readingText?: { title: string; facts: string; questionCount: number } | null;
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
    "- Write mathematics in PLAIN TEXT with unicode, exactly like real Nigerian papers: sin 30°, tan θ = 3/4, x² − 5x + 6 = 0, √2, π = 22/7. NEVER use LaTeX, backslash commands, markdown or \( \) delimiters.",
    "- Content must be accurate for the Nigerian senior secondary curriculum. If you are not sure of a fact, do not write that question.",
  ];

  if (opts.year) {
    lines.push(
      `- These questions are styled on ${opts.examName} ${opts.year} papers. Factual content (laws, history, geography) must be answerable from the syllabus knowledge of a ${opts.year} candidate: nothing that post-dates ${opts.year}.`,
    );
  }

  if (opts.isLiterature) {
    lines.push("", "LITERATURE-IN-ENGLISH — prescribed texts change BY YEAR:");
    if (opts.texts) {
      lines.push(
        `- Prescribed texts for ${opts.examName}${opts.year ? ` ${opts.year}` : ""} (${opts.texts.label}):`,
        ...opts.texts.texts.map((t) => `    • ${t}`),
        "- Generate questions ONLY on these prescribed texts and on general literary appreciation (figures of speech, drama terms, poetic devices, narrative technique).",
      );
    } else {
      lines.push(
        `- Generate questions ONLY on texts that were actually prescribed for ${opts.examName}${opts.year ? ` in ${opts.year}` : " in recent years"}.`,
        "- The sample questions often reveal the prescribed anthology/texts — follow them.",
      );
    }
    lines.push(
      "- If you are NOT confident about a text's content, DO NOT write on it: ask a general literary-appreciation question instead.",
      "- Never attribute a line, character or plot to the wrong text.",
    );
  }

  if (opts.readingText) {
    const rt = opts.readingText;
    lines.push(
      "",
      "READING TEXT — the real paper sets about 10 of 60 questions on it:",
      `- Write exactly ${rt.questionCount} of your ${opts.count} questions on ${rt.title}, using ONLY the verified facts below. Ask about characters, plot, themes, the meaning of the title, the narrator — never invent characters, events or quotations beyond these facts.`,
      `- Verified facts: ${rt.facts}`,
    );
  }

  lines.push(
    "",
    `OUTPUT — valid JSON only, no markdown fences, no commentary:
{"questions":[{"stem":"...","options":[{"label":"A","text":"..."},...],"correctLabel":"A","explanation":"..."}]}`,
  );
  return lines.join("\n");
}

/** Models sometimes drift into LaTeX although told not to — normalise the
 *  common forms to the plain-text style of the real papers. */
function plainMath(s: string): string {
  let t = s;
  for (let i = 0; i < 3; i++) t = t.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2");
  const map: [RegExp, string][] = [
    [/\\(?:left|right|\[|\]|\(|\))/g, ""],
    [/\\sin\b/g, "sin"],
    [/\\cos\b/g, "cos"],
    [/\\tan\b/g, "tan"],
    [/\\theta/g, "θ"],
    [/\\pi/g, "π"],
    [/\\times/g, "×"],
    [/\\cdot/g, "·"],
    [/\\sqrt\{([^{}]*)\}/g, "√($1)"],
    [/\^\{?2\}?/g, "²"],
    [/\^\{?3\}?/g, "³"],
  ];
  for (const [re, rep] of map) t = t.replace(re, rep as string);
  return t.replace(/\s{2,}/g, " ").trim();
}

/** Parse the model output defensively: strip fences, validate each item. */
export function parseGenerated(raw: string, max = 200): GeneratedQuestion[] {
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
      stem: plainMath(q.stem.trim()).slice(0, 1200),
      options: opts.map((o) => ({ ...o, text: plainMath(o.text) })),
      correctLabel: q.correctLabel.trim().toUpperCase().slice(0, 1),
      explanation: typeof q.explanation === "string" ? q.explanation.trim().slice(0, 900) : "",
    });
    if (out.length >= max) break;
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
  const exam = await queryOne<{ id: string; slug: string; name: string }>(
    `SELECT id, slug, name FROM examinations WHERE id = ?1 AND is_active`,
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
  const isJambEnglish = exam.slug === "jamb" && /use of english|english language/i.test(subject.name);
  const grounding = await loadGrounding(exam.id, subject.id, year, input.count);

  // Literature sets are pinned to the texts actually prescribed that year;
  // JAMB Use of English from 2027 also carries questions on the year's
  // reading text, exactly like the real paper does (~10 of 60).
  const texts = isLiterature ? prescribedTexts(exam.slug, year) : null;
  const readingText =
    isJambEnglish && year != null && year >= 2027
      ? {
          title: "Wounds to Wings: A Journey of Reclamation and Rise",
          facts: WOUNDS_TO_WINGS_FACTS,
          questionCount: Math.max(1, Math.round((input.count * 10) / 60)),
        }
      : null;

  const yearLine =
    year == null
      ? `Exam: ${exam.name} (most recent)`
      : grounding.styledOn === year
        ? `Exam: ${exam.name} (${year})`
        : `Exam: ${exam.name} — TARGET the ${year} paper (no real ${year} paper exists yet; match the style of the ${grounding.styledOn ?? "most recent"} real paper below)`;
  // A FULL paper (40-60 questions) cannot come out of one model response
  // reliably — a single huge JSON truncates mid-string and the parse fails.
  // So the paper is written in CHUNKS per call, each chunk told what has
  // already been written, then assembled into one set. N questions with
  // explanations ≈ 300 tokens each, plus JSON overhead — the provider
  // default (1200) truncates mid-JSON and wastes the call.
  const CHUNK = 12;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 80);
  const questions: GeneratedQuestion[] = [];
  let lastRaw = "";
  let batches = 0;
  const deadline = Date.now() + 240_000;
  let throttled = false;
  while (questions.length < input.count && batches < 12 && Date.now() < deadline) {
    batches++;
    const want = Math.min(CHUNK, input.count - questions.length);
    // The reading-text share of the real paper scales per chunk too.
    const chunkReading = readingText
      ? {
          ...readingText,
          questionCount: Math.max(
            1,
            Math.round((readingText.questionCount * want) / Math.max(1, input.count)),
          ),
        }
      : null;
    const seen = questions.slice(-48).map((q, i) => `${i + 1}. ${q.stem.slice(0, 90)}`);
    const chunkUser = [
      yearLine,
      `Subject: ${subject.name}`,
      `Questions to write: ${want} (batch ${Math.floor(questions.length / CHUNK) + 1} of a ${input.count}-question paper)`,
      "",
      grounding.stems.length
        ? `SAMPLE REAL PAST QUESTIONS (style reference ONLY — do not copy):\n${grounding.stems
            .map((s, i) => `${i + 1}. ${s}`)
            .join("\n")}`
        : "No samples available — write in the standard WAEC/NECO/JAMB objective style.",
      ...(seen.length
        ? [
            "",
            "QUESTIONS ALREADY WRITTEN for this same paper — do NOT repeat or rephrase any of them:\n" +
              seen.join("\n"),
          ]
        : []),
      "",
      "Respond with the JSON object now.",
    ].join("\n");

    // LLMs occasionally emit unusable output, and the free Groq tier can
    // rate-limit mid-paper — chat() then falls back to the offline tutor
    // whose text is not JSON. Detect that, back off, and retry the chunk
    // instead of shipping a short paper.
    let chunk: GeneratedQuestion[] = [];
    for (let attempt = 0; attempt < 4 && chunk.length === 0; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, [0, 8_000, 20_000, 30_000][attempt]));
      const res = await chat({
        messages: [
          {
            role: "system",
            content: systemPrompt({
              ...input,
              examName: exam.name,
              subjectName: subject.name,
              year,
              optionCount: grounding.optionCount,
              isLiterature,
              count: want,
              texts,
              readingText: chunkReading,
            }),
          },
          { role: "user", content: chunkUser },
        ],
        purpose: "generate",
        temperature: 0.7,
        maxTokens: 350 * want + 800,
      });
      if (res.model?.includes("offline mode")) {
        throttled = true; // free-tier token window — wait it out, then retry
        continue;
      }
      lastRaw = res.content;
      chunk = parseGenerated(res.content, want);
    }
    if (!chunk.length) break; // provider struggling — deliver what we already have
    if (throttled) {
      // We have been rate-limited once — pace the next chunk instead of
      // slamming straight back into the token window.
      await new Promise((r) => setTimeout(r, 10_000));
      throttled = false;
    }
    const seenNorm = new Set(questions.map((q) => norm(q.stem)));
    for (const q of chunk) {
      if (seenNorm.has(norm(q.stem))) continue; // belt and braces on dedup
      questions.push(q);
      seenNorm.add(norm(q.stem));
      if (questions.length >= input.count) break;
    }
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
