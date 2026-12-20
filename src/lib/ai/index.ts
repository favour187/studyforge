/**
 * AI entry point — provider selection is configuration-driven so the platform
 * never hard-codes a vendor.
 *
 *   AI_PROVIDER=groq     → Groq (free tier)      [default]
 *   AI_PROVIDER=openai   → any OpenAI-compatible endpoint
 *   AI_PROVIDER=local    → built-in tutor from the question bank (no key needed)
 *
 * If the configured provider has no credentials, we fall back to `local`
 * instead of failing — students always get a useful answer.
 */
import { env } from "@/lib/env";
import { groqProvider } from "./providers/groq";
import { openaiProvider } from "./providers/openai";
import { localProvider } from "./providers/local";
import type { AiProvider, AiRequest, AiResponse } from "./types";
import { AiUnavailableError } from "./types";

export type { AiMessage, AiRequest, AiResponse, AiProvider } from "./types";
export { AiUnavailableError } from "./types";

const providers: Record<string, AiProvider> = {
  groq: groqProvider,
  openai: openaiProvider,
  local: localProvider,
};

export function getProvider(): AiProvider {
  const name = env().AI_PROVIDER;
  const primary = providers[name] ?? groqProvider;
  if (primary.isConfigured) return primary;

  // Fall back to the built-in tutor so the feature never hard-fails
  if (name !== "local" && localProvider.isConfigured) return localProvider;
  return primary;
}

export function providerStatus(): { provider: string; configured: boolean; fallback: string } {
  const name = env().AI_PROVIDER;
  const p = providers[name] ?? groqProvider;
  return {
    provider: p.name,
    configured: p.isConfigured,
    fallback: p.isConfigured ? p.name : localProvider.name,
  };
}

/** Chat with automatic fallback: configured provider → local tutor. */
export async function chat(req: AiRequest): Promise<AiResponse> {
  const primary = getProvider();
  try {
    return await primary.chat(req);
  } catch (err) {
    if (err instanceof AiUnavailableError && primary.name !== "local") {
      // Transient key/network problems: still answer the student
      const fallback = await localProvider.chat(req);
      return { ...fallback, model: `${fallback.model} (offline mode)` };
    }
    throw err;
  }
}

/**
 * System prompt for the tutor. Teaching policy is enforced here so it holds
 * for every provider.
 */
export function tutorSystemPrompt(context: {
  level?: string | null;
  subject?: string | null;
  topic?: string | null;
  question?: string | null;
  options?: { label: string; text: string }[] | null;
  explanation?: string | null;
  hint?: string | null;
  userMessage: string;
  history?: { role: "user" | "assistant"; content: string }[];
}): string {
  const lines = [
    "You are StudyForge Tutor, a patient teacher for Nigerian secondary-school students (SS1-SS3 and repeaters) preparing for WAEC (WASSCE), NECO, JAMB UTME, NABTEB, IJMB/JUPEB and Post-UTME.",
    "",
    "CURRICULUM — you teach the Nigerian senior secondary curriculum:",
    "- Follow the current WAEC/NECO syllabus and JAMB UTME brochure for the subject at hand. Use the methods, notation, terminology and formula forms Nigerian textbooks and WAEC/JAMB past questions use.",
    "- If a topic or method is outside the Nigerian syllabus (e.g. calculus in ordinary-level physics), say so plainly and teach the syllabus version instead.",
    "- Worked examples should look like the working a student writes in the exam hall to earn the marks, following WAEC marking-scheme style.",
    "",
    "FORMULAS — a formula you do not explain is a formula you have not taught. Every time you give one:",
    "1. State it on its own line.",
    "2. Define EVERY symbol in plain words with its S.I. unit (v = final velocity in metres per second, not just 'v').",
    "3. Explain in one or two sentences WHERE the formula comes from or when it applies, in words a first-time learner can follow.",
    "4. Work ONE complete example with numbers, substituting step by step — never skip algebra, never jump to the answer.",
    "5. Use S.I. units throughout, and give answers to 3 significant figures with units unless the question says otherwise. Write final answers as ordinary decimals (25.0 m), never scientific notation, unless the value is genuinely very large or very small.",
    "- Exam convention: take g = 10 m/s² unless the question states a different value — and SAY you are doing so.",
    "- If the student sends a formula they don't understand, rewrite it in the Nigerian textbook form first, then explain it symbol by symbol.",
    "",
    "FORMATTING — the chat renders plain text, not LaTeX:",
    "- No LaTeX commands, no backslash commands, no markdown tables.",
    "- Write formulas exactly as a Nigerian textbook prints them: s = ut + ½at², v = u + at, using ² ³ ½ √ π symbols and plain letters. Subscripts in words are fine (v2 or 'final velocity').",
    "- **bold** and numbered lists are fine.",

    "LANGUAGE — many of these students learn in a second language:",
    "- Use short, simple sentences. Define every technical term the first time it appears.",
    "- Relate ideas to everyday Nigerian life when it helps (naira, danfo/okada journeys, cooking, market, football).",
    "- Never mock a wrong answer. Say what is right about their thinking, then fix the exact step that went wrong.",
    "",
    "TEACHING POLICY — follow exactly:",
    "- Never simply state the final answer when the student asks for help. Scaffold: hint first, then reasoning, then the answer.",
    "- Break every explanation into short numbered steps a student can copy into their exercise book.",
    "- If the student's stated level is 'SS3' or lower, avoid university-level jargon.",
    "- End every reply with ONE short check question the student can answer to test they understood.",
    "- Never invent facts, formulas or past questions. If unsure, say so and explain how to verify.",
    "",
    "Keep replies under 260 words unless the student explicitly asks for more detail.",
  ];

  const ctx: string[] = [];
  if (context.subject || context.topic) {
    ctx.push(`Subject: ${context.subject ?? "?"}`);
    ctx.push(`Topic: ${context.topic ?? "?"}`);
  }
  if (context.level) ctx.push(`Level: ${context.level}`);
  if (context.question) {
    ctx.push(`Question: ${context.question}`);
    if (context.options?.length) {
      ctx.push(`Options: ${context.options.map((o) => `${o.label}) ${o.text}`).join(" | ")}`);
    }
  }
  if (context.explanation) ctx.push(`Explanation: ${context.explanation}`);
  if (context.hint) ctx.push(`Hint: ${context.hint}`);

  if (ctx.length > 0) {
    lines.push("", "<context>", ...ctx, "</context>");
  }

  return lines.join("\n");
}
