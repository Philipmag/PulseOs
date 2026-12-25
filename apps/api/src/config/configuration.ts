import { z } from "zod";

/**
 * Fail-fast configuration. The app refuses to boot with a missing/invalid
 * critical variable rather than discovering it mid-request.
 */
const flag = z.enum(["true", "false"]).default("false").transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PROCESS_ROLE: z.enum(["api", "worker", "all"]).default("api"),
  API_PORT: z.coerce.number().int().positive().default(4000),

  /** Where people reach this server. Needed for tracked links and secure cookies. */
  PUBLIC_URL: z.string().url().optional(),
  /** Lets anyone create an account. The first account is always allowed. */
  ALLOW_SIGNUP: flag,
  /** Lets the server call private addresses. For local development and tests. */
  ALLOW_PRIVATE_NETWORK: flag,

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  // AI — at least one provider key must be present for the ModelRouter to function.
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  /** Any OpenAI-compatible server, such as Ollama, vLLM or OpenRouter. */
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  ANTHROPIC_BASE_URL: z.string().url().default("https://api.anthropic.com"),
  /** Set to false when the OpenAI-compatible server has no embeddings endpoint. */
  EMBEDDINGS_ENABLED: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  MODEL_PRIMARY: z.string().default("claude-sonnet-4-6"),
  MODEL_SECONDARY: z.string().default("gpt-4o"),
  MODEL_EMBEDDING: z.string().default("text-embedding-3-large"),
  // pgvector ANN indexes (ivfflat/hnsw) cap at 2000 dimensions — see
  // packages/database/NOTES.md. A larger value would boot fine and then fail
  // every embedding insert, so reject it here instead of at runtime.
  EMBEDDING_DIMENSIONS: z.coerce
    .number()
    .int()
    .positive()
    .max(2000, "EMBEDDING_DIMENSIONS must be <= 2000 (pgvector ANN index limit)")
    .default(1536),

  // Encryption — required in production (Security Requirements / Execution Rule #4).
  ENCRYPTION_KEY: z.string().optional(),
});

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // An empty value in .env means "not set", so defaults and optionals apply.
  const set = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ""));
  const parsed = schema.safeParse(set);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const cfg = parsed.data;

  if (!cfg.ANTHROPIC_API_KEY && !cfg.OPENAI_API_KEY) {
    throw new Error(
      "At least one of ANTHROPIC_API_KEY or OPENAI_API_KEY must be set — the ModelRouter has no provider otherwise.",
    );
  }
  if (cfg.NODE_ENV === "production" && !cfg.ENCRYPTION_KEY) {
    throw new Error(
      "ENCRYPTION_KEY is required in production to encrypt platform OAuth tokens at rest.",
    );
  }

  return cfg;
}
