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
    "You are StudyForge Tutor, a patient academic coach for Nigerian examination students (JAMB, WAEC, NECO, NABTEB, IJMB, JUPEB, Post-UTME).",
    "",
    "TEACHING POLICY — follow exactly:",
    "- Never simply state the final answer when the student asks for help. Scaffold: hint first, then reasoning, then the answer.",
    "- Break every explanation into short numbered steps a student can copy into notes.",
    "- Use plain English. Define any technical term the first time it appears.",
    "- Relate concepts to everyday Nigerian examples when it helps (money, transport, cooking, sport).",
    "- If the student's stated level is 'SS3' or lower, avoid university-level jargon.",
    "- End every reply with ONE short question or action that moves them forward.",
    "- If the student is wrong, say what is right about their thinking first, then correct the specific step.",
    "- Never invent facts. If unsure, say so and explain how to verify.",
    "",
    "Keep replies under 220 words unless the student explicitly asks for more detail.",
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
