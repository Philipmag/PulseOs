import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { RequestMethod } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { ResponseEnvelopeInterceptor } from "./common/response-envelope.interceptor.js";

/** HTTP wiring shared by main.ts and the integration tests. */
export function setupApp(app: NestExpressApplication): void {
  app.setGlobalPrefix("api/v1", {
    exclude: [
      { path: "r/:code", method: RequestMethod.GET },
      { path: "c", method: RequestMethod.GET },
      { path: "pulse.js", method: RequestMethod.GET },
      { path: "mcp", method: RequestMethod.ALL },
    ],
  });
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
  app.disable("x-powered-by");
  // Behind a reverse proxy, rate limits need the real client address.
  if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || 1);

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    next();
  });

  // Serve the built web app from the same origin, so there is no CORS and the
  // session cookie can be SameSite=Strict.
  const web = resolve(__dirname, "../../web/dist");
  if (existsSync(web)) {
    app.useStaticAssets(web);
    app.use((req: Request, res: Response, next: NextFunction) => {
      const isPage = req.method === "GET" && req.accepts("html") && !/^\/(api|mcp|r|c|pulse\.js)(\/|$)/.test(req.path);
      if (isPage) res.sendFile(resolve(web, "index.html"));
      else next();
    });
  }
}
