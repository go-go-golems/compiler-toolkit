// listing.ts — what the text of an output says by itself, for any target: where a function ends, each line's operation
// and operands, and where branches go. What the backend recorded is in OutputResult.code.
import type { OutputResult } from '../adapter.ts';

const split = new WeakMap<OutputResult, string[]>();
export function linesOf(o: OutputResult): string[] {
  let lines = split.get(o);
  if (!lines) split.set(o, (lines = o.text.split('\n')));
  return lines;
}

/** the lines [start, end) of a function */
export function functionRange(o: OutputResult, fn: string): { start: number; end: number } | null {
  if (!Object.hasOwn(o.index, fn)) return null;
  const start = o.index[fn];
  const known = o.symbols?.[start];
  if (known) return { start, end: known.end };
  const lines = linesOf(o);
  let end = lines.length;
  for (const at of Object.values(o.index)) if (at > start && at < end) end = at;
  // the next function's directives, or everything after this one's `.size`
  for (let i = start + 1; i < end; i++) if (/^\s*\.size\b/.test(lines[i])) return { start, end: i };
  while (end > start + 1 && /^\s*(\.(?!L)[\w.]+(\s.*)?)?$/.test(lines[end - 1])) end--;
  return { start, end };
}

export interface Row {
  kind: 'code' | 'label' | 'text';
  op: string;
  args: string;
  /** a bytecode instruction's offset */
  at?: string;
}

export function parseRow(line: string, target: string): Row {
  if (target === 'wasm') return { kind: 'text', op: '', args: line };
  if (target === 'bytecode') {
    const m = /^\s+(\d+)\s+(\S+)\s*(.*)$/.exec(line);
    return m ? { kind: 'code', at: m[1], op: m[2], args: m[3] } : { kind: 'label', op: '', args: line };
  }
  if (/^\S.*:$/.test(line)) return { kind: 'label', op: '', args: line };
  const m = /^\s+([a-z][\w.]*)(?:\s+(.*))?$/.exec(line);
  return m ? { kind: 'code', op: m[1], args: m[2] ?? '' } : { kind: 'text', op: '', args: line };
}

/** `.Lf309.b2` is b2 to a reader of f309, and x86-64's `.L__ctkw_f309_2` is L2 */
export const shortLabels = (text: string): string => text.replace(/\.Lf\d+\./g, '').replace(/\.L__ctkw_f\d+_/g, 'L');

const CONTROL = /^(b(eq|ne|lt|ge|gt|le)u?z?|b|b\.\w+|br|j\w*|ret|cbn?z|tbn?z|ud2|brk|Jump\w*|Return|Throw\w*|ReThrow|Switch\w*)$/;
const CALL = /^(call\w*|tail|blr?|jalr?|Call\w*|Construct\w*|Invoke\w*)$/;
const CONSTANT = /^(li|lui|lla|movz|movn|movk|movabs|adrp?|Lda(Zero|Smi|Constant|Undefined|Null|True|False|TheHole))$/;
const MEMORY = /^(l[bhw]u?|s[bhw]|fl[wd]|fs[wd]|ldu?[rp]\w*|stu?[rp]\w*|push|pop|\w*(Property|Context|Global|Element)\w*)$/;

/** the colour class of an operation, as the IR listing has them */
export function kindOf(r: Row): string {
  if (CALL.test(r.op)) return 'call';
  if (CONTROL.test(r.op)) return 'control';
  if (CONSTANT.test(r.op)) return 'constant';
  if (MEMORY.test(r.op) || (/\[/.test(r.args) && r.at === undefined && r.op !== 'lea')) return 'memory';
  return 'value';
}

export interface Jump {
  from: number;
  to: number;
}

/** the branches of a function, by row of `rows`. `first` is the listing line of row 0. */
export function jumpsOf(rows: Row[], code: OutputResult['code'], first: number): Jump[] {
  const labels = new Map<string, number>();
  rows.forEach((r, i) => {
    if (r.kind === 'label' && r.args.endsWith(':')) labels.set(r.args.slice(0, -1), i);
  });
  const out: Jump[] = [];
  rows.forEach((r, from) => {
    if (r.kind !== 'code') return;
    const recorded = code?.[first + from]?.target;
    const to = recorded === undefined ? (CONTROL.test(r.op) ? labels.get(r.args.split(/,\s*/).pop()!.trim()) : undefined) : recorded - first;
    if (to !== undefined && to >= 0 && to < rows.length) out.push({ from, to });
  });
  return out;
}

export interface Lane {
  /** the column, 0 next to the code */
  lane: number;
  to: number;
  from: number[];
  lo: number;
  hi: number;
}

/** Give each branch target a column beside the code. Loops come first, then short spans. The rest are left out. */
export function lanesOf(jumps: Jump[], max: number): Lane[] {
  const groups = new Map<string, Lane>();
  for (const { from, to } of jumps) {
    const key = `${to} ${from >= to}`;
    const g = groups.get(key);
    if (g) {
      g.from.push(from);
      g.lo = Math.min(g.lo, from);
      g.hi = Math.max(g.hi, from);
    } else groups.set(key, { lane: 0, to, from: [from], lo: Math.min(from, to), hi: Math.max(from, to) });
  }
  const loop = (g: Lane) => g.from[0] >= g.to;
  const placed: Lane[] = [];
  for (const g of [...groups.values()].sort((a, b) => +loop(b) - +loop(a) || a.hi - a.lo - (b.hi - b.lo))) {
    const taken = new Set(placed.filter(p => p.lo <= g.hi && g.lo <= p.hi).map(p => p.lane));
    while (taken.has(g.lane)) g.lane++;
    if (g.lane < max) placed.push(g);
  }
  return placed;
}

/**
 * The row before `at` that wrote `reg`, within the same block. A call writes the result registers and may write any
 * other that it does not save, so the search ends there for those.
 */
export function writerOf(rows: Row[], code: NonNullable<OutputResult['code']>, first: number, at: number, reg: string): number | null {
  for (let i = at - 1; i >= 0 && rows[i].kind !== 'label'; i--) {
    if (code[first + i]?.writes?.includes(reg)) return i;
    if (kindOf(rows[i]) !== 'call' || /^(f?s\d+|sp)$/.test(reg)) continue;
    return /^f?a[01]$/.test(reg) ? i : null;
  }
  return null;
}
