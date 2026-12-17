/** Provider-independent AI types. */

export type AiRole = "system" | "user" | "assistant";

export type AiMessage = {
  role: AiRole;
  content: string;
};

export type AiRequest = {
  messages: AiMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** Optional signal so providers can log/segment usage */
  purpose?: "tutor" | "hint" | "explain" | "generate";
};

export type AiResponse = {
  content: string;
  provider: string;
  model: string;
  tokensUsed: number | null;
};

export interface AiProvider {
  readonly name: string;
  readonly isConfigured: boolean;
  chat(req: AiRequest): Promise<AiResponse>;
}

export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}
