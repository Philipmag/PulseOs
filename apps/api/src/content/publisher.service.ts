import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { safeFetch } from "../common/safe-fetch.js";
import { runsJobs } from "../common/roles.js";
import { PublishError } from "../channels/channel.types.js";
import { ConnectionsService } from "../channels/connections.service.js";
import { LearningService } from "../learning/learning.service.js";
import { LinksService } from "../links/links.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

const MAX_ATTEMPTS = 5;
const TICK_MS = 10_000;
const HOUR = 3_600_000;

/**
 * Sends due posts. The database is the queue: a post is claimed with one atomic
 * update, so any number of workers can run without sending twice. When it is
 * unclear whether a post went out, it stops and asks instead of trying again.
 */
@Injectable()
export class PublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PublisherService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly connections: ConnectionsService,
    private readonly links: LinksService,
    private readonly learning: LearningService,
  ) {}

  onModuleInit(): void {
    if (!runsJobs()) return;
    this.timer = setInterval(() => {
      this.running ??= this.tick()
        .catch((e: Error) => this.logger.error(`Publishing tick failed: ${e.message}`))
        .finally(() => (this.running = undefined));
    }, TICK_MS);
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  async tick(): Promise<void> {
    await this.recoverStuck();
    while (await this.publishNext()) {
      // Until nothing is due.
    }
    await this.pollMetrics();
  }

  /** A worker that died mid-send leaves a post whose outcome nobody knows. */
  async recoverStuck(): Promise<void> {
    await this.prisma.contentItem.updateMany({
      where: { status: "publishing", claimedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
      data: { status: "needs_check", lastError: "The server stopped while sending this. Check the channel." },
    });
  }

  /** Returns false when nothing is due. */
  async publishNext(): Promise<boolean> {
    const [claimed] = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE content_items SET status = 'publishing', claimed_at = now(), attempts = attempts + 1
      WHERE id = (
        SELECT c.id FROM content_items c JOIN brands b ON b.id = c.brand_id
        WHERE c.status = 'scheduled' AND c.scheduled_at <= now() AND b.deleted_at IS NULL
        ORDER BY c.scheduled_at LIMIT 1 FOR UPDATE OF c SKIP LOCKED
      )
      RETURNING id`;
    if (!claimed) return false;

    const post = await this.prisma.contentItem.findUniqueOrThrow({
      where: { id: claimed.id },
      include: { connection: true },
    });
    const attempt = { contentItemId: post.id, attemptNumber: post.attempts };
    let sent: { id: string; url?: string };
    try {
      if (!post.connection) throw new PublishError("The channel was disconnected", "fatal");
      const channel = this.connections.channel(post.connection.platform);
      const body = await this.links.render(post);
      try {
        sent = await channel.publish(this.connections.open(post.connection), { id: post.id, title: post.title, body }, safeFetch);
      } catch (err) {
        if (err instanceof PublishError && err.kind === "unknown" && channel.idempotent) {
          throw new PublishError(err.message, "retry");
        }
        throw err;
      }
    } catch (err) {
      const message = (err as Error).message.slice(0, 500);
      // An unexpected error may have come after the request, so treat it as unclear.
      const kind = err instanceof PublishError ? err.kind : "unknown";
      const again = kind === "retry" && post.attempts < MAX_ATTEMPTS;
      if (post.connection) {
        await this.prisma.publishAttempt.create({
          data: { ...attempt, platformConnectionId: post.connection.id, status: again ? "retrying" : kind === "unknown" ? "unknown" : "failed", errorMessage: message },
        });
      }
      await this.prisma.contentItem.update({
        where: { id: post.id },
        data: {
          status: again ? "scheduled" : kind === "unknown" ? "needs_check" : "failed",
          lastError: message,
          ...(again ? { scheduledAt: new Date(Date.now() + 60_000 * 2 ** (post.attempts - 1)) } : {}),
        },
      });
      this.logger.warn(`Post ${post.id} ${again ? "will retry" : kind}: ${message}`);
      return true;
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.contentItem.update({
        where: { id: post.id },
        data: { status: "published", publishedAt: now, lastError: null },
      }),
      this.prisma.publishAttempt.create({
        data: { ...attempt, platformConnectionId: post.connection!.id, status: "published", platformPostId: sent.id, platformPostUrl: sent.url, publishedAt: now },
      }),
    ]);
    await this.learning.record(post.brandId, "content_published", post.id, { url: sent.url });
    return true;
  }

  /** Hourly for two days, then twice a day for a month. */
  async pollMetrics(): Promise<void> {
    const now = Date.now();
    const posts = await this.prisma.contentItem.findMany({
      where: {
        status: "published",
        publishedAt: { gt: new Date(now - 30 * 24 * HOUR) },
        brand: { deletedAt: null },
        OR: [
          { publishedAt: { gt: new Date(now - 48 * HOUR) }, snapshots: { none: { snapshotAt: { gt: new Date(now - HOUR) } } } },
          { snapshots: { none: { snapshotAt: { gt: new Date(now - 12 * HOUR) } } } },
        ],
        platform: { in: this.connections.catalog().filter((c) => c.readsResults).map((c) => c.id) },
        publishAttempts: { some: { status: "published", platformPostId: { not: null } } },
      },
      include: { publishAttempts: { where: { status: "published" }, include: { platformConnection: true }, take: 1 } },
      take: 50,
    });
    for (const post of posts) {
      const attempt = post.publishAttempts[0]!;
      const channel = this.connections.channel(attempt.platformConnection.platform);
      try {
        const m = await channel.metrics!(this.connections.open(attempt.platformConnection), attempt.platformPostId!, safeFetch);
        await this.prisma.performanceSnapshot.create({ data: { contentItemId: post.id, platform: channel.id, ...m } });
      } catch (err) {
        this.logger.warn(`Could not read results for ${post.id}: ${(err as Error).message}`);
      }
    }
  }
}
