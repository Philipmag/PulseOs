import { Global, Module } from "@nestjs/common";
import { FirecrawlClient } from "./firecrawl.client.js";
import { WebsiteClient } from "./website.client.js";

@Global()
@Module({ providers: [FirecrawlClient, WebsiteClient], exports: [WebsiteClient] })
export class ResearchModule {}
