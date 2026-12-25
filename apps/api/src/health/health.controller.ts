import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";

@Public()
@SkipThrottle()
@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check(): Promise<{ status: string; db: string; ts: string }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      // Previously this returned HTTP 200 with status "ok" even when the
      // database was unreachable, so load balancers / orchestrators could
      // not tell a healthy instance from a broken one.
      throw new ServiceUnavailableException({
        status: "degraded",
        db: "unreachable",
        ts: new Date().toISOString(),
      });
    }
    return { status: "ok", db: "ok", ts: new Date().toISOString() };
  }
}
