import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomBytes } from "node:crypto";
import type { AppConfig } from "../config/configuration.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AuthUser } from "./auth.types.js";
import { hashPassword, verifyPassword } from "./password.js";

export const SESSION_DAYS = 30;
const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** The first account is always allowed; later ones need ALLOW_SIGNUP. */
  async signupOpen(): Promise<boolean> {
    return this.config.get("ALLOW_SIGNUP") || (await this.prisma.user.count()) === 0;
  }

  async signup(email: string, password: string): Promise<string> {
    if (!(await this.signupOpen())) {
      throw new ForbiddenException("Sign-up is closed on this server.");
    }
    const passwordHash = await hashPassword(password);
    const user = await this.prisma.user
      .create({ data: { email, passwordHash } })
      .catch((e: { code?: string }) => {
        if (e.code === "P2002") throw new ConflictException("That email already has an account.");
        throw e;
      });
    return this.issueSession(user.id);
  }

  async login(email: string, password: string): Promise<string> {
    const user = await this.prisma.user.findFirst({ where: { email, deletedAt: null } });
    if (!(await verifyPassword(password, user?.passwordHash ?? null)) || !user) {
      throw new UnauthorizedException("Email or password is wrong.");
    }
    return this.issueSession(user.id);
  }

  private async issueSession(userId: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.prisma.apiToken.create({
      data: {
        userId,
        kind: "session",
        tokenHash: sha256(token),
        canPublish: true,
        expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
      },
    });
    return token;
  }

  async createApiKey(userId: string, name: string, canPublish: boolean) {
    const key = `pos_${randomBytes(32).toString("base64url")}`;
    const row = await this.prisma.apiToken.create({
      data: { userId, kind: "api_key", name, canPublish, tokenHash: sha256(key) },
    });
    return { id: row.id, name, canPublish, key };
  }

  listApiKeys(userId: string) {
    return this.prisma.apiToken.findMany({
      where: { userId, kind: "api_key" },
      select: { id: true, name: true, canPublish: true, lastUsedAt: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async revoke(userId: string, id: string): Promise<{ deleted: true }> {
    const { count } = await this.prisma.apiToken.deleteMany({ where: { id, userId } });
    if (!count) throw new NotFoundException("That key does not exist.");
    return { deleted: true };
  }

  async authenticate(token: string): Promise<AuthUser | null> {
    const row = await this.prisma.apiToken.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    if (!row || row.user.deletedAt || (row.expiresAt && row.expiresAt < new Date())) return null;
    // Once an hour is enough for "last used", and avoids a write per request.
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 3_600_000) {
      await this.prisma.apiToken.updateMany({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
    }
    return {
      id: row.userId,
      email: row.user.email,
      via: row.kind === "api_key" ? "api_key" : "session",
      canPublish: row.canPublish,
      tokenId: row.id,
    };
  }

  /** Same answer for "missing" and "not yours", so ids cannot be probed. */
  async assertBrand(userId: string, brandId: string): Promise<void> {
    const ok =
      /^[0-9a-f-]{36}$/i.test(brandId) &&
      (await this.prisma.brand.count({ where: { id: brandId, userId, deletedAt: null } }));
    if (!ok) throw new NotFoundException("That brand does not exist.");
  }
}
