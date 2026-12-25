import { guidance, learn, type PostResult } from "./learning.js";

const post = (hook: string, likes: number, platform = "x", more: Partial<PostResult> = {}): PostResult => ({
  id: "", platform, traits: { hook }, likes, comments: 0, shares: 0, clicks: 0, conversions: 0, ...more,
});
const many = (n: number, make: () => PostResult) => Array.from({ length: n }, make);

describe("learn", () => {
  it("says nothing from too little data", () => {
    expect(learn([])).toEqual([]);
    expect(learn([...many(2, () => post("question", 100)), ...many(2, () => post("story", 1))])).toEqual([]);
  });
  it("finds what works and what does not, more surely with more posts", () => {
    const few = learn([...many(3, () => post("question", 80)), ...many(4, () => post("story", 10))]);
    const lots = learn([...many(9, () => post("question", 80)), ...many(12, () => post("story", 10))]);
    expect(few[0]).toMatchObject({ value: "question", confidence: "early" });
    expect(lots[0]).toMatchObject({ value: "question", confidence: "solid" });
    expect(lots[0]!.multiple).toBeGreaterThan(few[0]!.multiple);
  });
  it("compares within a channel, so a bigger network does not look like a better hook", () => {
    const flat = learn([...many(4, () => post("question", 500, "big")), ...many(4, () => post("story", 5, "small"))]);
    expect(flat).toEqual([]);
  });
  it("lets customers outweigh likes", () => {
    const r = learn([...many(4, () => post("story", 5, "x", { conversions: 2 })), ...many(5, () => post("question", 30))]);
    expect(r[0]).toMatchObject({ value: "story" });
    expect(r[0]!.multiple).toBeGreaterThan(1);
  });
});

it("tries something new every fourth draft", () => {
  const found = learn([...many(3, () => post("question", 80)), ...many(4, () => post("story", 10))]);
  expect([0, 1, 2, 3, 4].map((n) => guidance(found, n).experiment)).toEqual([false, false, false, true, false]);
  expect(guidance([], 3).experiment).toBe(false);
});
