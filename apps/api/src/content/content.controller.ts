import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { CurrentUser, NeedsPublish, SessionOnly, type AuthUser } from "../auth/auth.types.js";
import { ConnectionsService } from "../channels/connections.service.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { LearningService } from "../learning/learning.service.js";
import { LinksService } from "../links/links.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { addSignalSchema, IdeasService } from "./ideas.service.js";
import { createPostSchema, editPostSchema, PostsService, scheduleSchema } from "./posts.service.js";

const searchSchema = z.object({ query: z.string().trim().min(2, "Type what to search for.").max(200) });
const rejectSchema = z.object({ reason: z.string().trim().max(500).optional() });
const resolveSchema = z.object({ published: z.boolean() });
const connectSchema = z.object({ platform: z.string(), credentials: z.record(z.string().max(4000)) });

/** Model calls cost money, so these have their own lower limit. */
const ModelCall = () => Throttle({ default: { limit: 20, ttl: 60_000 } });

@Controller()
export class ChannelsController {
  constructor(
    private readonly connections: ConnectionsService,
    private readonly links: LinksService,
  ) {}

  @Get("channels")
  catalog() {
    return { channels: this.connections.catalog(), tracksLinks: this.links.enabled };
  }
}

/** Ownership of :brandId is checked by AuthGuard. */
@Controller("brands/:brandId")
export class ContentController {
  constructor(
    private readonly posts: PostsService,
    private readonly ideas: IdeasService,
    private readonly connections: ConnectionsService,
    private readonly learning: LearningService,
    private readonly prisma: PrismaService,
  ) {}

  @Get("signals")
  signals(@Param("brandId") brandId: string) {
    return this.ideas.signals(brandId);
  }

  @Post("signals")
  addSignal(
    @Param("brandId") brandId: string,
    @Body(new ZodValidationPipe(addSignalSchema)) body: z.infer<typeof addSignalSchema>,
  ) {
    return this.ideas.addSignal(brandId, body);
  }

  @HttpCode(200)
  @Post("signals/search")
  search(
    @Param("brandId") brandId: string,
    @Body(new ZodValidationPipe(searchSchema)) body: z.infer<typeof searchSchema>,
  ) {
    return this.ideas.searchHackerNews(brandId, body.query);
  }

  @Delete("signals/:id")
  removeSignal(@Param("brandId") brandId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.ideas.removeSignal(brandId, id);
  }

  @Get("ideas")
  listIdeas(@Param("brandId") brandId: string) {
    return this.ideas.list(brandId);
  }

  @ModelCall()
  @Post("ideas")
  generateIdeas(@Param("brandId") brandId: string) {
    return this.ideas.generate(brandId);
  }

  @Delete("ideas/:id")
  dismissIdea(@Param("brandId") brandId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.ideas.dismiss(brandId, id);
  }

  @Get("posts")
  listPosts(@Param("brandId") brandId: string, @Query("status") status?: string) {
    return this.posts.list(brandId, status);
  }

  @ModelCall()
  @Post("posts")
  createPost(
    @Param("brandId") brandId: string,
    @Body(new ZodValidationPipe(createPostSchema)) body: z.infer<typeof createPostSchema>,
  ) {
    return this.posts.generate(brandId, body);
  }

  @Patch("posts/:id")
  editPost(
    @Param("brandId") brandId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(editPostSchema)) body: z.infer<typeof editPostSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.posts.edit(brandId, id, body, user);
  }

  @NeedsPublish()
  @HttpCode(200)
  @Post("posts/:id/schedule")
  schedule(
    @Param("brandId") brandId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(scheduleSchema)) body: z.infer<typeof scheduleSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.posts.schedule(brandId, id, body, user);
  }

  @NeedsPublish()
  @HttpCode(200)
  @Post("posts/:id/unschedule")
  unschedule(@Param("brandId") brandId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.posts.unschedule(brandId, id);
  }

  @HttpCode(200)
  @Post("posts/:id/reject")
  reject(
    @Param("brandId") brandId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rejectSchema)) body: z.infer<typeof rejectSchema>,
  ) {
    return this.posts.reject(brandId, id, body.reason);
  }

  @SessionOnly()
  @HttpCode(200)
  @Post("posts/:id/resolve")
  resolve(
    @Param("brandId") brandId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(resolveSchema)) body: z.infer<typeof resolveSchema>,
  ) {
    return this.posts.resolve(brandId, id, body.published);
  }

  @Get("connections")
  listConnections(@Param("brandId") brandId: string) {
    return this.connections.list(brandId);
  }

  @SessionOnly()
  @Post("connections")
  connect(
    @Param("brandId") brandId: string,
    @Body(new ZodValidationPipe(connectSchema)) body: z.infer<typeof connectSchema>,
  ) {
    return this.connections.connect(brandId, body.platform, body.credentials);
  }

  @SessionOnly()
  @Delete("connections/:id")
  disconnect(@Param("brandId") brandId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.connections.disconnect(brandId, id);
  }

  @Get("insights")
  insights(@Param("brandId") brandId: string) {
    return this.learning.insights(brandId);
  }

  /** Everything we hold about a brand, except channel credentials. */
  @SessionOnly()
  @Get("export")
  export(@Param("brandId") brandId: string) {
    return this.prisma.brand.findUniqueOrThrow({
      where: { id: brandId },
      include: {
        files: { select: { fileName: true, fileType: true, extractedText: true, uploadedAt: true } },
        audienceSignals: true,
        opportunityScores: true,
        contentItems: { include: { snapshots: true, publishAttempts: true } },
        trackedLinks: { include: { clicks: { include: { conversions: true } } } },
        learningEvents: true,
      },
    });
  }
}
