import { retry } from "../../common/retry.js";

class ModelHttpError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** JSON POST with a deadline, retrying only rate limits and server errors. */
export function postJson<T>(
  label: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs = 120_000,
): Promise<T> {
  return retry(
    async () => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const text = (await res.text()).slice(0, 500);
        throw new ModelHttpError(`${label} ${res.status}: ${text}`, res.status === 429 || res.status >= 500);
      }
      return (await res.json()) as T;
    },
    { retries: 2, delayMs: 1000, shouldRetry: (e) => e instanceof ModelHttpError && e.retryable },
  );
}
