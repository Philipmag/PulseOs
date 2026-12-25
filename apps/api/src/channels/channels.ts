import { createHmac } from "node:crypto";
import { RequestError, type SafeRequest, type SafeResponse } from "../common/safe-fetch.js";
import { PublishError, type Channel, type Credentials, type Http } from "./channel.types.js";

/** Runs a request and sorts any failure into retry, fatal or unknown. */
async function call(
  http: Http,
  url: string,
  req: SafeRequest = {},
): Promise<SafeResponse & { json<T>(): T }> {
  let res: SafeResponse;
  try {
    res = await http(url, { timeoutMs: 30_000, ...req });
  } catch (err) {
    const e = err as Error;
    throw new PublishError(e.message, e instanceof RequestError && !e.sent ? "retry" : "unknown");
  }
  if (res.status < 200 || res.status >= 300) {
    const detail = res.body.replace(/\s+/g, " ").slice(0, 200);
    const kind = res.status === 429 ? "retry" : res.status >= 500 ? "unknown" : "fatal";
    throw new PublishError(`${new URL(url).host} answered ${res.status}: ${detail}`, kind);
  }
  return {
    ...res,
    json<T>(): T {
      try {
        return JSON.parse(res.body) as T;
      } catch {
        throw new PublishError(`${new URL(url).host} sent an answer we could not read`, "unknown");
      }
    },
  };
}

const json = (body: unknown, headers: Record<string, string> = {}): SafeRequest => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const bearer = (token: string | undefined): Record<string, string> => ({ authorization: `Bearer ${token}` });

function origin(value: string | undefined): string {
  const url = URL.parse(/^https?:\/\//i.test(value ?? "") ? value! : `https://${value}`);
  if (!url) throw new PublishError("That address is not valid", "fatal");
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/** Keeps a "Discord" or "Slack" connection from pointing anywhere else. */
function webhookOn(value: string | undefined, hosts: string[]): string {
  const url = URL.parse(value ?? "");
  if (url?.protocol !== "https:" || !hosts.includes(url.host)) {
    throw new PublishError(`That should be a https://${hosts[0]} address`, "fatal");
  }
  return url.href;
}

/** Enough for element text, and exactly what Slack asks for. */
const escapeText = (s: string): string =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** Bluesky does not detect links itself; it needs their byte positions. */
export function linkFacets(text: string) {
  return [...text.matchAll(/https?:\/\/[^\s)\]]+/g)].map((m) => {
    const uri = m[0].replace(/[.,;:!?]+$/, "");
    const byteStart = Buffer.byteLength(text.slice(0, m.index));
    return {
      index: { byteStart, byteEnd: byteStart + Buffer.byteLength(uri) },
      features: [{ $type: "app.bsky.richtext.facet#link", uri }],
    };
  });
}

async function blueskySession(c: Credentials, http: Http) {
  const service = origin(c.service || "https://bsky.social");
  try {
    const res = await call(
      http,
      `${service}/xrpc/com.atproto.server.createSession`,
      json({ identifier: c.handle?.replace(/^@/, ""), password: c.appPassword }),
    );
    return { service, ...res.json<{ accessJwt: string; did: string; handle: string }>() };
  } catch (err) {
    // Nothing has been posted yet, so an unclear failure here is safe to retry.
    if (err instanceof PublishError && err.kind === "unknown") throw new PublishError(err.message, "retry");
    throw err;
  }
}

const bluesky: Channel = {
  id: "bluesky",
  label: "Bluesky",
  limit: 300,
  style: "One idea in under 280 characters. Conversational. No hashtags.",
  help: "Create an app password in Bluesky under Settings, Privacy and security.",
  fields: [
    { key: "handle", label: "Handle", placeholder: "you.bsky.social" },
    { key: "appPassword", label: "App password", secret: true },
    { key: "service", label: "Server (optional)", placeholder: "https://bsky.social" },
  ],
  async connect(c, http) {
    const s = await blueskySession(c, http);
    return { accountId: s.did, name: s.handle };
  },
  async publish(c, post, http) {
    const s = await blueskySession(c, http);
    const facets = linkFacets(post.body);
    const res = await call(
      http,
      `${s.service}/xrpc/com.atproto.repo.createRecord`,
      json(
        {
          repo: s.did,
          collection: "app.bsky.feed.post",
          record: {
            $type: "app.bsky.feed.post",
            text: post.body,
            createdAt: new Date().toISOString(),
            ...(facets.length ? { facets } : {}),
          },
        },
        bearer(s.accessJwt),
      ),
    );
    const { uri } = res.json<{ uri: string }>();
    return { id: uri, url: `https://bsky.app/profile/${s.handle}/post/${uri.split("/").pop()}` };
  },
  async metrics(c, postId, http) {
    const s = await blueskySession(c, http);
    const res = await call(
      http,
      `${s.service}/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(postId)}`,
      { headers: bearer(s.accessJwt) },
    );
    const p = res.json<{ posts: Array<Record<string, number>> }>().posts[0];
    if (!p) throw new PublishError("The post is no longer there", "fatal");
    return { likes: p.likeCount ?? 0, comments: p.replyCount ?? 0, shares: (p.repostCount ?? 0) + (p.quoteCount ?? 0) };
  },
};

const mastodon: Channel = {
  id: "mastodon",
  label: "Mastodon",
  limit: 500,
  style: "Plain and personal, under 480 characters. At most two hashtags, at the end.",
  idempotent: true,
  help: "On your server open Preferences, Development, New application. Allow read and write:statuses.",
  fields: [
    { key: "instance", label: "Server", placeholder: "mastodon.social" },
    { key: "accessToken", label: "Access token", secret: true },
  ],
  async connect(c, http) {
    const res = await call(http, `${origin(c.instance)}/api/v1/accounts/verify_credentials`, {
      headers: bearer(c.accessToken),
    });
    const a = res.json<{ id: string; acct: string }>();
    return { accountId: a.id, name: `@${a.acct}` };
  },
  async publish(c, post, http) {
    const res = await call(
      http,
      `${origin(c.instance)}/api/v1/statuses`,
      json({ status: post.body }, { ...bearer(c.accessToken), "Idempotency-Key": post.id }),
    );
    return res.json<{ id: string; url: string }>();
  },
  async metrics(c, postId, http) {
    const res = await call(http, `${origin(c.instance)}/api/v1/statuses/${postId}`, {
      headers: bearer(c.accessToken),
    });
    const s = res.json<{ favourites_count: number; replies_count: number; reblogs_count: number }>();
    return { likes: s.favourites_count, comments: s.replies_count, shares: s.reblogs_count };
  },
};

const linkedin: Channel = {
  id: "linkedin",
  label: "LinkedIn",
  limit: 3000,
  style:
    "600-1300 characters. The first line must earn the click on its own. Short paragraphs with blank lines. " +
    "A real point of view. No hashtags or emoji lists.",
  help:
    "Personal profile. In the LinkedIn developer portal add 'Share on LinkedIn' and 'Sign In with LinkedIn', " +
    "then create a token with openid, profile and w_member_social. Tokens last 60 days.",
  fields: [{ key: "accessToken", label: "Access token", secret: true }],
  async connect(c, http) {
    const res = await call(http, "https://api.linkedin.com/v2/userinfo", { headers: bearer(c.accessToken) });
    const me = res.json<{ sub: string; name: string }>();
    return { accountId: me.sub, name: me.name, extra: { personId: me.sub } };
  },
  async publish(c, post, http) {
    const res = await call(
      http,
      "https://api.linkedin.com/v2/ugcPosts",
      json(
        {
          author: `urn:li:person:${c.personId}`,
          lifecycleState: "PUBLISHED",
          specificContent: {
            "com.linkedin.ugc.ShareContent": {
              shareCommentary: { text: post.body },
              shareMediaCategory: "NONE",
            },
          },
          visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
        },
        { ...bearer(c.accessToken), "X-Restli-Protocol-Version": "2.0.0" },
      ),
    );
    const id = String(res.headers["x-restli-id"] ?? res.json<{ id: string }>().id);
    return { id, url: `https://www.linkedin.com/feed/update/${id}/` };
  },
};

const telegram: Channel = {
  id: "telegram",
  label: "Telegram",
  limit: 4096,
  style: "A direct note to subscribers, 300-900 characters. Plain text only.",
  help: "Make a bot with @BotFather and add it to your channel as an admin.",
  fields: [
    { key: "botToken", label: "Bot token", secret: true },
    { key: "chatId", label: "Channel", placeholder: "@yourchannel" },
  ],
  async connect(c, http) {
    const res = await call(http, `https://api.telegram.org/bot${c.botToken}/getChat`, json({ chat_id: c.chatId }));
    const { result } = res.json<{ result: { id: number; title?: string } }>();
    return { accountId: String(result.id), name: result.title ?? c.chatId ?? "Telegram" };
  },
  async publish(c, post, http) {
    const res = await call(
      http,
      `https://api.telegram.org/bot${c.botToken}/sendMessage`,
      json({ chat_id: c.chatId, text: post.body }),
    );
    const { result } = res.json<{ result: { message_id: number; chat: { username?: string } } }>();
    const id = String(result.message_id);
    return { id, url: result.chat.username ? `https://t.me/${result.chat.username}/${id}` : undefined };
  },
};

const DISCORD = ["discord.com", "discordapp.com"];
const discord: Channel = {
  id: "discord",
  label: "Discord",
  limit: 2000,
  style: "A friendly community update, 200-900 characters.",
  help: "In the channel's settings open Integrations, Webhooks, New webhook, and copy its URL.",
  fields: [{ key: "webhookUrl", label: "Webhook URL", secret: true }],
  async connect(c, http) {
    const res = await call(http, webhookOn(c.webhookUrl, DISCORD));
    const w = res.json<{ id: string; name: string }>();
    return { accountId: w.id, name: w.name };
  },
  async publish(c, post, http) {
    const url = new URL(webhookOn(c.webhookUrl, DISCORD));
    url.searchParams.set("wait", "true");
    const res = await call(http, url.href, json({ content: post.body, allowed_mentions: { parse: [] } }));
    return { id: res.json<{ id: string }>().id };
  },
};

const slack: Channel = {
  id: "slack",
  label: "Slack",
  limit: 4000,
  style: "A short community update, 200-900 characters. Plain text.",
  help: "Add an incoming webhook to your Slack app and copy its URL. The first post confirms that it works.",
  fields: [{ key: "webhookUrl", label: "Webhook URL", secret: true }],
  async connect(c) {
    // Slack has no way to check a webhook without posting to it.
    const url = new URL(webhookOn(c.webhookUrl, ["hooks.slack.com"]));
    return { accountId: url.pathname.split("/")[2] ?? "slack", name: "Slack channel" };
  },
  async publish(c, post, http) {
    await call(http, webhookOn(c.webhookUrl, ["hooks.slack.com"]), json({ text: escapeText(post.body) }));
    return { id: post.id };
  },
};

const devto: Channel = {
  id: "devto",
  label: "DEV",
  limit: 60_000,
  needsTitle: true,
  style: "A 500-1100 word Markdown article for developers. Teach one thing with specifics. No sales pitch.",
  help: "On dev.to open Settings, Extensions, and generate an API key.",
  fields: [{ key: "apiKey", label: "API key", secret: true }],
  async connect(c, http) {
    const res = await call(http, "https://dev.to/api/users/me", { headers: { "api-key": c.apiKey ?? "" } });
    const me = res.json<{ id: number; username: string }>();
    return { accountId: String(me.id), name: me.username };
  },
  async publish(c, post, http) {
    const res = await call(
      http,
      "https://dev.to/api/articles",
      json(
        { article: { title: post.title, body_markdown: post.body, published: true } },
        { "api-key": c.apiKey ?? "" },
      ),
    );
    const a = res.json<{ id: number; url: string }>();
    return { id: String(a.id), url: a.url };
  },
  async metrics(_c, postId, http) {
    const res = await call(http, `https://dev.to/api/articles/${postId}`);
    const a = res.json<{ public_reactions_count: number; comments_count: number }>();
    return { likes: a.public_reactions_count, comments: a.comments_count, shares: 0 };
  },
};

const wpAuth = (c: Credentials) => ({
  authorization: `Basic ${Buffer.from(`${c.username}:${c.appPassword}`).toString("base64")}`,
});
const wordpress: Channel = {
  id: "wordpress",
  label: "WordPress",
  limit: 100_000,
  needsTitle: true,
  style:
    "A 600-1200 word blog post that answers one real question. Plain paragraphs separated by blank lines. " +
    "No Markdown and no HTML.",
  help: "In WordPress open Users, Profile, Application Passwords.",
  fields: [
    { key: "site", label: "Site address", placeholder: "https://yourblog.com" },
    { key: "username", label: "Username" },
    { key: "appPassword", label: "Application password", secret: true },
  ],
  async connect(c, http) {
    const res = await call(http, `${origin(c.site)}/wp-json/wp/v2/users/me`, { headers: wpAuth(c) });
    const me = res.json<{ id: number }>();
    return { accountId: String(me.id), name: new URL(origin(c.site)).host };
  },
  async publish(c, post, http) {
    const content = post.body
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeText(p.trim()).replace(/\n/g, "<br>")}</p>`)
      .join("\n");
    const res = await call(
      http,
      `${origin(c.site)}/wp-json/wp/v2/posts`,
      json({ title: post.title, content, status: "publish" }, wpAuth(c)),
    );
    const p = res.json<{ id: number; link: string }>();
    return { id: String(p.id), url: p.link };
  },
};

const webhook: Channel = {
  id: "webhook",
  label: "Webhook",
  limit: 100_000,
  style: "400-900 characters that would work on any network.",
  help: "Sends approved posts to Zapier, Make, n8n or your own code. Use it for X, Instagram and anything not listed.",
  fields: [
    { key: "url", label: "URL", placeholder: "https://hooks.zapier.com/..." },
    { key: "secret", label: "Signing secret (optional)", secret: true },
  ],
  async connect(c) {
    const url = new URL(origin(c.url));
    return { accountId: url.host, name: url.host };
  },
  async publish(c, post, http) {
    const req = json(post);
    if (c.secret) {
      req.headers!["x-pulse-signature"] = createHmac("sha256", c.secret).update(req.body!).digest("hex");
    }
    await call(http, c.url!, req);
    return { id: post.id };
  },
};

const ALL = [linkedin, bluesky, mastodon, telegram, discord, slack, devto, wordpress, webhook];
export const CHANNELS: ReadonlyMap<string, Channel> = new Map(ALL.map((c) => [c.id, c]));

/** Counted the way people see characters; Bluesky counts this way too. */
export function textLength(text: string): number {
  return [...new Intl.Segmenter().segment(text)].length;
}
