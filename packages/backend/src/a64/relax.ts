// relax.ts — conditional branches out of their range in a large AArch64 function (CTK-JS-016). `b.cond`, `cbz` and
// `cbnz` reach ±1 MiB, `tbz` and `tbnz` ±32 KiB; the emitter writes them to any label of the function, and the
// assembler refuses one whose label is farther ("conditional branch out of range": semver-many's profiled build, a
// function of about 220 000 instructions). A branch that may be out of range becomes the inverted branch over an
// unconditional `b`, which reaches ±128 MiB:
//
//   b.eq L          b.ne .Lsym_rlx7
//                   b L
//                 .Lsym_rlx7:
//
// Distances are counted from the emitted lines (4 bytes an instruction, data and alignment by their directives) with
// a margin for what the count does not see; each relaxation adds an instruction, so the count repeats until nothing
// changes. A function whose lines cannot reach a limit is returned as it is, without counting.

const COND: Record<string, string> = {
  eq: 'ne', ne: 'eq', lt: 'ge', ge: 'lt', le: 'gt', gt: 'le', lo: 'hs', hs: 'lo', ls: 'hi', hi: 'ls', mi: 'pl', pl: 'mi', vs: 'vc', vc: 'vs', cc: 'cs', cs: 'cc',
};
const SWAP: Record<string, string> = { cbz: 'cbnz', cbnz: 'cbz', tbz: 'tbnz', tbnz: 'tbz' };
/** the reach of each form, less a margin of 1/8 for what the byte count does not see */
const REACH = { cond: (1 << 20) - (1 << 17), bit: (1 << 15) - (1 << 12) };

/** the bytes a line takes in the text (an estimate that does not undercount instructions) */
function bytesOf(line: string): number {
  if (!line.startsWith('  ')) return 0; // a label
  const s = line.trimStart();
  if (!s.startsWith('.')) return 4;
  if (s.startsWith('.word') || s.startsWith('.long') || s.startsWith('.inst')) return 4;
  if (s.startsWith('.quad') || s.startsWith('.xword')) return 8;
  const align = /^\.p2align (\d+)/.exec(s);
  return align ? 1 << Number(align[1]) : 0;
}

/** a conditional branch to a label: its form, the label, and the line with the condition inverted to another label */
function parse(line: string): { reach: number; label: string; inverted: (to: string) => string } | null {
  const s = line.trimStart();
  let m = /^b\.(\w+) (\S+)$/.exec(s);
  if (m && COND[m[1]]) return { reach: REACH.cond, label: m[2], inverted: to => `  b.${COND[m![1]]} ${to}` };
  m = /^(cbz|cbnz) (\w+), (\S+)$/.exec(s);
  if (m) return { reach: REACH.cond, label: m[3], inverted: to => `  ${SWAP[m![1]]} ${m![2]}, ${to}` };
  m = /^(tbz|tbnz) (\w+), (#\d+), (\S+)$/.exec(s);
  if (m) return { reach: REACH.bit, label: m[4], inverted: to => `  ${SWAP[m![1]]} ${m![2]}, ${m![3]}, ${to}` };
  return null;
}

/** the lines of one function (symbol `sym`) with its out-of-range conditional branches relaxed */
export function relaxBranches<T>(lines: string[], sym: string, origins?: (T | undefined)[]): string[] {
  let size = 0;
  for (const l of lines) size += bytesOf(l);
  if (size < REACH.bit) return lines;
  let out = lines;
  let n = 0;
  for (let changed = true; changed; ) {
    changed = false;
    const at: number[] = [];
    const labels = new Map<string, number>();
    let pc = 0;
    for (const l of out) {
      at.push(pc);
      if (!l.startsWith(' ') && l.endsWith(':')) labels.set(l.slice(0, -1), pc);
      pc += bytesOf(l);
    }
    const next: string[] = [];
    out.forEach((l, i) => {
      const b = parse(l);
      const to = b ? labels.get(b.label) : undefined;
      if (!b || to === undefined || Math.abs(to - at[i]) <= b.reach) return void next.push(l);
      const over = `.L${sym}_rlx${n++}`;
      // The inverted test and the new jump both implement this branch.
      // next.length includes expansions already applied during this round.
      if (origins && next.length < origins.length)
        origins.splice(next.length + 1, 0, origins[next.length], undefined);
      next.push(b.inverted(over), `  b ${b.label}`, `${over}:`);
      changed = true;
    });
    out = next;
  }
  return out;
}
