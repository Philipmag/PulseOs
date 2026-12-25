import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { z } from "zod";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import type { AppConfig } from "../config/configuration.js";
import { SESSION_COOKIE } from "./auth.guard.js";
import { AuthService, SESSION_DAYS } from "./auth.service.js";
import { CurrentUser, Public, SessionOnly, type AuthUser } from "./auth.types.js";

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
const signupSchema = z.object({
  email,
  password: z.string().min(10, "Use at least 10 characters.").max(200),
});
const loginSchema = z.object({ email, password: z.string().max(200) });
const keySchema = z.object({
  name: z.string().trim().min(1, "Give the key a name.").max(60),
  canPublish: z.boolean().default(false),
});

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  @Public()
  @Get("status")
  async status() {
    return { signupOpen: await this.auth.signupOpen() };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("signup")
  async signup(
    @Body(new ZodValidationPipe(signupSchema)) body: z.infer<typeof signupSchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setCookie(res, await this.auth.signup(body.email, body.password));
    return { email: body.email };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post("login")
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: z.infer<typeof loginSchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setCookie(res, await this.auth.login(body.email, body.password));
    return { email: body.email };
  }

  @Get("me")
  me(@CurrentUser() user: AuthUser) {
    return { email: user.email };
  }

  @SessionOnly()
  @HttpCode(200)
  @Post("logout")
  async logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.revoke(user.id, user.tokenId);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    return { signedOut: true };
  }

  @SessionOnly()
  @Get("keys")
  keys(@CurrentUser() user: AuthUser) {
    return this.auth.listApiKeys(user.id);
  }

  @SessionOnly()
  @Post("keys")
  createKey(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(keySchema)) body: z.infer<typeof keySchema>,
  ) {
    return this.auth.createApiKey(user.id, body.name, body.canPublish);
  }

  @SessionOnly()
  @Delete("keys/:id")
  revokeKey(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.auth.revoke(user.id, id);
  }

  private setCookie(res: Response, token: string): void {
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: this.config.get<string>("PUBLIC_URL")?.startsWith("https://") ?? false,
      maxAge: SESSION_DAYS * 86_400_000,
      path: "/",
    });
  }
}
