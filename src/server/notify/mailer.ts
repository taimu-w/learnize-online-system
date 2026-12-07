import nodemailer from "nodemailer";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** メールを送る窓口。configured=false なら送らない（記録だけ残す） */
export interface Mailer {
  configured: boolean;
  send(msg: MailMessage): Promise<void>;
}

/** 塾用の Gmail から送る（SMTP、アプリパスワード）。Q19回答 */
export function gmailMailer(user: string, appPassword: string, fromName: string): Mailer {
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass: appPassword.replace(/\s/g, "") },
  });
  return {
    configured: true,
    async send(msg) {
      await transport.sendMail({ from: { name: fromName, address: user }, to: msg.to, subject: msg.subject, text: msg.text });
    },
  };
}

/** Gmail が未設定のとき。送らない */
export const notConfiguredMailer: Mailer = {
  configured: false,
  async send() {
    throw new Error("メールの送信が設定されていません");
  },
};

/** テスト用: 送ったメールをためる。fail に入れた宛先は失敗させる */
export function memoryMailer() {
  const sent: MailMessage[] = [];
  const fail = new Set<string>();
  return {
    configured: true,
    sent,
    fail,
    async send(msg: MailMessage) {
      if (fail.has(msg.to)) throw new Error("送信に失敗しました（テスト）");
      sent.push(msg);
    },
  };
}
