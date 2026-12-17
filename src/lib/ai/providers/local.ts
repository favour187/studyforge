/**
 * Local tutor provider — works with NO API key.
 *
 * It teaches from the question bank itself: hints scaffold the student toward
 * the answer, explanations are broken into numbered steps, and follow-ups point
 * at the underlying topic. It is deliberately honest when it cannot help.
 *
 * This keeps the AI tutor functional out of the box; setting GROQ_API_KEY
 * upgrades it to a full conversational model without any code changes.
 */
import type { AiProvider, AiRequest, AiResponse } from "../types";

const CONTEXT_RE = /<context>([\s\S]*?)<\/context>/;

function field(ctx: string, label: string): string | null {
  const re = new RegExp(`^${label}:\\s*(.+)$`, "m");
  const m = ctx.match(re);
  return m ? m[1].trim() : null;
}

export const localProvider: AiProvider = {
  name: "local",
  isConfigured: true,

  async chat(req: AiRequest): Promise<AiResponse> {
    const system = req.messages.find((m) => m.role === "system")?.content ?? "";
    const lastUser = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const ctxMatch = system.match(CONTEXT_RE);
    const ctx = ctxMatch ? ctxMatch[1] : "";

    const question = field(ctx, "Question");
    const explanation = field(ctx, "Explanation");
    const hint = field(ctx, "Hint");
    const topic = field(ctx, "Topic");
    const subject = field(ctx, "Subject");
    const level = field(ctx, "Level");
    const studentSaid = lastUser.toLowerCase();

    // ---- No question context: be honest and useful --------------------
    if (!question) {
      return {
        provider: "local",
        model: "studyforge-local-tutor",
        tokensUsed: null,
        content: [
          "I can walk you through any question in your practice sets — open a question and ask me about it from the review screen or a study room.",
          "",
          "What I can do right now:",
          "• Give you a **hint** without revealing the answer",
          "• Explain **why** an answer is correct, step by step",
          "• Break a hard question into smaller parts",
          "• Suggest which **topic** to study next",
          "",
          "For open-ended conversation across any subject, ask your host to add a free Groq API key (GROQ_API_KEY) in the server environment — the tutor switches to a full AI model automatically.",
        ].join("\n"),
      };
    }

    const wantsHint = /\b(hint|clue|nudge|without telling|first step|where do i start)\b/.test(studentSaid);
    const wantsAnswer = /\b(just tell|give me the answer|what is the answer|solve it for me)\b/.test(studentSaid);
    const wantsWhy = /\b(why|explain|how do you|walk me through|break it down|reason)\b/.test(studentSaid);
    const wantsPractice = /\b(another|more question|similar|more practice|generate|quiz me)\b/.test(studentSaid);

    const preamble = level ? `Let's work this at ${level} level.` : "Let's work this together.";

    if (wantsHint && !wantsWhy) {
      return {
        provider: "local",
        model: "studyforge-local-tutor",
        content: [
          `${preamble} A hint, no spoilers:`,
          "",
          hint
            ? `→ ${hint}`
            : `→ Focus on **${topic ?? "the core concept"}** in ${subject ?? "this subject"}. Ask yourself what the question is really testing before you look at the options.`,
          "",
          "Which option does that point to? Tell me your pick and I'll tell you if you're on the right track.",
        ].join("\n"),
        tokensUsed: null,
      };
    }

    if (wantsAnswer && !wantsWhy) {
      return {
        provider: "local",
        model: "studyforge-local-tutor",
        content: [
          "I won't just hand it over — that's how you forget it by tomorrow.",
          "",
          "Try this instead:",
          "1. Give me your best guess, even if you're unsure.",
          "2. If it's wrong, I'll show you **exactly** the step where the reasoning breaks.",
          "3. If it's right, I'll ask a follow-up to make sure it wasn't a lucky guess.",
          "",
          explanation
            ? `_And when you're ready, the full worked explanation is already stored with this question — open the review screen after submitting._`
            : `_Reply with "explain" and I'll break it down step by step._`,
        ].join("\n"),
        tokensUsed: null,
      };
    }

    if (wantsPractice) {
      return {
        provider: "local",
        model: "studyforge-local-tutor",
        content: [
          `To drill **${topic ?? "this topic"}** further:`,
          "",
          "1. Open the subject page for this question.",
          "2. Use **Practice by topic** — it pulls questions from this topic first.",
          "3. Bookmark anything you get wrong, then re-attempt the bookmarks.",
          "",
          "Consistency beats volume: 10 focused questions daily beats 70 once a week.",
        ].join("\n"),
        tokensUsed: null,
      };
    }

    // Default: structured step-by-step explanation from the bank
    const steps = explanation
      ? explanation
          .split(/(?<=[.!?])\s+|\n+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 5)
          .map((s, i) => `${i + 1}. ${s}`)
          .join("\n")
      : "1. Identify what is given and what is being asked.\n2. Recall the rule or formula that connects them.\n3. Substitute carefully and check the units.";

    return {
      provider: "local",
      model: "studyforge-local-tutor",
      content: [
        `${preamble} Here's the reasoning, step by step:`,
        "",
        steps,
        "",
        `**The idea to carry forward:** ${topic ? `this is a ${topic} question` : "anchor each step in a definition or formula, not in the options"}. ${
          subject ? `In ${subject},` : ""
        } most mistakes come from reading the question too fast, not from missing knowledge.`,
        "",
        "Now: which part felt unclear? Reply with “hint”, “explain”, or “another question”.",
      ].join("\n"),
      tokensUsed: null,
    };
  },
};
