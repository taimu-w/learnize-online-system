/** HiGHS に渡す LP 形式の文字列を組み立てる小さな道具 */

export type Term = [coef: number, varName: string];

export class LpModel {
  private bounds: string[] = [];
  private binaries: string[] = [];
  private constraints: string[] = [];
  private counter = 0;

  /** 0/1 の変数 */
  binary(prefix: string): string {
    const name = `${prefix}${this.counter++}`;
    this.binaries.push(name);
    return name;
  }

  /** 連続変数（下限・上限つき） */
  continuous(prefix: string, lb = 0, ub = Infinity): string {
    const name = `${prefix}${this.counter++}`;
    this.bounds.push(ub === Infinity ? `${name} >= ${lb}` : `${lb} <= ${name} <= ${ub}`);
    return name;
  }

  /** Σ coef*var (op) rhs。変数がなければ何もしない */
  add(terms: Term[], op: "<=" | ">=" | "=", rhs: number): void {
    const t = terms.filter(([c]) => c !== 0);
    if (t.length === 0) return;
    this.constraints.push(` c${this.constraints.length}: ${expr(t)} ${op} ${rhs}`);
  }

  toLp(sense: "Maximize" | "Minimize", objective: Term[]): string {
    const obj = objective.length ? expr(objective) : "0 " + (this.binaries[0] ?? "");
    return [
      sense,
      ` obj: ${obj}`,
      "Subject To",
      ...this.constraints,
      "Bounds",
      ...this.binaries.map((b) => ` 0 <= ${b} <= 1`),
      ...this.bounds.map((b) => ` ${b}`),
      "Binary",
      ...chunk(this.binaries, 20).map((c) => ` ${c.join(" ")}`),
      "End",
    ].join("\n");
  }
}

function expr(terms: Term[]): string {
  const parts = terms.map(([c, v], i) => {
    const sign = c < 0 ? "-" : i === 0 ? "" : "+";
    const abs = Math.abs(c);
    return `${sign} ${abs === 1 ? "" : `${abs} `}${v}`.trim();
  });
  // 長い行は折り返す（LP形式は行頭の空白で続きとみなす）
  return chunk(parts, 30)
    .map((c) => c.join(" "))
    .join("\n  ");
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
