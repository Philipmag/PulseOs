import { RequestError, type SafeRequest } from "../common/safe-fetch.js";
import type { Http } from "./channel.types.js";
import { CHANNELS, linkFacets } from "./channels.js";

type Call = { url: string; req: SafeRequest };
function fake(...replies: Array<object | Error | { status: number }>) {
  const calls: Call[] = [];
  const http: Http = async (url, req = {}) => {
    calls.push({ url, req });
    const r = replies.shift() ?? {};
    if (r instanceof Error) throw r;
    const status = "status" in r ? (r.status as number) : 200;
    return { status, headers: { "x-restli-id": "urn:li:share:1" }, body: JSON.stringify(r), url };
  };
  return { http, calls };
}
const post = { id: "p1", title: "T", body: "Hello <b> & bye" };
const ch = (id: string) => CHANNELS.get(id)!;

it("marks Bluesky links by byte, not by character", () => {
  expect(linkFacets("é👋 https://a.co/x.")[0]!.index).toEqual({ byteStart: 7, byteEnd: 21 });
});
it("posts to Bluesky with a fresh session", async () => {
  const { http, calls } = fake({ accessJwt: "j", did: "did:1", handle: "me.test" }, { uri: "at://did:1/app.bsky.feed.post/abc" });
  const sent = await ch("bluesky").publish({ handle: "@me.test", appPassword: "p" }, post, http);
  expect(sent.url).toBe("https://bsky.app/profile/me.test/post/abc");
  expect(JSON.parse(calls[1]!.req.body!)).toMatchObject({ repo: "did:1", record: { text: post.body } });
});
it("posts to LinkedIn as the member", async () => {
  const { http, calls } = fake({});
  const sent = await ch("linkedin").publish({ accessToken: "t", personId: "9" }, post, http);
  expect(sent.id).toBe("urn:li:share:1");
  expect(JSON.parse(calls[0]!.req.body!).author).toBe("urn:li:person:9");
});
it("escapes text for WordPress and Slack", async () => {
  const wp = fake({ id: 1, link: "l" });
  await ch("wordpress").publish({ site: "blog.test", username: "u", appPassword: "p" }, post, wp.http);
  expect(JSON.parse(wp.calls[0]!.req.body!).content).toBe("<p>Hello &lt;b&gt; &amp; bye</p>");
  const slack = fake({});
  await ch("slack").publish({ webhookUrl: "https://hooks.slack.com/services/T/B/x" }, post, slack.http);
  expect(JSON.parse(slack.calls[0]!.req.body!).text).toBe("Hello &lt;b&gt; &amp; bye");
});
it("stops Discord posts from pinging everyone", async () => {
  const { http, calls } = fake({ id: "5" });
  await ch("discord").publish({ webhookUrl: "https://discord.com/api/webhooks/1/x" }, post, http);
  expect(JSON.parse(calls[0]!.req.body!).allowed_mentions).toEqual({ parse: [] });
});
it.each(["https://evil.test/x", "http://discord.com/x", "https://discord.com.evil.test/x"])("refuses %s as a Discord webhook", async (webhookUrl) => {
  await expect(ch("discord").connect({ webhookUrl }, fake().http)).rejects.toMatchObject({ kind: "fatal" });
});
it.each([
  [{ status: 429 }, "retry"], [{ status: 400 }, "fatal"], [{ status: 503 }, "unknown"],
  [new RequestError("refused", false), "retry"], [new RequestError("reset", true), "unknown"],
])("sorts %o into %s", async (reply, kind) => {
  await expect(ch("devto").publish({ apiKey: "k" }, post, fake(reply).http)).rejects.toMatchObject({ kind });
});
it("signs webhooks", async () => {
  const { http, calls } = fake({});
  await ch("webhook").publish({ url: "https://h.test/x?token=1", secret: "s" }, post, http);
  expect(calls[0]!.url).toBe("https://h.test/x?token=1");
  expect(calls[0]!.req.headers!["x-pulse-signature"]).toMatch(/^[0-9a-f]{64}$/);
});
