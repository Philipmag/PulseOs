import type { ChatMessage, ModelProvider, ProviderResult } from "../ai.types.js";
import { postJson } from "./http.js";

/**
 * Anthropic Messages API adapter. Sampling parameters are left out on purpose:
 * current Claude models reject them.
 */
export class AnthropicProvider implements ModelProvider {
  readonly name = "anthropic";

  constructor(
    private readonly apiKey: string,
    private readonly base: string,
  ) {}

  async complete(model: string, messages: ChatMessage[], maxTokens: number): Promise<ProviderResult> {
    const system = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");
    const data = await postJson<{
      content: Array<{ type: string; text?: string }>;
      stop_reason: string | null;
      usage: { input_tokens: number; output_tokens: number };
    }>(
      "Anthropic",
      `${this.base}/v1/messages`,
      { "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      {
        model,
        max_tokens: maxTokens,
        ...(system ? { system } : {}),
        messages: messages.filter((m) => m.role !== "system"),
      },
    );
    if (data.stop_reason === "refusal") throw new Error("The model declined this request.");
    if (data.stop_reason === "max_tokens") throw new Error("The model ran out of room before finishing.");
    return {
      text: data.content.map((b) => (b.type === "text" ? (b.text ?? "") : "")).join(""),
      model,
      provider: this.name,
      usage: { inputTokens: data.usage.input_tokens, outputTokens: data.usage.output_tokens },
    };
  }
}
