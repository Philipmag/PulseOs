import {
  All, Body, Controller, ForbiddenException, Headers, HttpException, Logger, MethodNotAllowedException, Post, Res,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { z } from "zod";
import { AuthService } from "../auth/auth.service.js";
import { CurrentUser, type AuthUser } from "../auth/auth.types.js";
import { BrandsService } from "../brands/brands.service.js";
import { CHANNELS } from "../channels/channels.js";
import { ConnectionsService } from "../channels/connections.service.js";
import type { AppConfig } from "../config/configuration.js";
import { IdeasService } from "../content/ideas.service.js";
import { PostsService } from "../content/posts.service.js";
import { LearningService } from "../learning/learning.service.js";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const rpcSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.unknown()).optional(),
});

interface Tool {
  description: string;
  properties: Record<string, object>;
  required: string[];
  publish?: boolean;
  readOnly?: boolean;
  run(args: Record<string, string | undefined>, user: AuthUser): Promise<unknown>;
}
const id = (what: string) => ({ type: "string", format: "uuid", description: what });
const uuid = z.string().uuid();

/**
 * MCP over HTTP, stateless: each POST gets one JSON answer. Lets Claude, ChatGPT,
 * Cursor and others draft here with the same checks as the web app. A key can
 * only schedule posts if it was given that permission, and it can never override
 * a failed check.
 */
@Controller("mcp")
export class McpController {
  private readonly logger = new Logger(McpController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly brands: BrandsService,
    private readonly ideas: IdeasService,
    private readonly posts: PostsService,
    private readonly connections: ConnectionsService,
    private readonly learning: LearningService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  private readonly brandId = { brandId: id("From list_brands") };
  private readonly tools: Record<string, Tool> = {
    list_brands: {
      description: "List the brands you can work on.",
      properties: {},
      required: [],
      readOnly: true,
      run: async (_a, user) => (await this.brands.list(user.id)).map(({ id, name, websiteUrl }) => ({ id, name, websiteUrl })),
    },
    get_brand: {
      description: "Read a brand's briefing, products, audience and voice rules. Do this before writing for it.",
      properties: this.brandId,
      required: ["brandId"],
      readOnly: true,
      run: async (a) => {
        const { name, companyDescription, products, targetAudience, toneAdjectives, voiceRules, bannedPhrases } =
          await this.brands.findOne(a.brandId!);
        return { name, briefing: companyDescription, products, targetAudience, toneAdjectives, voiceRules, bannedPhrases };
      },
    },
    list_connections: {
      description: "List the channel accounts this brand can post to.",
      properties: this.brandId,
      required: ["brandId"],
      readOnly: true,
      run: (a) => this.connections.list(a.brandId!),
    },
    add_customer_comment: {
      description: "Save something a customer said, in their words. Ideas are built from these.",
      properties: { ...this.brandId, text: { type: "string" }, source: { type: "string", description: "Such as support email" } },
      required: ["brandId", "text"],
      run: (a) => this.ideas.addSignal(a.brandId!, { text: a.text!, source: a.source ?? "customer" }),
    },
    suggest_ideas: {
      description: "Work out what to post next from the brand's facts, customer comments and past results. Best first.",
      properties: this.brandId,
      required: ["brandId"],
      run: (a) => this.ideas.generate(a.brandId!),
    },
    create_draft: {
      description: "Write a draft in the brand's voice and check its facts. Nothing is published. Read `issues` in the answer.",
      properties: {
        ...this.brandId,
        platform: { type: "string", enum: [...CHANNELS.keys()] },
        brief: { type: "string", description: "What the post should be about" },
        ideaId: id("Optional, from suggest_ideas"),
        linkUrl: { type: "string", format: "uri" },
      },
      required: ["brandId", "platform"],
      run: (a) => this.posts.generate(a.brandId!, { platform: a.platform!, brief: a.brief, ideaId: a.ideaId, linkUrl: a.linkUrl }),
    },
    list_posts: {
      description: "List posts. Status is draft, scheduled, published, failed, needs_check or rejected.",
      properties: { ...this.brandId, status: { type: "string" } },
      required: ["brandId"],
      readOnly: true,
      run: (a) => this.posts.list(a.brandId!, a.status),
    },
    edit_draft: {
      description: "Replace a draft's text. It is checked again.",
      properties: { ...this.brandId, postId: id("From list_posts"), body: { type: "string" }, title: { type: "string" } },
      required: ["brandId", "postId", "body"],
      run: (a, user) => this.posts.edit(a.brandId!, a.postId!, { body: a.body, title: a.title }, user),
    },
    schedule_post: {
      description:
        "Approve a draft and publish it at a time, or straight away when `at` is left out. This is public. " +
        "Only do it when the person has seen the text and agreed.",
      properties: {
        ...this.brandId,
        postId: id("From list_posts"),
        connectionId: id("From list_connections"),
        at: { type: "string", format: "date-time" },
      },
      required: ["brandId", "postId", "connectionId"],
      publish: true,
      run: (a, user) => {
        const at = a.at ? new Date(a.at) : undefined;
        if (at && Number.isNaN(at.getTime())) throw new ForbiddenException("`at` is not a valid time.");
        return this.posts.schedule(a.brandId!, a.postId!, { connectionId: a.connectionId!, at, override: false }, user);
      },
    },
    get_results: {
      description: "See clicks, conversions and engagement per post, and what the brand has learned from them.",
      properties: this.brandId,
      required: ["brandId"],
      readOnly: true,
      run: (a) => this.learning.insights(a.brandId!),
    },
  };

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post()
  async handle(
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
    @Headers("origin") origin: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const own = this.config.get<string | undefined>("PUBLIC_URL");
    if (user.via !== "api_key") throw new ForbiddenException("Use an API key for MCP.");
    if (origin && (!own || new URL(own).origin !== origin)) throw new ForbiddenException("Unknown origin.");

    const parsed = rpcSchema.safeParse(body);
    if (!parsed.success) {
      res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
      return;
    }
    const { id: requestId, method, params = {} } = parsed.data;
    if (requestId === undefined) {
      res.status(202).end();
      return;
    }
    const reply = (rest: object) => res.status(200).json({ jsonrpc: "2.0", id: requestId, ...rest });

    if (method === "initialize") {
      const asked = String(params.protocolVersion);
      reply({
        result: {
          protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: "pulseos", version: "0.2.0" },
        },
      });
    } else if (method === "ping") {
      reply({ result: {} });
    } else if (method === "tools/list") {
      const tools = Object.entries(this.tools)
        .filter(([, t]) => !t.publish || user.canPublish)
        .map(([name, t]) => ({
          name,
          description: t.description,
          inputSchema: { type: "object", properties: t.properties, required: t.required },
          annotations: { readOnlyHint: !!t.readOnly, destructiveHint: !!t.publish },
        }));
      reply({ result: { tools } });
    } else if (method === "tools/call") {
      const tool = Object.hasOwn(this.tools, String(params.name)) ? this.tools[String(params.name)] : undefined;
      if (!tool) {
        reply({ error: { code: -32602, message: "Unknown tool" } });
        return;
      }
      reply({ result: await this.call(tool, params.arguments, user) });
    } else {
      reply({ error: { code: -32601, message: "Method not found" } });
    }
  }

  @SkipThrottle()
  @All()
  other(): never {
    throw new MethodNotAllowedException();
  }

  /** Tool failures go back as text the model can act on. */
  private async call(tool: Tool, raw: unknown, user: AuthUser) {
    const text = (value: string, isError = false) => ({ content: [{ type: "text", text: value }], isError });
    if (tool.publish && !user.canPublish) return text("This API key can draft but not publish.", true);
    const args = z.record(z.string().max(100_000).optional()).safeParse(raw ?? {});
    if (!args.success) return text("Every argument must be text.", true);
    for (const key of tool.required) if (!args.data[key]) return text(`${key} is missing.`, true);
    for (const [key, value] of Object.entries(args.data)) {
      if (key.endsWith("Id") && value && !uuid.safeParse(value).success) return text(`${key} is not a valid id.`, true);
    }
    const link = args.data.linkUrl;
    if (link && !(/^https?:\/\//i.test(link) && URL.canParse(link))) return text("linkUrl must be a web address.", true);
    try {
      if (args.data.brandId) await this.auth.assertBrand(user.id, args.data.brandId);
      return text(JSON.stringify(await tool.run(args.data, user), null, 1));
    } catch (err) {
      if (err instanceof HttpException) return text(err.message, true);
      this.logger.error((err as Error).stack);
      return text("Something went wrong on the server.", true);
    }
  }
}
