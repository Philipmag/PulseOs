import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { AppConfig } from "../config/configuration.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** Link previews and scanners, which would otherwise count as visitors. */
const BOTS =
  /bot|crawl|spider|preview|slurp|facebookexternalhit|embed|fetch|curl|wget|python|axios|node|go-http|headless|scan|monitor|mastodon|bluesky|cardyb|whatsapp|okhttp/i;

@Injectable()
export class LinksService {
  private readonly base: string | null;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<AppConfig, true>,
  ) {
    const url = config.get<string | undefined>("PUBLIC_URL");
    const host = url ? new URL(url).hostname : "";
    // A localhost link in a public post would be broken for everyone.
    const reachable = !!url && host !== "localhost" && !host.endsWith(".local") && !isIP(host);
    this.base = reachable ? url.replace(/\/+$/, "") : null;
  }

  get enabled(): boolean {
    return this.base !== null;
  }

  /** The post as it will go out: its link swapped for the tracked one. */
  async render(post: { id: string; brandId: string; body: string | null; linkUrl: string | null }): Promise<string> {
    const body = post.body ?? "";
    if (!this.base || !post.linkUrl || !body.includes(post.linkUrl)) return body;
    const link = await this.prisma.trackedLink.upsert({
      where: { contentItemId: post.id },
      create: {
        code: randomBytes(6).toString("base64url"),
        brandId: post.brandId,
        contentItemId: post.id,
        url: post.linkUrl,
      },
      update: { url: post.linkUrl },
    });
    return body.split(post.linkUrl).join(`${this.base}/r/${link.code}`);
  }

  /** Records the click and returns where to send the visitor. */
  async follow(code: string, userAgent: string | undefined): Promise<string | null> {
    const link = await this.prisma.trackedLink.findUnique({
      where: { code },
      include: { contentItem: { select: { platform: true } } },
    });
    if (!link) return null;
    const click = await this.prisma.linkClick.create({
      data: { linkId: link.id, isBot: !userAgent || BOTS.test(userAgent) },
    });
    const url = new URL(link.url);
    if (!url.searchParams.has("utm_source")) {
      url.searchParams.set("utm_source", link.contentItem.platform ?? "social");
      url.searchParams.set("utm_medium", "social");
    }
    url.searchParams.set("pclid", click.id);
    return url.href;
  }

  /** One conversion per visitor and event name. Unknown ids are ignored. */
  async convert(clickId: string, name: string, value?: number): Promise<void> {
    const click = await this.prisma.linkClick.findFirst({
      where: { id: clickId, createdAt: { gt: new Date(Date.now() - 90 * 86_400_000) } },
    });
    if (!click) return;
    await this.prisma.conversion.createMany({ data: [{ clickId, name, value }], skipDuplicates: true });
  }
}
