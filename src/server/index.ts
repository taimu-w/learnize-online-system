import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./env.js";
import { createDb } from "./db.js";
import { buildApp } from "./app.js";
import { ensureAdmin } from "./auth/admin-bootstrap.js";
import { ensureDefaults } from "./bootstrap.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
await ensureAdmin(db, env);
await ensureDefaults(db);

// dist/server/server/index.js から見た dist/web
const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "../../web");

const app = await buildApp({
  db,
  secureCookie: env.NODE_ENV === "production",
  webRoot,
  logger: true,
});
await app.listen({ port: env.PORT, host: "0.0.0.0" });
