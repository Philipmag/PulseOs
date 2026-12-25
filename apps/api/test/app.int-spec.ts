import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { FakeInternet, SITE, type Prompt } from "./harness.js";

const net = new FakeInternet();
let app: NestExpressApplication;
let publisher: import("../src/content/publisher.service.js").PublisherService;
let prisma: import("../src/prisma/prisma.service.js").PrismaService;
let base: string;
let owner: string;
let brandId: string;
let connectionId: string;

const api = (cookie = owner) => {
  const wrap = (m: "get" | "post" | "put" | "patch" | "delete") => (path: string) =>
    request(app.getHttpServer())[m](`/api/v1${path}`).set("Cookie", cookie);
  return { get: wrap("get"), post: wrap("post"), put: wrap("put"), patch: wrap("patch"), delete: wrap("delete") };
};
const signup = async (email: string): Promise<string> => {
  const res = await request(app.getHttpServer()).post("/api/v1/auth/signup").send({ email, password: "correct horse battery" });
  expect(res.status).toBe(201);
  return res.headers["set-cookie"]![0]!.split(";")[0]!;
};
const draft = (body: string, extra: object = {}) => ({
  body, topic: "Late invoices", hook: "question", format: "single_point", why: "Because", claims: [], ...extra,
});
let n = 0;
/** Bodies that share no three-word run, so the duplicate check stays quiet. */
const unique = (): string => {
  n += 1;
  return Array.from({ length: 8 }, (_, i) => `w${String.fromCharCode(97 + n)}${String.fromCharCode(97 + i)}`).join(" ");
};
const newPost = async (body = unique(), extra: object = {}, input: object = {}) => {
  net.model = () => draft(body, extra);
  const res = await api().post(`/brands/${brandId}/posts`).send({ platform: "mastodon", ...input });
  expect(res.status).toBe(201);
  return res.body.data;
};
const schedule = (id: string, extra: object = {}) =>
  api().post(`/brands/${brandId}/posts/${id}/schedule`).send({ connectionId, ...extra });
const post = (id: string) => prisma.contentItem.findUniqueOrThrow({ where: { id } });
const statuses = () => net.calls.filter((c) => c.method === "POST" && c.url === "/api/v1/statuses");

beforeAll(async () => {
  base = await net.start();
  Object.assign(process.env, {
    NODE_ENV: "test",
    PROCESS_ROLE: "all",
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    OPENAI_API_KEY: "test",
    ANTHROPIC_API_KEY: "",
    OPENAI_BASE_URL: `${base}/v1`,
    EMBEDDINGS_ENABLED: "false",
    ALLOW_PRIVATE_NETWORK: "true",
    PUBLIC_URL: "https://app.example.com",
    DATA_DIR: mkdtempSync(join(tmpdir(), "pulseos-")),
    AWS_ACCESS_KEY_ID: "",
    ALLOW_SIGNUP: "true",
    ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  });
  const { AppModule } = await import("../src/app.module.js");
  const { setupApp } = await import("../src/app.setup.js");
  const { PublisherService } = await import("../src/content/publisher.service.js");
  const { PrismaService } = await import("../src/prisma/prisma.service.js");
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0, "127.0.0.1");
  publisher = app.get(PublisherService);
  await publisher.onModuleDestroy(); // Tests decide when to publish.
  prisma = app.get(PrismaService);
  if (!/test/.test(process.env.TEST_DATABASE_URL ?? "")) throw new Error("TEST_DATABASE_URL must name a test database");
  await prisma.user.deleteMany();
  net.handler = (c) => {
    if (c.url === "/" || c.url === "/pricing") return { body: SITE };
    if (c.url === "/api/v1/accounts/verify_credentials") {
      return c.headers.authorization === "Bearer good" ? { body: { id: "7", acct: "tally" } } : { status: 401 };
    }
    if (c.url === "/api/v1/statuses") return { body: { id: "99", url: "https://m.example/99" } };
    if (c.url === "/api/v1/statuses/99") return { body: { favourites_count: 4, replies_count: 1, reblogs_count: 2 } };
    return { status: 404 };
  };
  owner = await signup("owner@example.com");
});
afterAll(async () => {
  await app?.close();
  net.stop();
});
beforeEach(() => (net.calls.length = 0));

describe("brand from a URL", () => {
  it("reads the site and fills in the profile, without an embedding provider", async () => {
    net.model = (m: Prompt[]) =>
      m.at(-1)!.content.includes("Return JSON with: industry")
        ? { industry: "Invoicing", products: [{ name: "Tallybird", description: "Chases invoices", price: "$49" }], voiceRules: ["Short sentences."] }
        : "Tallybird helps freelance designers get paid.";
    const res = await api().post("/brands").send({ name: "Tallybird", websiteUrl: base });
    expect(res.status).toBe(201);
    brandId = res.body.data.id;
    for (let i = 0; i < 100; i++) {
      const job = (await api().get(`/brands/${brandId}/sync`)).body.data;
      if (job?.status === "completed" || job?.status === "failed") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const brand = (await api().get(`/brands/${brandId}`)).body.data;
    expect(brand).toMatchObject({ industry: "Invoicing", voiceRules: ["Short sentences."] });
    expect(brand.companyDescription).toContain("freelance designers");
    expect(brand.products[0].price).toBeUndefined(); // $49 is not on the site.
  });

  it("reads an uploaded file, with no storage service set up", async () => {
    const up = await api().post(`/brands/${brandId}/files`).attach("file", Buffer.from("Tallybird was founded in Leeds by two illustrators."), "../../notes.txt");
    expect(up.status).toBe(201);
    await api().post(`/brands/${brandId}/sync`);
    let text: string | null = null;
    for (let i = 0; i < 100 && !text; i++) {
      await new Promise((r) => setTimeout(r, 100));
      text = (await prisma.brandFile.findUniqueOrThrow({ where: { id: up.body.data.id } })).extractedText;
    }
    expect(text).toContain("Leeds");
    for (let i = 0; i < 100; i++) {
      if ((await api().get(`/brands/${brandId}/sync`)).body.data.status === "completed") break;
      await new Promise((r) => setTimeout(r, 100));
    }
  });

  it("does not duplicate stored text when read again", async () => {
    const { BrandBrainService } = await import("../src/brands/brand-brain.service.js");
    const count = () => prisma.brandEmbedding.count({ where: { brandId } });
    const before = await count();
    await app.get(BrandBrainService).ingestText(brandId, "Chases late invoices", "website", undefined, { url: `${base}/` });
    expect(before).toBeGreaterThan(0);
    expect(await count()).toBe(before);
  });
});

describe("access", () => {
  it("is closed to strangers and to other accounts", async () => {
    expect((await request(app.getHttpServer()).get(`/api/v1/brands/${brandId}`)).status).toBe(401);
    const other = api(await signup("other@example.com"));
    for (const path of ["", "/posts", "/ideas", "/signals", "/connections", "/insights", "/export", "/sync", "/brain-health"]) {
      expect([path, (await other.get(`/brands/${brandId}${path}`)).status]).toEqual([path, 404]);
    }
    expect((await other.put(`/brands/${brandId}`).send({ name: "Mine" })).status).toBe(404);
  });

  it("rejects a wrong password and a cross-site write", async () => {
    const login = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: "owner@example.com", password: "nope" });
    expect(login.status).toBe(401);
    const forged = await api().put(`/brands/${brandId}`).set("Origin", "https://evil.example").send({ name: "Hacked" });
    expect(forged.status).toBe(403);
  });

  it("refuses non-web addresses", async () => {
    expect((await api().post("/brands").send({ name: "X", websiteUrl: "file:///etc/passwd" })).status).toBe(400);
  });
});

describe("drafts", () => {
  it("rewrites once, then blocks a number nobody provided", async () => {
    const made = await newPost("Do late invoices hurt? 87% of designers say yes.");
    expect(net.prompts.at(-1)!.at(-1)!.content).toContain('"87%" is not in anything');
    expect(made.issues).toEqual([expect.objectContaining({ level: "block", code: "number" })]);

    connectionId = (
      await api().post(`/brands/${brandId}/connections`).send({ platform: "mastodon", credentials: { instance: base, accessToken: "good" } })
    ).body.data.id;
    const res = await schedule(made.id);
    expect(res.status).toBe(409);
    expect((await post(made.id)).status).toBe("draft");
  });

  it("accepts facts from the site and links each to its source", async () => {
    const body = "1,200 designers already stopped chasing invoices by hand.";
    const made = await newPost(body, { claims: [{ text: "1,200 designers", sourceQuote: "1,200 designers use it" }] });
    expect(made.issues).toEqual([]);
    expect(made.claims[0]).toMatchObject({ supported: true, sourceUrl: expect.stringContaining(base) });
  });

  it("trusts the owner's own number, but not one typed by an API key", async () => {
    const made = await newPost("Invoices are a chore for most people we meet");
    const edit = { body: "Invoices ate 14 hours of my month" };
    const byOwner = await api().patch(`/brands/${brandId}/posts/${made.id}`).send(edit);
    expect(byOwner.body.data).toMatchObject({ issues: [], humanEdited: true });

    const { key } = (await api().post("/auth/keys").send({ name: "agent" })).body.data;
    const second = await newPost("Paperwork never ends when you work alone");
    const byKey = await request(app.getHttpServer())
      .patch(`/api/v1/brands/${brandId}/posts/${second.id}`).set("Authorization", `Bearer ${key}`).send(edit);
    expect(byKey.body.data.issues[0]).toMatchObject({ code: "number", level: "block" });
  });

  it("feeds edits, rejections and rules into the next prompt", async () => {
    await api().put(`/brands/${brandId}`).send({ bannedPhrases: ["synergy"] });
    const bad = await newPost();
    await api().post(`/brands/${brandId}/posts/${bad.id}/reject`).send({ reason: "Too salesy for us" });
    const edited = await newPost();
    await api().patch(`/brands/${brandId}/posts/${edited.id}`).send({ body: "My own way of saying it, plainly put" });
    await schedule(edited.id, { at: "2099-01-01T09:00:00Z" });
    await newPost();
    const prompt = net.prompts.at(-1)!.map((m) => m.content).join("\n");
    for (const text of ["Too salesy for us", "My own way of saying it", "synergy", "Short sentences."]) expect(prompt).toContain(text);
  });

  it("answers clearly when the model never returns usable JSON", async () => {
    net.model = () => "I would rather chat";
    expect((await api().post(`/brands/${brandId}/posts`).send({ platform: "mastodon" })).status).toBe(502);
  });

  it("only lets an idea cite a customer comment that exists", async () => {
    await api().post(`/brands/${brandId}/signals`).send({ text: "I hate reminding clients to pay me." });
    net.model = () => ({ ideas: [{ topic: "The awkward reminder", signals: ["S1", "S42"] }] });
    const res = await api().post(`/brands/${brandId}/ideas`);
    expect(res.body.data[0].scoreComponents.signals).toHaveLength(1);
  });
});

describe("publishing", () => {
  it("rejects bad credentials and never returns good ones", async () => {
    const bad = await api().post(`/brands/${brandId}/connections`).send({ platform: "mastodon", credentials: { instance: base, accessToken: "bad" } });
    expect(bad.status).toBe(400);
    expect(JSON.stringify((await api().get(`/brands/${brandId}/connections`)).body)).not.toContain("good");
    expect((await prisma.platformConnection.findFirstOrThrow({ where: { brandId } })).credentials).not.toContain("good");
  });

  it("sends each post once with many workers racing", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await newPost()).id);
    for (const id of ids) expect((await schedule(id)).status).toBe(200);
    await Promise.all(Array.from({ length: 12 }, () => publisher.publishNext()));
    expect(statuses()).toHaveLength(4);
    expect(new Set(statuses().map((c) => c.headers["idempotency-key"]))).toEqual(new Set(ids));
    for (const id of ids) expect((await post(id)).status).toBe("published");
  });

  it("retries a rate limit later, and reports a refusal", async () => {
    const normal = net.handler;
    const slow = await newPost();
    await schedule(slow.id);
    net.handler = () => ({ status: 429 });
    await publisher.publishNext();
    expect(await post(slow.id)).toMatchObject({ status: "scheduled", attempts: 1 });
    expect((await post(slow.id)).scheduledAt!.getTime()).toBeGreaterThan(Date.now() + 30_000);
    await api().post(`/brands/${brandId}/posts/${slow.id}/unschedule`);

    const refused = await newPost();
    await schedule(refused.id);
    net.handler = () => ({ status: 422, body: { error: "nope" } });
    await publisher.publishNext();
    expect(await post(refused.id)).toMatchObject({ status: "failed", lastError: expect.stringContaining("422") });
    net.handler = normal;
  });

  it("stops and asks when a webhook drops the line mid-send", async () => {
    const hook = (await api().post(`/brands/${brandId}/connections`).send({ platform: "webhook", credentials: { url: `${base}/hook` } })).body.data.id;
    const made = await newPost(unique(), {}, { platform: "webhook" });
    await schedule(made.id, { connectionId: hook });
    const normal = net.handler;
    net.handler = () => ({ hang: true });
    await publisher.publishNext();
    net.handler = normal;
    expect((await post(made.id)).status).toBe("needs_check");
    expect(await publisher.publishNext()).toBe(false);
    await api().post(`/brands/${brandId}/posts/${made.id}/resolve`).send({ published: true });
    expect((await post(made.id)).status).toBe("published");
  });
});

describe("results", () => {
  it("counts people, not bots, and one conversion per visitor", async () => {
    const link = "https://tallybird.example/start?plan=solo";
    const made = await newPost(`${unique()} ${link}`, {}, { linkUrl: link });
    await schedule(made.id);
    await publisher.publishNext();
    const sent = JSON.parse(statuses()[0]!.body).status as string;
    const code = sent.match(/https:\/\/app\.example\.com\/r\/(\S+)/)![1]!;
    expect(sent).not.toContain("tallybird.example");

    const visit = (agent: string) => request(app.getHttpServer()).get(`/r/${code}`).set("User-Agent", agent);
    await visit("Slackbot-LinkExpanding 1.0");
    const res = await visit("Mozilla/5.0 (iPhone) Safari");
    const to = new URL(res.headers.location!);
    expect(to.origin + to.pathname).toBe("https://tallybird.example/start");
    expect(to.searchParams.get("plan")).toBe("solo");
    const pclid = to.searchParams.get("pclid")!;
    for (const id of [pclid, pclid, "00000000-0000-4000-8000-000000000000", "junk"]) {
      expect((await request(app.getHttpServer()).get("/c").query({ pclid: id, e: "signup", v: 19 })).status).toBe(204);
    }
    const { posts } = (await api().get(`/brands/${brandId}/insights`)).body.data;
    expect(posts.find((p: { id: string }) => p.id === made.id)).toMatchObject({ clicks: 1, conversions: 1, value: 19 });
  });

  it("changes the next draft's instructions once results come in", async () => {
    await publisher.pollMetrics();
    // Enough ordinary posts that the good ones stand out from the usual result.
    await prisma.contentItem.createMany({
      data: [1, 2, 3].map(() => ({ brandId, contentType: "post", body: unique(), platform: "mastodon", status: "published" })),
    });
    const published = await prisma.contentItem.findMany({ where: { brandId, status: "published", platform: "mastodon" } });
    expect(published.length).toBeGreaterThanOrEqual(7);
    // Three question posts did well and the rest did not, two days ago.
    for (const [i, p] of published.entries()) {
      await prisma.contentItem.update({
        where: { id: p.id },
        data: { publishedAt: new Date(Date.now() - 2 * 86_400_000), traits: { hook: i < 3 ? "question" : "story", topic: `t${i}` } },
      });
      await prisma.performanceSnapshot.create({
        data: { contentItemId: p.id, platform: "mastodon", likes: i < 3 ? 80 : 1, snapshotAt: new Date(Date.now() + 1000) },
      });
    }
    for (let i = 0; i < 2; i++) await newPost(); // One in four is an experiment, so look at two.
    const prompts = net.prompts.slice(-2).map((p) => p.map((m) => m.content).join("\n"));
    expect(prompts.some((p) => /Question openings: \d+\.\dx your usual result, over 3 posts/.test(p))).toBe(true);
  });
});

describe("MCP", () => {
  const connect = async (canPublish: boolean) => {
    const { key } = (await api().post("/auth/keys").send({ name: "mcp", canPublish })).body.data;
    const client = new Client({ name: "test", version: "1" });
    const url = new URL(`http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/mcp`);
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${key}` } } }) as never);
    return client;
  };
  const textOf = (r: unknown) => (r as { content: Array<{ text: string }> }).content[0]!.text;

  it("works with the official client and keeps drafting separate from publishing", async () => {
    const client = await connect(false);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("create_draft");
    expect(names).not.toContain("schedule_post");
    const body = unique();
    net.model = () => draft(body);
    const made = JSON.parse(textOf(await client.callTool({ name: "create_draft", arguments: { brandId, platform: "mastodon" } })));
    expect(made.status).toBe("draft");
    const blocked = await client.callTool({ name: "schedule_post", arguments: { brandId, postId: made.id, connectionId } });
    expect(blocked.isError).toBe(true);
    expect((await post(made.id)).status).toBe("draft");
    await client.close();

    const trusted = await connect(true);
    const ok = await trusted.callTool({ name: "schedule_post", arguments: { brandId, postId: made.id, connectionId, at: "2099-01-01T00:00:00Z" } });
    expect(JSON.parse(textOf(ok)).status).toBe("scheduled");
    const foreign = await trusted.callTool({ name: "get_brand", arguments: { brandId: "00000000-0000-4000-8000-000000000000" } });
    expect(foreign.isError).toBe(true);
    await trusted.close();
  });
});

it("returns scheduled posts to draft when their channel is disconnected", async () => {
  const made = await newPost();
  await schedule(made.id, { at: "2099-01-01T00:00:00Z" });
  await api().delete(`/brands/${brandId}/connections/${connectionId}`);
  expect((await post(made.id)).status).toBe("draft");
});
