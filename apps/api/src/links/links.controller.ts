import { Controller, Get, Header, Headers, HttpCode, NotFoundException, Param, Query, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { z } from "zod";
import { Public } from "../auth/auth.types.js";
import { LinksService } from "./links.service.js";

const conversion = z.object({
  pclid: z.string().uuid(),
  e: z.string().trim().min(1).max(60).default("signup"),
  v: z.coerce.number().finite().min(0).max(1_000_000).optional(),
});

/** Remembers which post a visitor came from, on your own site only. No cookies. */
const SNIPPET = `(function () {
  var base = new URL(document.currentScript.src).origin;
  try {
    var id = new URLSearchParams(location.search).get("pclid");
    if (id) localStorage.setItem("pclid", id);
  } catch (e) {}
  window.pulse = function (event, value) {
    try {
      var id = localStorage.getItem("pclid");
      if (!id) return;
      new Image().src = base + "/c?pclid=" + encodeURIComponent(id) + "&e=" + encodeURIComponent(event || "signup") +
        (value == null ? "" : "&v=" + encodeURIComponent(value));
    } catch (e) {}
  };
})();
`;

@Public()
@Controller()
export class LinksController {
  constructor(private readonly links: LinksService) {}

  @Get("r/:code")
  async follow(@Param("code") code: string, @Headers("user-agent") agent: string | undefined, @Res() res: Response) {
    const url = await this.links.follow(code, agent);
    if (!url) throw new NotFoundException("That link does not exist.");
    res.setHeader("Cache-Control", "no-store");
    res.redirect(302, url);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(204)
  @Header("Cross-Origin-Resource-Policy", "cross-origin")
  @Header("Cache-Control", "no-store")
  @Get("c")
  async convert(@Query() query: unknown, @Res() res: Response) {
    const parsed = conversion.safeParse(query);
    if (parsed.success) await this.links.convert(parsed.data.pclid, parsed.data.e, parsed.data.v);
    res.end();
  }

  @Header("Content-Type", "text/javascript; charset=utf-8")
  @Header("Cross-Origin-Resource-Policy", "cross-origin")
  @Header("Cache-Control", "public, max-age=3600")
  @Get("pulse.js")
  snippet(@Res() res: Response) {
    res.end(SNIPPET);
  }
}
