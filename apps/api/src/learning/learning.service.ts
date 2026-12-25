import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { describe, guidance, learn, type PostResult, type Traits } from "./learning.js";

const DAY = 86_400_000;

@Injectable()
export class LearningService {
  constructor(private readonly prisma: PrismaService) {}

  /** Worked out from the posts each time, so there is no stored copy to go stale. */
  private async results(brandId: string) {
    const posts = await this.prisma.contentItem.findMany({
      where: { brandId, status: "published", publishedAt: { gt: new Date(Date.now() - 180 * DAY) } },
      orderBy: { publishedAt: "desc" },
      take: 300,
      select: {
        id: true,
        title: true,
        body: true,
        platform: true,
        traits: true,
        publishedAt: true,
        snapshots: { orderBy: { snapshotAt: "desc" }, take: 1 },
        publishAttempts: { where: { status: "published" }, take: 1, select: { platformPostUrl: true } },
        trackedLinks: {
          select: {
            _count: { select: { clicks: { where: { isBot: false } } } },
            clicks: {
              where: { conversions: { some: {} } },
              select: { conversions: { select: { value: true } } },
            },
          },
        },
      },
    });
    return posts.map((p) => {
      const snap = p.snapshots[0];
      const link = p.trackedLinks[0];
      const conversions = link?.clicks.flatMap((c) => c.conversions) ?? [];
      return {
        id: p.id,
        title: p.title,
        body: p.body,
        url: p.publishAttempts[0]?.platformPostUrl ?? null,
        platform: p.platform ?? "",
        publishedAt: p.publishedAt,
        traits: (p.traits ?? {}) as Traits,
        likes: snap?.likes ?? 0,
        comments: snap?.comments ?? 0,
        shares: snap?.shares ?? 0,
        clicks: link?._count.clicks ?? 0,
        conversions: conversions.length,
        value: conversions.reduce((sum, c) => sum + (c.value ?? 0), 0),
        measured: !!snap || !!link,
      };
    });
  }

  async insights(brandId: string) {
    const posts = await this.results(brandId);
    // A post needs a day to collect results before it can be compared.
    const settled = posts.filter((p) => p.measured && p.publishedAt && Date.now() - p.publishedAt.getTime() > DAY);
    const insights = learn(settled satisfies PostResult[]);
    const sum = (k: "clicks" | "conversions" | "value"): number => posts.reduce((t, p) => t + p[k], 0);
    return {
      posts,
      learned: insights.map((i) => ({ ...i, summary: describe(i) })),
      comparedPosts: settled.length,
      totals: { posts: posts.length, clicks: sum("clicks"), conversions: sum("conversions"), value: sum("value") },
    };
  }

  async guidance(brandId: string) {
    const [{ learned }, drafts] = await Promise.all([
      this.insights(brandId),
      this.prisma.contentItem.count({ where: { brandId } }),
    ]);
    return guidance(learned, drafts);
  }

  /** The audit trail: what happened to each post, and when. */
  record(brandId: string, eventType: string, entityId: string, payload: object = {}) {
    return this.prisma.learningEvent.create({ data: { brandId, eventType, entityId, payload } });
  }
}
