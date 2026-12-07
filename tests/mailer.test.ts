import { describe, expect, it } from "vitest";
import { buildRawMessage, gmailApiMailer, mailerFromEnv } from "../src/server/notify/mailer.js";

type Call = { url: string; headers: Record<string, string>; body: string };

/** Google の代わり。token と send の呼び出しを記録する */
function fakeGoogle(opts: { tokenStatus?: number; sendStatus?: number[] } = {}) {
  const calls: Call[] = [];
  const sendStatus = [...(opts.sendStatus ?? [])];
  let tokenCount = 0;
  const fetchFn = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: init.body });
    if (url.includes("oauth2")) {
      tokenCount++;
      const status = opts.tokenStatus ?? 200;
      const body =
        status === 200
          ? JSON.stringify({ access_token: `token-${tokenCount}`, expires_in: 3599 })
          : JSON.stringify({ error: "invalid_grant", error_description: "Token has been expired or revoked." });
      return { ok: status === 200, status, text: async () => body };
    }
    const status = sendStatus.shift() ?? 200;
    return {
      ok: status === 200,
      status,
      text: async () => (status === 200 ? JSON.stringify({ id: "m1" }) : JSON.stringify({ error: { message: "Invalid Credentials" } })),
    };
  };
  return { calls, fetchFn };
}

const config = {
  user: "juku@example.com",
  clientId: "client-id",
  clientSecret: "client-secret",
  refreshToken: "refresh-token",
  fromName: "オンライン学習塾",
};

function decodeRaw(raw: string): string {
  return Buffer.from(raw, "base64url").toString("utf8");
}

describe("Gmail API での送信", () => {
  it("日本語の件名・差出人名・本文を正しく符号化する", async () => {
    const raw = await buildRawMessage(config, { to: "student@example.com", subject: "【確定】12/14（月）からの週の授業", text: "こんにちは。\n授業が決まりました。" });
    const mime = decodeRaw(raw);
    expect(mime).toMatch(/^From: =\?UTF-8\?/m);
    expect(mime).toContain("<juku@example.com>");
    expect(mime).toContain("To: student@example.com");
    expect(mime).toMatch(/^Subject: =\?UTF-8\?/m);
    expect(mime).toContain("Content-Type: text/plain; charset=utf-8");
    // 本文は base64 で入っている
    const bodyB64 = mime.split(/\r\n\r\n/)[1]!.replace(/\s/g, "");
    expect(Buffer.from(bodyB64, "base64").toString("utf8")).toBe("こんにちは。\n授業が決まりました。");
  });

  it("更新用トークンでアクセストークンを取り、使い回して送る", async () => {
    const g = fakeGoogle();
    const mailer = gmailApiMailer(config, g.fetchFn);
    expect(mailer.configured).toBe(true);
    await mailer.send({ to: "a@example.com", subject: "件名1", text: "本文1" });
    await mailer.send({ to: "b@example.com", subject: "件名2", text: "本文2" });

    const tokenCalls = g.calls.filter((c) => c.url.includes("oauth2"));
    const sendCalls = g.calls.filter((c) => c.url.includes("gmail.googleapis.com"));
    expect(tokenCalls).toHaveLength(1);
    expect(new URLSearchParams(tokenCalls[0]!.body).get("grant_type")).toBe("refresh_token");
    expect(new URLSearchParams(tokenCalls[0]!.body).get("refresh_token")).toBe("refresh-token");
    expect(sendCalls).toHaveLength(2);
    expect(sendCalls[0]!.headers.Authorization).toBe("Bearer token-1");
    const raw = (JSON.parse(sendCalls[1]!.body) as { raw: string }).raw;
    expect(decodeRaw(raw)).toContain("To: b@example.com");
  });

  it("認証に失敗したら、理由つきのエラーにする（送信待ちの再試行に回る）", async () => {
    const g = fakeGoogle({ tokenStatus: 400 });
    const mailer = gmailApiMailer(config, g.fetchFn);
    await expect(mailer.send({ to: "a@example.com", subject: "s", text: "t" })).rejects.toThrow(/認証に失敗.*invalid_grant/);
  });

  it("送信が 401 になったら、次はアクセストークンを取り直す", async () => {
    const g = fakeGoogle({ sendStatus: [401, 200] });
    const mailer = gmailApiMailer(config, g.fetchFn);
    await expect(mailer.send({ to: "a@example.com", subject: "s", text: "t" })).rejects.toThrow(/送信に失敗.*Invalid Credentials/);
    await mailer.send({ to: "a@example.com", subject: "s", text: "t" });
    expect(g.calls.filter((c) => c.url.includes("oauth2"))).toHaveLength(2);
  });
});

describe("送り方の選び方", () => {
  const base = { MAIL_FROM_NAME: "塾" };
  it("Gmail API の値がそろっていれば Gmail API", () => {
    const r = mailerFromEnv({ ...base, GMAIL_USER: "j@example.com", GMAIL_CLIENT_ID: "i", GMAIL_CLIENT_SECRET: "s", GMAIL_REFRESH_TOKEN: "r", GMAIL_APP_PASSWORD: "p" });
    expect(r.method).toBe("gmail-api");
  });
  it("アプリパスワードだけなら SMTP", () => {
    expect(mailerFromEnv({ ...base, GMAIL_USER: "j@example.com", GMAIL_APP_PASSWORD: "p" }).method).toBe("smtp");
  });
  it("足りなければ送らない", () => {
    const r = mailerFromEnv({ ...base, GMAIL_USER: "j@example.com", GMAIL_CLIENT_ID: "i" });
    expect(r.method).toBe("none");
    expect(r.mailer.configured).toBe(false);
  });
});
