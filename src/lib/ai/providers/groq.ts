/**
 * Groq provider — free-tier, OpenAI-compatible chat completions API.
 * Docs: https://console.groq.com/docs/quickstart
 */
import { env } from "@/lib/env";
import type { AiProvider, AiRequest, AiResponse } from "../types";
import { AiUnavailableError } from "../types";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export const groqProvider: AiProvider = {
  name: "groq",
  get isConfigured() {
    return Boolean(env().GROQ_API_KEY);
  },

  async chat(req: AiRequest): Promise<AiResponse> {
    const key = env().GROQ_API_KEY;
    if (!key) {
      throw new AiUnavailableError("GROQ_API_KEY is not configured.");
    }

    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: req.model || env().GROQ_MODEL,
          messages: req.messages,
          temperature: req.temperature ?? 0.4,
          max_tokens: req.maxTokens ?? 1200,
          stream: false,
        }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (err) {
      throw new AiUnavailableError(
        `Could not reach Groq: ${err instanceof Error ? err.message : "network error"}`,
      );
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      if (res.status === 401 || res.status === 403) {
        throw new AiUnavailableError("Groq rejected the API key. Check GROQ_API_KEY.");
      }
      if (res.status === 429) {
        throw new AiUnavailableError("Groq rate limit reached — try again in a moment.");
      }
      throw new AiUnavailableError(`Groq error ${res.status}: ${detail.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      model?: string;
      usage?: { total_tokens?: number };
    };

    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new AiUnavailableError("Groq returned an empty response.");

    return {
      content,
      provider: "groq",
      model: data.model ?? req.model ?? env().GROQ_MODEL,
      tokensUsed: data.usage?.total_tokens ?? null,
    };
  },
};
