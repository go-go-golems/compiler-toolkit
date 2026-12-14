// Myers' shortest edit script, bisected with one forward and one reverse
// frontier. Retaining every frontier can exhaust a browser on unrelated IRs.
export type DiffOp = { op: '=' | '-' | '+'; text: string; a?: number; b?: number };

export function diffLines(a: readonly string[], b: readonly string[]): DiffOp[] {
  const out: DiffOp[] = [];
  // Each half of a shortest path has at most ceil((N+M)/2) edits.
  // Allow a sentinel diagonal at either end for k-1 and k+1.
  const off = Math.ceil((a.length + b.length) / 2) + 1;
  const forward = new Int32Array(2 * off + 1);
  const reverse = new Int32Array(2 * off + 1);

  function middle(i: number, end: number, j: number, stop: number): [number, number] | undefined {
    const n = end - i, m = stop - j, delta = n - m;
    const odd = delta % 2 !== 0;
    forward[off + 1] = reverse[off + 1] = 0;
    for (let d = 0; d <= Math.ceil((n + m) / 2); d++) {
      for (const back of [false, true]) {
        const v = back ? reverse : forward;
        for (let k = -d; k <= d; k += 2) {
          const p = off + k;
          let x = k === -d || (k !== d && v[p - 1] < v[p + 1]) ? v[p + 1] : v[p - 1] + 1;
          let y = x - k;
          while (x < n && y < m && a[back ? end - 1 - x : i + x] === b[back ? stop - 1 - y : j + y]) {
            x++; y++;
          }
          v[p] = x;
          // Diagonal k from one end is delta-k from the other. Compare
          // against only the diagonals that have actually been written.
          const other = delta - k;
          if (odd && !back && Math.abs(other) < d && x + reverse[off + other] >= n)
            return [i + x, j + y];
          if (!odd && back && Math.abs(other) <= d && x + forward[off + other] >= n)
            return [end - x, stop - y];
        }
      }
    }
  }

  function visit(i: number, end: number, j: number, stop: number) {
    while (i < end && j < stop && a[i] === b[j]) {
      out.push({ op: '=', text: a[i], a: i++, b: j++ });
    }
    let right = end, bottom = stop;
    while (right > i && bottom > j && a[right - 1] === b[bottom - 1]) { right--; bottom--; }
    const split = right > i && bottom > j && middle(i, right, j, bottom);
    if (split && (split[0] !== i || split[1] !== j) && (split[0] !== right || split[1] !== bottom)) {
      visit(i, split[0], j, split[1]);
      visit(split[0], right, split[1], bottom);
    } else {
      while (i < right) out.push({ op: '-', text: a[i], a: i++ });
      while (j < bottom) out.push({ op: '+', text: b[j], b: j++ });
    }
    while (right < end) out.push({ op: '=', text: a[right], a: right++, b: bottom++ });
  }
  visit(0, a.length, 0, b.length);
  return out;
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
