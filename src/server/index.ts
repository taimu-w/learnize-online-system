import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./env.js";
import { createDb } from "./db.js";
import { buildApp } from "./app.js";
import { ensureAdmin } from "./auth/admin-bootstrap.js";
import { ensureDefaults } from "./bootstrap.js";
import { offsetClock } from "./clock.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
await ensureAdmin(db, env);
await ensureDefaults(db);

// dist/server/server/index.js から見た dist/web
const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "../../web");

// 開発用: DEV_FAKE_NOW="2026-12-12T16:30:00+09:00" のように指定すると、その日時から時計が進む
const fakeNow = env.NODE_ENV !== "production" ? process.env.DEV_FAKE_NOW : undefined;
if (fakeNow) console.warn(`[開発用] 時計を ${fakeNow} に合わせています`);

const app = await buildApp({
  db,
  clock: fakeNow ? offsetClock(new Date(fakeNow)) : undefined,
  secureCookie: env.NODE_ENV === "production",
  webRoot,
  logger: true,
});
await app.listen({ port: env.PORT, host: "0.0.0.0" });
