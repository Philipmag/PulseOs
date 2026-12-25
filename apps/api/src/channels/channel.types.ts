import type { SafeRequest, SafeResponse } from "../common/safe-fetch.js";

export type Credentials = Record<string, string>;
export type Http = (url: string, req?: SafeRequest) => Promise<SafeResponse>;

export interface PostInput {
  /** Stable for a post, so channels that support it can drop repeats. */
  id: string;
  title: string | null;
  body: string;
}

export interface Metrics {
  likes: number;
  comments: number;
  shares: number;
}

export interface Channel {
  id: string;
  label: string;
  /** Character limit the channel enforces. */
  limit: number;
  /** How to write for it, passed to the model. */
  style: string;
  needsTitle?: boolean;
  /** A repeated request cannot create a second post. */
  idempotent?: boolean;
  help: string;
  fields: Array<{ key: string; label: string; secret?: boolean; placeholder?: string }>;
  /** Checks the credentials and returns the account they belong to. */
  connect(c: Credentials, http: Http): Promise<{ accountId: string; name: string; extra?: Credentials }>;
  publish(c: Credentials, post: PostInput, http: Http): Promise<{ id: string; url?: string }>;
  metrics?(c: Credentials, postId: string, http: Http): Promise<Metrics>;
}

/**
 * retry: the post certainly did not go out. fatal: it was refused.
 * unknown: it may have gone out, so a person must look before trying again.
 */
export class PublishError extends Error {
  constructor(
    message: string,
    readonly kind: "retry" | "fatal" | "unknown",
  ) {
    super(message);
  }
}
