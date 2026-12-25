import { Module } from "@nestjs/common";
import { BrandsModule } from "../brands/brands.module.js";
import { ConnectionsService } from "../channels/connections.service.js";
import { LearningService } from "../learning/learning.service.js";
import { LinksController } from "../links/links.controller.js";
import { LinksService } from "../links/links.service.js";
import { McpController } from "../mcp/mcp.controller.js";
import { ChannelsController, ContentController } from "./content.controller.js";
import { IdeasService } from "./ideas.service.js";
import { PostsService } from "./posts.service.js";
import { PublisherService } from "./publisher.service.js";

/** The loop: ideas, drafts, publishing, results, learning. */
@Module({
  imports: [BrandsModule],
  controllers: [ChannelsController, ContentController, LinksController, McpController],
  providers: [ConnectionsService, IdeasService, LearningService, LinksService, PostsService, PublisherService],
})
export class ContentModule {}
