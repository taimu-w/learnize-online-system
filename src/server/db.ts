/**
 * Prisma Client（PostgreSQL、ドライバーアダプター @prisma/adapter-pg）を作る
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

export type Db = PrismaClient;

/**
 * データベースにつなぐ。
 * 接続先に sslmode=require があるとき（Supabase など）は、暗号化してつなぐが証明書の検証はしない
 * （PostgreSQL 本来の require の意味。node-postgres は require を厳しい検証として扱い、Supabase の証明書で失敗するため）。
 */
export function createDb(databaseUrl: string): Db {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode === "require") {
    url.searchParams.delete("sslmode");
    const adapter = new PrismaPg({ connectionString: url.toString(), ssl: { rejectUnauthorized: false } });
    return new PrismaClient({ adapter });
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}
