import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthService } from "./auth.service.js";
import { CAN_PUBLISH, PUBLIC, SESSION_ONLY, type AuthedRequest } from "./auth.types.js";

export const SESSION_COOKIE = "pulse_session";

export function readCookie(header: string | undefined, name: string): string | undefined {
  return header
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

/**
 * Applied to every route. Signs the caller in, and when the route has a
 * :brandId, checks that the brand is theirs. New routes are closed by default.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const flag = (key: string): boolean =>
      !!this.reflector.getAllAndOverride<boolean>(key, [ctx.getHandler(), ctx.getClass()]);
    if (flag(PUBLIC)) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const bearer = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    const cookie = bearer ? undefined : readCookie(req.headers.cookie, SESSION_COOKIE);
    const token = bearer ?? cookie;
    const user = token ? await this.auth.authenticate(token) : null;
    if (!user) throw new UnauthorizedException("Sign in first.");

    // SameSite=Strict already stops cross-site requests; this also stops
    // sibling subdomains, which count as same-site.
    if (cookie && req.method !== "GET" && req.headers.origin) {
      if (req.headers.origin.replace(/^https?:\/\//, "") !== req.headers.host) {
        throw new ForbiddenException("Request came from another site.");
      }
    }
    if (flag(SESSION_ONLY) && user.via !== "session") {
      throw new ForbiddenException("Do this in the web app. API keys cannot.");
    }
    if (flag(CAN_PUBLISH) && !user.canPublish) {
      throw new ForbiddenException("This API key can draft but not publish.");
    }
    if (req.params.brandId) await this.auth.assertBrand(user.id, String(req.params.brandId));
    req.user = user;
    return true;
  }
}
