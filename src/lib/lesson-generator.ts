/**
 * Lesson script generation for LIVE AI classes.
 *
 * The AI teacher writes its own lesson plan before class: a topic from the
 * curriculum bank, expanded into segments the teacher will SPEAK and WRITE
 * on the board — Nigerian English, easy calculations, textbook notation.
 */
import { chat } from "@/lib/ai";

export type LessonSegment = { heading: string; speech: string; board: string[] };

export type LessonScript = {
  topic: string;
  teacherName: string;
  segments: LessonSegment[];
};

/** Subjects and topics the AI teacher rotates through. */
export const LESSON_BANK: { subjectName: string; topics: string[] }[] = [
  {
    subjectName: "Use of English",
    topics: [
      "Cloze test mastery",
      "Lexis and structure essentials",
      "Oral forms in fifteen minutes",
      "Comprehension: finding the answer fast",
      "Synonyms and antonyms without guessing",
    ],
  },
  {
    subjectName: "Mathematics",
    topics: [
      "Simultaneous equations by elimination",
      "Indices and logarithms",
      "Percentages, profit and simple interest",
      "Quadratic equations by factorisation",
      "Area and perimeter of plane shapes",
    ],
  },
  {
    subjectName: "Biology",
    topics: [
      "The cell and its organelles",
      "Photosynthesis step by step",
      "The heart and blood circulation",
      "Cell division: mitosis simply",
      "Ecology: food chains and energy flow",
    ],
  },
  {
    subjectName: "Chemistry",
    topics: [
      "Balancing chemical equations",
      "Families of the periodic table",
      "Acids, bases and salts",
      "Separation techniques",
      "Mole concept with clean numbers",
    ],
  },
  {
    subjectName: "Physics",
    topics: [
      "Newton's laws with clean numbers",
      "Simple electrical circuits",
      "Speed, velocity and acceleration",
      "Work, energy and power",
      "Simple machines",
    ],
  },
  {
    subjectName: "Literature-in-English",
    topics: [
      "Figures of speech examiners love",
      "Drama terms in plain English",
      "How to answer poetry questions",
      "Narrative technique and point of view",
      "Themes: how to write about them",
    ],
  },
  {
    subjectName: "Economics",
    topics: [
      "Demand and supply simply",
      "Cost curves made simple",
      "Inflation in plain language",
      "Money and its functions",
      "Population and labour force",
    ],
  },
  {
    subjectName: "Government",
    topics: [
      "The 1999 Constitution basics",
      "Separation of powers",
      "Federalism in Nigeria",
      "Citizenship and rights",
      "Political parties and elections",
    ],
  },
];

const TEACHERS = ["Mrs. Okafor", "Mr. Bello", "Mrs. Bala"];

/**
 * A stable teacher per subject — like a real school timetable. Mrs. Okafor
 * always teaches Mathematics, Mrs. Bala always takes Use of English: the
 * same face for the same subject builds the "I know my teacher" feeling
 * students have in a real Nigerian school.
 */
const SUBJECT_TEACHERS: Record<string, string> = {
  "use of english": "Mrs. Bala",
  "english language": "Mrs. Bala",
  mathematics: "Mrs. Okafor",
  biology: "Mrs. Eze",
  chemistry: "Mr. Adeyemi",
  physics: "Mr. Musa",
  "literature-in-english": "Mrs. Okonkwo",
  economics: "Mr. Bello",
  government: "Mrs. Yakubu",
  geography: "Mr. Uche",
  "agricultural science": "Mr. Ibrahim",
  "further mathematics": "Mr. Ojo",
  accounting: "Mrs. Nwosu",
  commerce: "Mr. Etim",
};

function parseScript(raw: string, topic: string, teacherName: string): LessonScript | null {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const list = (parsed as { segments?: unknown }).segments;
  if (!Array.isArray(list) || list.length < 3) return null;
  const segments: LessonSegment[] = [];
  for (const item of list) {
    const s = item as { heading?: unknown; speech?: unknown; board?: unknown };
    if (typeof s.heading !== "string" || typeof s.speech !== "string" || s.speech.trim().length < 60) continue;
    // Models sometimes send the board as one newline-joined string.
    const rawBoard = Array.isArray(s.board)
      ? s.board
      : typeof s.board === "string"
        ? s.board.split(/\n/)
        : [];
    const board = (rawBoard as unknown[])
      .filter((b): b is string => typeof b === "string" && b.trim().length > 0)
      .slice(0, 9);
    if (!board.length) continue;
    segments.push({
      heading: s.heading.trim().slice(0, 80),
      speech: s.speech.trim().slice(0, 1600),
      board,
    });
    if (segments.length >= 8) break;
  }
  if (segments.length < 3) return null;
  return { topic, teacherName, segments };
}

/**
 * Generate one lesson script. One Groq call; the caller retries on failure
 * and may fall back to a different topic.
 */
export async function generateLessonScript(subjectName: string, topic: string): Promise<LessonScript> {
  const teacherName =
    SUBJECT_TEACHERS[subjectName.toLowerCase()] ??
    TEACHERS[Math.floor(Math.random() * TEACHERS.length)];
  const system = [
    `You are ${teacherName}, a warm Nigerian secondary-school teacher preparing a LIVE class for StudyForge on ${subjectName}.`,
    `The class topic is: ${topic}.`,
    "Write the full lesson as JSON — 5 to 8 segments. You will SPEAK each segment aloud and WRITE on the board while talking.",
    "Rules, follow exactly:",
    "- Nigerian English: simple words, short sentences, the warm cadence of a Nigerian classroom (you may say 'my dear', 'listen well').",
    "- SPEECH: 4-8 spoken sentences per segment (60-120 words). Plain text, no markdown, no symbols. Teach step by step.",
    "- BOARD: 3-6 short lines you write on the board for that segment. First line of the FIRST segment starts with '# ' followed by the topic. Calculations must use clean, easy numbers (g = 10 m/s2), textbook notation only, never LaTeX.",
    "- Never invent exam-board facts you are not sure of. Keep every fact teachable from the Nigerian senior secondary syllabus.",
    "OUTPUT — valid JSON only, no markdown fences:",
    '{"segments":[{"heading":"...","speech":"...","board":["# line","line","..."]},...]}',
  ].join("\n");
  const user = `Write the lesson on "${topic}" (${subjectName}) now. Respond with the JSON object only.`;

  let lastRaw = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      // Back-to-back generations can trip the free tier — breathe.
      await new Promise((r) => setTimeout(r, 4000 * attempt));
    }
    const res = await chat({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      purpose: "tutor",
      temperature: 0.7,
      maxTokens: 4000,
    });
    // The chat() chain silently falls back to the offline tutor on a
    // provider hiccup — its canned text must never become a lesson.
    if (res.model?.includes("offline mode")) {
      lastRaw = `(offline fallback) ${res.content.slice(0, 120)}`;
      continue;
    }
    lastRaw = res.content;
    const script = parseScript(res.content, topic, teacherName);
    if (script) return script;
  }
  console.error(`[lesson] unusable script output: ${lastRaw.slice(0, 400)}`);
  throw new Error("lesson_generation_failed");
}
