import {
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from "@nestjs/common";
import type { Request } from "express";

export interface AuthUser {
  id: string;
  email: string;
  via: "session" | "api_key";
  canPublish: boolean;
  tokenId: string;
}

export type AuthedRequest = Request & { user?: AuthUser };

export const PUBLIC = "auth:public";
/** No sign-in needed. */
export const Public = () => SetMetadata(PUBLIC, true);

export const SESSION_ONLY = "auth:session";
/** Refuses API keys: account, credential and key management. */
export const SessionOnly = () => SetMetadata(SESSION_ONLY, true);

export const CAN_PUBLISH = "auth:publish";
/** API keys need the publish permission. */
export const NeedsPublish = () => SetMetadata(CAN_PUBLISH, true);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest<AuthedRequest>().user as AuthUser,
);
