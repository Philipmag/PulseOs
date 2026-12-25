import { checkQuality, extractNumbers, similarity, type QualityInput } from "./quality.js";

const base: QualityInput = {
  body: "", limit: 500, evidence: [{ text: "We have 1,200 customers. Plans start at $19. Churn fell 40%.", url: "https://x.test/" }],
  aiText: "", claims: [], bannedPhrases: [], recentPosts: [],
};
const check = (body: string, more: Partial<QualityInput> = {}) => checkQuality({ ...base, body, aiText: body, ...more });
const codes = (body: string, more?: Partial<QualityInput>) => check(body, more).issues.map((i) => i.code);

describe("number checks", () => {
  it.each([
    ["1200 customers", []],
    ["1.2k customers", []],
    ["40 percent less churn", []],
    ["only $19", []],
    ["40 customers", ["number"]], // 40% is not 40.
    ["19% more", ["number"]], // $19 is not 19%.
    ["$1,900 saved", ["number"]],
    ["3x faster", ["number"]],
    ["3 ways to do it", []],
    ["1. First\n12. Twelfth", []],
    ["see https://x.test/p/98765", []],
    [`the ${new Date().getFullYear()} guide`, []],
    ["used by 2 million people", ["number"]],
  ])("%s", (body, expected) => expect(codes(body)).toEqual(expected));

  it("treats numbers the owner typed as the owner's", () => {
    expect(codes("77 people", { aiText: "some people" })).toEqual([]);
  });
  it("does not read words as units", () => {
    expect([...extractNumbers("500 kids, 30 minutes").keys()]).toEqual(["plain:500", "plain:30"]);
  });
});

describe("other checks", () => {
  it("counts characters as people see them", () => {
    expect(codes("👩‍👩‍👧".repeat(5), { limit: 5 })).toEqual([]);
    expect(codes("abcdef", { limit: 5 })).toEqual(["length"]);
  });
  it("flags a quote that is not in the source, and forgets claims that were cut", () => {
    const claims = [{ text: "churn fell", sourceQuote: "churn halved overnight" }];
    expect(codes("Our churn fell", { claims })).toEqual(["claim"]);
    expect(codes("Something else", { claims })).toEqual([]);
  });
  it("matches quotes across punctuation and case", () => {
    const { claims } = check("Churn fell", { claims: [{ text: "Churn fell", sourceQuote: "“churn FELL 40%”" }] });
    expect(claims[0]).toMatchObject({ supported: true, sourceUrl: "https://x.test/" });
  });
  it("finds placeholders, banned phrases and clichés, but not Markdown links", () => {
    expect(codes("Hi [Your name]")).toEqual(["placeholder"]);
    expect(codes("See [your docs](https://x.test)")).toEqual([]);
    expect(codes("Pure Synergy", { bannedPhrases: ["synergy"] })).toEqual(["banned"]);
    expect(codes("A real game-changer")).toEqual(["cliche"]);
  });
  it("spots near repeats only", () => {
    const a = "late invoices cost designers more than they think every single month";
    expect(similarity(a, `${a} really`)).toBeGreaterThan(0.9);
    expect(similarity(a, "a completely different thought about pricing your first project")).toBe(0);
  });
});
