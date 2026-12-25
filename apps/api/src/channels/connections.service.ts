import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { PlatformConnection } from "@pulseos/database";
import { safeFetch } from "../common/safe-fetch.js";
import { EncryptionService } from "../crypto/encryption.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { PublishError, type Channel, type Credentials } from "./channel.types.js";
import { CHANNELS } from "./channels.js";

@Injectable()
export class ConnectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: EncryptionService,
  ) {}

  catalog() {
    return [...CHANNELS.values()].map(({ id, label, limit, help, fields, needsTitle, metrics }) => ({
      id,
      label,
      limit,
      help,
      fields,
      needsTitle: !!needsTitle,
      readsResults: !!metrics,
    }));
  }

  channel(id: string): Channel {
    const channel = CHANNELS.get(id);
    if (!channel) throw new BadRequestException("That channel is not supported.");
    return channel;
  }

  list(brandId: string) {
    return this.prisma.platformConnection.findMany({
      where: { brandId },
      select: { id: true, platform: true, platformAccountName: true, status: true, connectedAt: true },
      orderBy: { connectedAt: "asc" },
    });
  }

  /** Checks the credentials before saving. Connecting the same account again replaces them. */
  async connect(brandId: string, platform: string, input: Credentials) {
    const channel = this.channel(platform);
    const creds: Credentials = {};
    for (const f of channel.fields) {
      const value = input[f.key]?.trim();
      if (value) creds[f.key] = value;
      else if (!f.label.includes("optional")) throw new BadRequestException(`${f.label} is missing.`);
    }
    let account;
    try {
      account = await channel.connect(creds, safeFetch);
    } catch (err) {
      if (err instanceof PublishError) {
        throw new BadRequestException(`${channel.label} did not accept that. ${err.message}`);
      }
      throw err;
    }
    const existing = await this.prisma.platformConnection.findFirst({
      where: { brandId, platform, platformAccountId: account.accountId },
    });
    const data = {
      credentials: this.crypto.encrypt(JSON.stringify({ ...creds, ...account.extra })),
      platformAccountName: account.name,
      status: "active",
    };
    const saved = existing
      ? await this.prisma.platformConnection.update({ where: { id: existing.id }, data })
      : await this.prisma.platformConnection.create({
          data: { ...data, brandId, platform, platformAccountId: account.accountId },
        });
    return { id: saved.id, platform, platformAccountName: account.name, status: saved.status };
  }

  async disconnect(brandId: string, id: string) {
    // Scheduled posts for this account go back to drafts rather than failing later.
    const [, removed] = await this.prisma.$transaction([
      this.prisma.contentItem.updateMany({
        where: { brandId, connectionId: id, status: "scheduled" },
        data: { status: "draft", scheduledAt: null, connectionId: null },
      }),
      this.prisma.platformConnection.deleteMany({ where: { id, brandId } }),
    ]);
    if (!removed.count) throw new NotFoundException("That connection does not exist.");
    return { deleted: true };
  }

  open(connection: PlatformConnection): Credentials {
    return JSON.parse(this.crypto.decrypt(connection.credentials)) as Credentials;
  }
}
