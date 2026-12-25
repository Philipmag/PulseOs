import { useCallback, useEffect, useState } from "react";

export interface Issue { level: "block" | "warn"; code: string; message: string }
export interface Claim { text: string; sourceQuote?: string | null; supported?: boolean; sourceUrl?: string }
export interface Post {
  id: string;
  platform: string;
  title: string | null;
  body: string;
  status: "draft" | "scheduled" | "publishing" | "published" | "failed" | "needs_check" | "rejected";
  scheduledAt: string | null;
  publishedAt: string | null;
  lastError: string | null;
  rationale: string | null;
  linkUrl: string | null;
  issues: Issue[] | null;
  claims: Claim[] | null;
  humanEdited: boolean;
  metadata: { learned?: string[]; experiment?: boolean } | null;
}
export interface Brand {
  id: string;
  name: string;
  websiteUrl: string | null;
  industry: string | null;
  companyDescription: string | null;
  products: Array<{ name: string; description: string; price?: string }> | null;
  voiceRules: string[];
  bannedPhrases: string[];
}
export interface Channel {
  id: string;
  label: string;
  limit: number;
  help: string;
  needsTitle: boolean;
  readsResults: boolean;
  fields: Array<{ key: string; label: string; secret?: boolean; placeholder?: string }>;
}
export interface Catalog { channels: Channel[]; tracksLinks: boolean }
export interface Connection { id: string; platform: string; platformAccountName: string | null; status: string }
export interface Idea {
  id: string;
  topic: string;
  scoreComponents: { angle?: string; why?: string; signals?: Array<{ text: string; url: string | null; source: string }> };
}
export interface Signal { id: string; source: string; sourceUrl: string | null; rawContent: string }
export interface Sync { status: string; progress: number; error: string | null; output: { warnings?: string[] } | null }
export interface Insights {
  posts: Array<{
    id: string; title: string | null; body: string; url: string | null; platform: string; publishedAt: string | null;
    likes: number; comments: number; shares: number; clicks: number; conversions: number; value: number; measured: boolean;
  }>;
  learned: Array<{ summary: string; confidence: "early" | "solid"; multiple: number }>;
  comparedPosts: number;
  totals: { posts: number; clicks: number; conversions: number; value: number };
}
export interface ApiKey { id: string; name: string; canPublish: boolean; lastUsedAt: string | null }

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  const isForm = body instanceof FormData;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers: body === undefined || isForm ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("We could not reach the server. Check your connection and try again.", 0);
  }
  const answer = (await res.json().catch(() => null)) as { data?: T; message?: string; issues?: Issue[] } | null;
  if (res.ok) return answer?.data as T;
  if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event("signed-out"));
  if (res.status === 429) throw new ApiError("That is a lot of requests at once. Wait a minute and try again.", 429);
  const details = answer?.message === "Validation failed" ? answer.issues?.map((i) => i.message).join(" ") : answer?.message;
  throw new ApiError(details || "Something went wrong on our side. Try again.", res.status);
}

export interface Loaded<T> { data: T | undefined; error: string | undefined; reload: () => Promise<void> }

/** Loads a path, keeps the last good answer while reloading, ignores late answers. */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api<T>(path);
      setState((s) => (s.path === path ? { path, data } : s));
    } catch (e) {
      setState((s) => (s.path === path ? { ...s, error: (e as Error).message } : s));
    }
  }, [path]);
  useEffect(() => {
    setState((s) => (s.path === path ? s : { path }));
    void reload();
  }, [path, reload]);
  const current = state.path === path;
  return { data: current ? state.data : undefined, error: current ? state.error : undefined, reload };
}

/** Runs one action at a time and holds its error for display next to the button. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (name: string, action: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(name);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, run };
}
