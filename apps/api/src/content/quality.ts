import { textLength } from "../channels/channels.js";

/**
 * The quality gate. Every rule here is plain code: a model is not asked to mark
 * its own work. "block" stops scheduling until fixed or overridden by the owner.
 */
export interface Issue {
  level: "block" | "warn";
  code: "length" | "number" | "claim" | "banned" | "placeholder" | "duplicate" | "cliche" | "title";
  message: string;
}

export interface Claim {
  text: string;
  sourceQuote?: string | null;
  supported?: boolean;
  sourceUrl?: string;
}

export interface QualityInput {
  title?: string | null;
  body: string;
  limit: number;
  needsTitle?: boolean;
  evidence: Array<{ text: string; url?: string }>;
  /** Everything a model wrote for this post. Numbers found only in the body are the owner's own. */
  aiText: string;
  claims: Claim[];
  bannedPhrases: string[];
  recentPosts: string[];
}

const CLICHES = [
  "game-changer", "game changer", "unlock the", "unleash", "delve", "in today's fast-paced",
  "in today's digital", "ever-evolving", "supercharge", "take it to the next level", "revolutionize",
  "seamlessly", "cutting-edge", "look no further", "let that sink in", "here's the thing",
  "elevate your", "harness the power", "it's not just", "navigate the complexities",
];

const normalise = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\\n|\\"/g, " ")
    .replace(/[^\p{L}\p{N}%$€£.' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };

/**
 * Numbers with their kind, so "40%" is not backed up by "40 people". List
 * markers, small plain counts ("3 ways") and nearby years are not facts to
 * check. Numbers written as words are not caught.
 */
export function extractNumbers(text: string): Map<string, string> {
  const found = new Map<string, string>();
  const clean = text.replace(/https?:\/\/\S+/g, " ").replace(/^\s*\d+[.)]\s/gm, " ");
  const pattern =
    /([$€£])?\s?(?<![\p{L}\d.,])(\d[\d,]*(?:\.\d+)?)(?:\s?(%|percent\b|(?:x|k|m|bn|b)(?![\p{L}\d]))|\s(thousand|million|billion)\b)?/giu;
  const year = new Date().getFullYear();
  for (const m of clean.matchAll(pattern)) {
    const unit = (m[3] ?? m[4] ?? "").toLowerCase();
    const value = Number(m[2]!.replace(/,/g, "")) * (SCALE[unit] ?? 1);
    const kind = m[1] ? "money" : unit === "%" || unit === "percent" ? "percent" : unit === "x" ? "times" : "plain";
    if (kind === "plain" && (value <= 10 || Math.abs(value - year) <= 1)) continue;
    found.set(`${kind}:${value}`, m[0].trim());
  }
  return found;
}

function trigrams(s: string): Set<string> {
  const words = normalise(s.replace(/https?:\/\/\S+/g, "")).split(" ");
  return new Set(words.slice(2).map((_, i) => words.slice(i, i + 3).join(" ")));
}

export function similarity(a: string, b: string): number {
  const [x, y] = [trigrams(a), trigrams(b)];
  if (!x.size || !y.size) return 0;
  const shared = [...x].filter((t) => y.has(t)).length;
  return shared / Math.min(x.size, y.size);
}

export function checkClaims(claims: Claim[], evidence: QualityInput["evidence"]): Claim[] {
  const sources = evidence.map((e) => ({ text: normalise(e.text), url: e.url }));
  return claims.map((c) => {
    const quote = normalise(c.sourceQuote ?? "");
    const hit = quote.length >= 8 ? sources.find((s) => s.text.includes(quote)) : undefined;
    return { text: c.text, sourceQuote: c.sourceQuote, supported: !!hit, sourceUrl: hit?.url };
  });
}

export function checkQuality(input: QualityInput): { issues: Issue[]; claims: Claim[] } {
  const issues: Issue[] = [];
  const text = `${input.title ?? ""}\n${input.body}`;
  const lower = normalise(text);

  const length = textLength(input.body);
  if (length > input.limit) {
    issues.push({ level: "block", code: "length", message: `${length - input.limit} characters too long for this channel.` });
  }
  if (!input.body.trim()) issues.push({ level: "block", code: "length", message: "The post is empty." });
  if (input.needsTitle && !input.title?.trim()) {
    issues.push({ level: "block", code: "title", message: "This channel needs a title." });
  }

  const known = extractNumbers(input.evidence.map((e) => e.text).join("\n"));
  const byModel = extractNumbers(input.aiText);
  for (const [key, shown] of extractNumbers(text)) {
    if (byModel.has(key) && !known.has(key)) {
      issues.push({ level: "block", code: "number", message: `"${shown}" is not in anything you have told us.` });
    }
  }

  // Only claims still in the text matter; the owner may have cut some.
  const claims = checkClaims(
    input.claims.filter((c) => lower.includes(normalise(c.text))),
    input.evidence,
  );
  for (const c of claims.filter((c) => !c.supported)) {
    issues.push({ level: "warn", code: "claim", message: `No source found for: "${c.text}"` });
  }

  for (const phrase of input.bannedPhrases) {
    const p = normalise(phrase);
    if (p && lower.includes(p)) {
      issues.push({ level: "block", code: "banned", message: `Uses "${phrase}", which is on your never-say list.` });
    }
  }
  const placeholder = text.match(/\[(?:your|insert|name|company|link|x)\b[^\]]*\](?!\()|\{\{.*?\}\}|lorem ipsum/i);
  if (placeholder) {
    issues.push({ level: "block", code: "placeholder", message: `Has an unfilled placeholder: ${placeholder[0]}` });
  }
  const cliches = CLICHES.filter((c) => lower.includes(normalise(c)));
  if (cliches.length) {
    issues.push({ level: "warn", code: "cliche", message: `Reads like AI: ${cliches.map((c) => `"${c}"`).join(", ")}` });
  }
  if (input.recentPosts.some((p) => similarity(p, input.body) > 0.5)) {
    issues.push({ level: "block", code: "duplicate", message: "Too close to something you posted recently." });
  }
  return { issues, claims };
}
