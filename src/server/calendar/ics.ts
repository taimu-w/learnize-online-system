/**
 * iCalendar（.ics、RFC 5545）の文を作る。DB にも Fastify にも依存しない。
 * 時刻は UTC（末尾 Z）で書く。カレンダーのアプリがそれぞれの地域の時刻（日本時間）で表示する
 */

export interface IcsEvent {
  /** 予定を見分ける ID。同じ ID のまま時刻・題名が変われば、カレンダーでも同じ予定が書き換わる */
  uid: string;
  startAt: Date;
  endAt: Date;
  summary: string;
  description?: string;
  url?: string;
  /** 最後に変わった日時（カレンダーが変更に気づくのに使う） */
  updatedAt: Date;
}

/** 20261215T090000Z の形 */
export function icsDateTime(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** 文字の中の \ ; , 改行を RFC 5545 の書き方に直す */
export function icsEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/**
 * 1行を75バイトごとに折り返す（続きの行は先頭に空白1つ）。日本語の文字の途中では切らない
 */
export function foldLine(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, "utf8");
    const limit = out.length === 0 ? 75 : 74; // 続きの行は先頭の空白の分だけ短く
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** 予定の一覧から、購読用のカレンダー全体（VCALENDAR）を作る */
export function buildIcs(opts: { name: string; events: IcsEvent[]; now: Date }): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//learnize-online-system//calendar//JA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(opts.name)}`,
    "X-WR-TIMEZONE:Asia/Tokyo",
    // 読み直す間隔の希望（守るかはカレンダーのアプリしだい。Google は数時間〜1日ごと）
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of opts.events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${icsDateTime(opts.now)}`,
      `LAST-MODIFIED:${icsDateTime(e.updatedAt)}`,
      // 変わるたびに増える番号。更新日時（秒）をそのまま使う
      `SEQUENCE:${Math.floor(e.updatedAt.getTime() / 1000) % 2_000_000_000}`,
      `DTSTART:${icsDateTime(e.startAt)}`,
      `DTEND:${icsDateTime(e.endAt)}`,
      `SUMMARY:${icsEscape(e.summary)}`,
    );
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
