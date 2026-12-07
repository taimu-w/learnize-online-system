import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().min(1),
  /** 塾長のログインコード（4桁） */
  ADMIN_LOGIN_CODE: z.string().regex(/^[0-9]{4}$/, "ADMIN_LOGIN_CODE は4桁の数字"),
  /** 塾長の初期パスワード。DBに塾長がいないときだけ使う */
  ADMIN_INITIAL_PASSWORD: z.string().min(1),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`);
    throw new Error(`環境変数が正しくありません:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
