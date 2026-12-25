import { Injectable, Logger } from "@nestjs/common";
import { parse } from "node-html-parser";
import { safeFetch } from "../common/safe-fetch.js";
import { FirecrawlClient } from "./firecrawl.client.js";

export interface Page {
  url: string;
  title: string;
  text: string;
}

const USEFUL = /about|pricing|product|feature|service|customer|case|faq|how|why|story|solution/i;
const MAX_PAGES = 6;

export function readPage(html: string, url: string): Page & { links: string[] } {
  const root = parse(html);
  const title = root.querySelector("title")?.text.trim() ?? "";
  const description = root.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
  const origin = new URL(url).origin;
  const links = new Set<string>();
  for (const a of root.querySelectorAll("a[href]")) {
    try {
      const link = new URL(a.getAttribute("href") ?? "", url);
      link.hash = link.search = "";
      if (link.origin === origin && USEFUL.test(link.pathname)) links.add(link.href);
    } catch {
      // Not a URL.
    }
  }
  for (const el of root.querySelectorAll("script,style,noscript,svg,nav,footer,iframe,form")) el.remove();
  const text = `${description}\n${root.structuredText}`.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return { url, title, text: text.slice(0, 40_000), links: [...links] };
}

/** Reads a site's home page and its most useful pages. Uses Firecrawl for the home page if a key is set. */
@Injectable()
export class WebsiteClient {
  private readonly logger = new Logger(WebsiteClient.name);

  constructor(private readonly firecrawl: FirecrawlClient) {}

  async read(siteUrl: string): Promise<Page[]> {
    const home = await this.fetchPage(siteUrl);
    if (this.firecrawl.configured) {
      try {
        // Firecrawl runs JavaScript, so it can see text that plain HTML does not have.
        const scraped = await this.firecrawl.scrape(siteUrl);
        if (scraped.markdown.length > home.text.length) home.text = scraped.markdown.slice(0, 40_000);
      } catch (err) {
        this.logger.warn(`Firecrawl failed, using plain HTML: ${(err as Error).message}`);
      }
    }
    const more = await Promise.allSettled(
      home.links
        .filter((l) => l !== home.url)
        .slice(0, MAX_PAGES - 1)
        .map((l) => this.fetchPage(l)),
    );
    const pages = [home, ...more.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))];
    return pages.filter((p) => p.text.length > 80).map(({ url, title, text }) => ({ url, title, text }));
  }

  private async fetchPage(url: string) {
    const res = await safeFetch(url, { headers: { accept: "text/html" }, maxRedirects: 4 });
    if (res.status !== 200) throw new Error(`${new URL(url).host} answered ${res.status}`);
    return readPage(res.body, res.url);
  }
}
