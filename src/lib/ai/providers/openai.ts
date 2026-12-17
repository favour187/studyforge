/**
 * Generic OpenAI-compatible provider — works with OpenAI, Together, LM Studio,
 * Ollama's OpenAI endpoint, etc. (OPENAI_BASE_URL + OPENAI_API_KEY).
 */
import { env } from "@/lib/env";
import type { AiProvider, AiRequest, AiResponse } from "../types";
import { AiUnavailableError } from "../types";

export const openaiProvider: AiProvider = {
  name: "openai",
  get isConfigured() {
    return Boolean(env().OPENAI_API_KEY);
  },

  async chat(req: AiRequest): Promise<AiResponse> {
    const { OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_MODEL } = env();
    if (!OPENAI_API_KEY) throw new AiUnavailableError("OPENAI_API_KEY is not configured.");

    const base = OPENAI_BASE_URL.replace(/\/$/, "");
    let res: Response;
    try {
      res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: req.model ?? OPENAI_MODEL,
          messages: req.messages,
          temperature: req.temperature ?? 0.4,
          max_tokens: req.maxTokens ?? 1200,
          stream: false,
        }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (err) {
      throw new AiUnavailableError(
        `Could not reach the AI endpoint: ${err instanceof Error ? err.message : "network error"}`,
      );
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new AiUnavailableError(`AI endpoint error ${res.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      model?: string;
      usage?: { total_tokens?: number };
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new AiUnavailableError("The AI endpoint returned an empty response.");

    return {
      content,
      provider: "openai",
      model: data.model ?? req.model ?? OPENAI_MODEL,
      tokensUsed: data.usage?.total_tokens ?? null,
    };
  },
};
