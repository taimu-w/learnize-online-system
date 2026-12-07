/**
 * ひらがなの名前を照合用にそろえる。
 * - 全角・半角の違いをそろえる（NFKC）
 * - 空白（全角・半角）を取り除く
 * - カタカナはひらがなにする（入力の揺れを許す）
 */
export function normalizeKana(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/\s+/gu, "")
    .replace(/[ァ-ヶ]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function kanaMatches(input: string, registered: string): boolean {
  const a = normalizeKana(input);
  return a.length > 0 && a === normalizeKana(registered);
}
