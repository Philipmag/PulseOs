/**
 * What works for one brand, from its own results. Deliberately simple
 * statistics that can be shown to the owner: each trait's average lift over the
 * channel's usual result, pulled toward zero until there is enough data.
 */
export interface Traits {
  topic?: string;
  hook?: string;
  format?: string;
  length?: string;
}

export interface PostResult {
  id: string;
  platform: string;
  traits: Traits;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
  conversions: number;
}

export interface Insight {
  trait: keyof Traits;
  value: string;
  posts: number;
  /** 1.5 means half as much again as this brand's usual post. */
  multiple: number;
  confidence: "early" | "solid";
}

/** A click is worth more than a like, and a customer far more than either. */
export const WEIGHTS = { likes: 1, comments: 2, shares: 3, clicks: 5, conversions: 50 } as const;
const MIN_POSTS = 3;
const SHRINK = 3;

export const scoreOf = (p: PostResult): number =>
  (Object.keys(WEIGHTS) as Array<keyof typeof WEIGHTS>).reduce((sum, k) => sum + WEIGHTS[k] * p[k], 0);

export const lengthBucket = (body: string): string =>
  body.length < 280 ? "short" : body.length < 1000 ? "medium" : "long";

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

export function learn(posts: PostResult[]): Insight[] {
  // Compare within a channel: 20 likes is a lot on one network and little on another.
  const usual = new Map<string, number>();
  for (const platform of new Set(posts.map((p) => p.platform))) {
    usual.set(platform, median(posts.filter((p) => p.platform === platform).map(scoreOf)));
  }
  const groups = new Map<string, { trait: keyof Traits; value: string; lifts: number[] }>();
  for (const post of posts) {
    const lift = Math.log((scoreOf(post) + 1) / (usual.get(post.platform)! + 1));
    for (const trait of ["topic", "hook", "format", "length"] as const) {
      const value = post.traits[trait];
      if (!value) continue;
      const key = `${trait}:${value}`;
      const group = groups.get(key) ?? { trait, value, lifts: [] };
      group.lifts.push(lift);
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .filter((g) => g.lifts.length >= MIN_POSTS)
    .map((g) => ({
      trait: g.trait,
      value: g.value,
      posts: g.lifts.length,
      multiple: Number(Math.exp(g.lifts.reduce((a, b) => a + b, 0) / (g.lifts.length + SHRINK)).toFixed(2)),
      confidence: g.lifts.length >= 8 ? ("solid" as const) : ("early" as const),
    }))
    .filter((i) => i.multiple >= 1.15 || i.multiple <= 0.87)
    .sort((a, b) => Math.abs(Math.log(b.multiple)) - Math.abs(Math.log(a.multiple)));
}

const NAMES: Record<keyof Traits, (v: string) => string> = {
  topic: (v) => `posts about ${v}`,
  hook: (v) => `${v.replace(/_/g, " ")} openings`,
  format: (v) => `the ${v.replace(/_/g, " ")} format`,
  length: (v) => `${v} posts`,
};

export function describe(i: Insight): string {
  const subject = NAMES[i.trait](i.value);
  return `${subject[0]!.toUpperCase()}${subject.slice(1)}: ${i.multiple.toFixed(1)}x your usual result, over ${i.posts} posts`;
}

/** Every fourth draft tries something else, or the loop only repeats itself. */
export function guidance(insights: Insight[], draftNumber: number): { lines: string[]; experiment: boolean } {
  if (insights.length === 0) return { lines: [], experiment: false };
  if (draftNumber % 4 === 3) {
    return {
      experiment: true,
      lines: ["This one is an experiment. Use an opening and format other than the ones already known to work."],
    };
  }
  return { experiment: false, lines: insights.slice(0, 5).map(describe) };
}
