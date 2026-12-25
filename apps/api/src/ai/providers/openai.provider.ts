import type { ChatMessage, ModelProvider, ProviderResult } from "../ai.types.js";
import { postJson } from "./http.js";

/**
 * OpenAI adapter, also used for any OpenAI-compatible server. `dimensions` keeps
 * text-embedding-3-large under pgvector's index limit (packages/database/NOTES.md).
 */
export class OpenAIProvider implements ModelProvider {
  readonly name = "openai";

  constructor(
    private readonly apiKey: string,
    private readonly base: string,
  ) {}

  private headers(): Record<string, string> {
    return { authorization: `Bearer ${this.apiKey}` };
  }

  async complete(model: string, messages: ChatMessage[], maxTokens: number): Promise<ProviderResult> {
    // OpenAI's newer models only take max_completion_tokens; most compatible servers only take max_tokens.
    const limit = this.base.includes("api.openai.com") ? "max_completion_tokens" : "max_tokens";
    const data = await postJson<{
      choices: Array<{ finish_reason?: string; message: { content: string | null } }>;
      usage?: { prompt_tokens: number; completion_tokens: number };
    }>("OpenAI", `${this.base}/chat/completions`, this.headers(), { model, messages, [limit]: maxTokens });
    if (data.choices[0]?.finish_reason === "length") {
      throw new Error("The model ran out of room before finishing.");
    }
    return {
      text: data.choices[0]?.message.content ?? "",
      model,
      provider: this.name,
      usage: {
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
      },
    };
  }

  async embed(model: string, inputs: string[], dimensions: number): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < inputs.length; i += 64) {
      const data = await postJson<{ data: Array<{ embedding: number[]; index: number }> }>(
        "OpenAI embeddings",
        `${this.base}/embeddings`,
        this.headers(),
        { model, input: inputs.slice(i, i + 64), dimensions },
      );
      out.push(...data.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
    }
    return out;
  }
}
