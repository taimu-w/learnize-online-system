/**
 * 自習室: 近くにいる人どうしを「話せるグループ」にまとめる（仕様: 同時に話せるのは3人まで）。
 * サーバーがグループを決め、同じグループの人どうしだけが通話の合図を送り合える。
 * DB に依存しない純粋な関数
 */
export interface Placed {
  id: string;
  x: number;
  y: number;
  /** 話さない（自分で選んだ、または話さないエリアにいる） */
  quiet: boolean;
}

const dist = (a: Placed, b: Placed) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * @param prev 前のグループ（話している途中の人を、少し離れただけで切らないため）
 * @param radius この距離より近いと話し始める。いったん話し始めたら radius × 1.25 まで離れても切らない
 * @param max 1つのグループの人数の上限
 */
export function computeTalkGroups(people: Placed[], prev: string[][], radius: number, max: number): string[][] {
  const byId = new Map(people.filter((p) => !p.quiet).map((p) => [p.id, p]));
  const keep = radius * 1.25;
  const groups: Placed[][] = [];
  const grouped = new Set<string>();

  // 1. 前のグループを保つ（離れた人・話さなくなった人は外す）
  for (const g of prev) {
    let members = g.map((id) => byId.get(id)).filter((p): p is Placed => !!p);
    let changed = true;
    while (changed && members.length > 1) {
      changed = false;
      // ほかの誰とも keep より離れた人を外す（いちばん遠い人から）
      const far = members
        .map((m) => ({ m, near: Math.min(...members.filter((o) => o !== m).map((o) => dist(m, o))) }))
        .filter((x) => x.near > keep)
        .sort((a, b) => b.near - a.near)[0];
      if (far) {
        members = members.filter((m) => m !== far.m);
        changed = true;
      }
    }
    members = members.slice(0, max);
    if (members.length >= 2) {
      groups.push(members);
      for (const m of members) grouped.add(m.id);
    }
  }

  // 2. グループに入っていない人を、近くのグループか近くの人とつなぐ（変わらなくなるまで）
  const loose = () => [...byId.values()].filter((p) => !grouped.has(p.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
  for (let round = 0; round < people.length + 1; round++) {
    let changed = false;
    for (const p of loose()) {
      if (grouped.has(p.id)) continue;
      // 近いグループ（空きがあり、誰かが radius 以内）
      let best: { g: Placed[]; d: number } | null = null;
      for (const g of groups) {
        if (g.length >= max) continue;
        const d = Math.min(...g.map((m) => dist(p, m)));
        if (d <= radius && (!best || d < best.d)) best = { g, d };
      }
      // 近いひとり
      let bestOne: { o: Placed; d: number } | null = null;
      for (const o of loose()) {
        if (o.id === p.id || grouped.has(o.id)) continue;
        const d = dist(p, o);
        if (d <= radius && (!bestOne || d < bestOne.d)) bestOne = { o, d };
      }
      if (best && (!bestOne || best.d <= bestOne.d)) {
        best.g.push(p);
        grouped.add(p.id);
        changed = true;
      } else if (bestOne && max >= 2) {
        groups.push([p, bestOne.o]);
        grouped.add(p.id);
        grouped.add(bestOne.o.id);
        changed = true;
      }
    }
    if (!changed) break;
  }

  return groups.map((g) => g.map((m) => m.id).sort()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** 2つのグループ分けが同じか */
export function sameGroups(a: string[][], b: string[][]): boolean {
  if (a.length !== b.length) return false;
  const key = (g: string[][]) => g.map((x) => x.join(",")).sort().join("|");
  return key(a) === key(b);
}

/** 2人が同じグループにいるか */
export function inSameGroup(groups: string[][], a: string, b: string): boolean {
  return groups.some((g) => g.includes(a) && g.includes(b));
}
