import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Loads the repo-root .env before anything reads process.env. Imported first in
 * main.ts, because PROCESS_ROLE decides which providers exist at import time.
 * Real environment variables win over the file.
 */
for (const dir of [process.cwd(), resolve(process.cwd(), "../..")]) {
  const file = resolve(dir, ".env");
  if (existsSync(file)) {
    process.loadEnvFile(file);
    break;
  }
}
