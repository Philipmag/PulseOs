import { Module } from "@nestjs/common";
import { ConfigModule } from "./config/config.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { CryptoModule } from "./crypto/crypto.module.js";
import { AiModule } from "./ai/ai.module.js";
import { HealthModule } from "./health/health.module.js";
import { BrandsModule } from "./brands/brands.module.js";
import { QueueModule } from "./queue/queue.module.js";
import { ContentModule } from "./content/content.module.js";
import { JobsModule } from "./jobs/jobs.module.js";
import { StorageModule } from "./storage/storage.module.js";
import { ResearchModule } from "./research/research.module.js";
import { FilesModule } from "./files/files.module.js";

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    CryptoModule,
    AuthModule,
    AiModule,
    HealthModule,
    QueueModule,
    StorageModule,
    ResearchModule,
    FilesModule,
    BrandsModule,
    ContentModule,
    JobsModule,
  ],
})
export class AppModule {}
