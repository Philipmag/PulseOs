import "./load-env.js";
import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { setupApp } from "./app.setup.js";

/**
 * One codebase, three roles. PROCESS_ROLE=api serves HTTP, worker runs jobs and
 * publishing, and all does both, which is what a single-container install uses.
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");

  if (process.env.PROCESS_ROLE === "worker") {
    const app = await NestFactory.createApplicationContext(AppModule);
    app.enableShutdownHooks();
    logger.log("Worker started");
    return;
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();
  setupApp(app);
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port);
  logger.log(`Listening on :${port}`);
}

void bootstrap();
