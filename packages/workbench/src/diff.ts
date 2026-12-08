// diff.ts — a line diff (Myers' O((N+M)·D) algorithm, with the common prefix and suffix taken off first), for the IR
// view's diff of a function between two passes. A pass usually changes few lines of a long function, so D is small.

export type DiffOp = { op: '=' | '-' | '+'; text: string; a?: number; b?: number };

/** the edit script from `a` to `b`: kept lines ('='), removed ('-', with its index in a), added ('+', index in b) */
export function diffLines(a: readonly string[], b: readonly string[]): DiffOp[] {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const mid = myers(A, B);
  const out: DiffOp[] = [];
  for (let i = 0; i < pre; i++) out.push({ op: '=', text: a[i], a: i, b: i });
  for (const d of mid) out.push({ ...d, ...(d.a !== undefined ? { a: d.a + pre } : {}), ...(d.b !== undefined ? { b: d.b + pre } : {}) });
  for (let k = 0; k < suf; k++) {
    const i = a.length - suf + k;
    const j = b.length - suf + k;
    out.push({ op: '=', text: a[i], a: i, b: j });
  }
  return out;
}

function myers(a: readonly string[], b: readonly string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  if (!n) return b.map((text, j) => ({ op: '+', text, b: j }));
  if (!m) return a.map((text, i) => ({ op: '-', text, a: i }));
  const max = n + m;
  const off = max;
  const v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  // walk back through the saved frontiers
  const ops: DiffOp[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && vd[off + k - 1] < vd[off + k + 1]) ? k + 1 : k - 1;
    const px = vd[off + prevK];
    const py = px - prevK;
    while (x > px && y > py) ops.push({ op: '=', text: a[--x], a: x, b: --y });
    if (x === px) ops.push({ op: '+', text: b[--y], b: y });
    else ops.push({ op: '-', text: a[--x], a: x });
  }
  while (x > 0 && y > 0) ops.push({ op: '=', text: a[--x], a: x, b: --y });
  return ops.reverse();
}

/** counts of a diff */
export function diffStats(d: DiffOp[]): { added: number; removed: number; kept: number } {
  let added = 0;
  let removed = 0;
  let kept = 0;
  for (const o of d) {
    if (o.op === '+') added++;
    else if (o.op === '-') removed++;
    else kept++;
  }
  return { added, removed, kept };
}
