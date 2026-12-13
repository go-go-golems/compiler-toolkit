// compare.ts — what happened to a function between two snapshots, and to one value through all of them. Values are
// paired by the identities and origins the toolkit recorded (IRLine.id, IRLine.from), never by their numbers: a lowering
// that renumbers a function changes every line of text and no operation. Snapshots with no identity in common (one
// pinned in an earlier compile, a capture without identities) fall back to a diff of their text, and say so.
import type { IRLine, IRSnapshot } from './adapter.ts';
import { diffLines } from './diff.ts';

export type RowKind = 'same' | 'changed' | 'added' | 'removed';

export interface CompareRow {
  kind: RowKind;
  /** the line of the earlier snapshot */
  a?: number;
  /** the line of the later snapshot */
  b?: number;
  /** it is elsewhere in the function now (its block, or its place in it) */
  moved?: boolean;
  /** the same operation on the same values, which have other numbers */
  renumbered?: boolean;
  /** an added value's origin: the line of the earlier snapshot, whose pair is another value */
  origin?: number;
}

export interface Comparison {
  rows: CompareRow[];
  /** paired by recorded identity; false: a diff of the text */
  recorded: boolean;
  /** the row of each line */
  rowOfA: number[];
  rowOfB: number[];
  /** the later refs of the earlier snapshot's values, by earlier ref */
  renamed: Map<string, string>;
  counts: { changed: number; added: number; removed: number; moved: number };
}

const REF = /%[\w.$-]+/g;

/** the refs in a printed line, its own result excepted */
export function operands(line: IRLine): string[] {
  const text = line.text.trim();
  const own = line.ref?.startsWith('%') && text.startsWith(line.ref + ' =') ? line.ref.length : 0;
  return [...new Set(text.slice(own).match(REF) ?? [])];
}

/** the lines that use a value */
export function usersOf(snap: IRSnapshot, ref: string): number[] {
  if (!ref.startsWith('%')) return [];
  return snap.lines.flatMap((l, i) => (l.block !== undefined && l.ref && operands(l).includes(ref) ? [i] : []));
}

const opcode = (line: IRLine): string => /^\s*(?:%\S+\s+=\s+)?([\w.$-]+)/.exec(line.text)?.[1] ?? '';
const isCall = (line: IRLine): boolean => /(^|[_.])(call|helper|invoke)/.test(opcode(line));

/** the indices (into `xs`) of a longest increasing subsequence */
function increasing(xs: number[]): Set<number> {
  const tails: number[] = [];
  const prev: number[] = [];
  xs.forEach((x, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[tails[mid]] < x) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const out = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.add(i);
  return out;
}

function finish(rows: CompareRow[], recorded: boolean, renamed: Map<string, string>): Comparison {
  const rowOfA: number[] = [];
  const rowOfB: number[] = [];
  const counts = { changed: 0, added: 0, removed: 0, moved: 0 };
  rows.forEach((r, i) => {
    if (r.a !== undefined) rowOfA[r.a] = i;
    if (r.b !== undefined) rowOfB[r.b] = i;
    if (r.kind !== 'same') counts[r.kind]++;
    if (r.moved) counts.moved++;
  });
  return { rows, recorded, rowOfA, rowOfB, renamed, counts };
}

function byText(before: IRSnapshot, after: IRSnapshot): Comparison {
  const ops = diffLines(before.lines.map(l => l.text), after.lines.map(l => l.text));
  const kind = { '=': 'same', '-': 'removed', '+': 'added' } as const;
  return finish(ops.map(o => ({ kind: kind[o.op], a: o.a, b: o.b })), false, new Map());
}

function byIdentity(before: IRSnapshot, after: IRSnapshot): Comparison | null {
  const A = before.lines;
  const B = after.lines;
  const lineOf = new Map<number, number>();
  A.forEach((l, i) => l.id !== undefined && lineOf.set(l.id, i));
  const source = B.map(l => (l.id === undefined ? undefined : [l.id, ...(l.from ?? [])].map(id => lineOf.get(id)).find(a => a !== undefined)));
  if (!source.some(a => a !== undefined)) return null;

  // One earlier value can become several. Its pair is the value itself, else the same operation, else the call that
  // does its work, else the first.
  const candidates = new Map<number, number[]>();
  source.forEach((a, b) => {
    if (a === undefined) return;
    const list = candidates.get(a);
    if (list) list.push(b);
    else candidates.set(a, [b]);
  });
  const pairOfB: (number | undefined)[] = [];
  for (const [a, list] of candidates)
    pairOfB[list.find(b => B[b].id === A[a].id) ?? list.find(b => opcode(B[b]) === opcode(A[a])) ?? list.find(b => isCall(B[b])) ?? list[0]] = a;
  // the lines that are no value: the header, the labels (by name) and the closing brace
  const label = new Map(before.blocks.map(b => [b.name, b.line]));
  for (const b of after.blocks) pairOfB[b.line] = label.get(b.name);
  pairOfB[0] = 0;
  pairOfB[B.length - 1] = A.length - 1;

  const renamed = new Map<string, string>();
  const paramOf = new Map(before.params?.map(p => [p.id, p.ref]));
  for (const p of after.params ?? []) {
    const ref = [p.id, ...(p.from ?? [])].map(id => paramOf.get(id)).find(r => r !== undefined);
    if (ref !== undefined && !renamed.has(ref)) renamed.set(ref, p.ref);
  }
  // a pass that makes the function again records no origin for its parameters; as many as before are the same ones
  if (!renamed.size && before.params?.length === after.params?.length) before.params?.forEach((p, i) => renamed.set(p.ref, after.params![i].ref));
  const pairs: { a: number; b: number }[] = [];
  B.forEach((l, b) => {
    const a = pairOfB[b];
    if (a === undefined) return;
    pairs.push({ a, b });
    if (A[a].ref?.startsWith('%') && l.ref?.startsWith('%')) renamed.set(A[a].ref, l.ref);
  });
  // an operand that has no successor equals nothing, also when its number was given to another value
  const rename = (text: string) => text.replace(REF, r => renamed.get(r) ?? `${r}?`);

  const kept = increasing(pairs.map(p => p.a));
  const inPlace = new Set([...kept].map(i => pairs[i].b));
  const blockMoved = new Set(after.blocks.filter(b => pairOfB[b.line] !== undefined && !inPlace.has(b.line)).map(b => b.name));
  const nameIn = (snap: IRSnapshot, l: IRLine) => (l.block === undefined ? undefined : snap.blocks[l.block]?.name);

  const rows: CompareRow[] = [];
  const paired = new Set(pairs.map(p => p.a));
  let nextA = 0;
  let added: CompareRow[] = [];
  const flush = (to: number) => {
    for (; nextA < to; nextA++) if (!paired.has(nextA)) rows.push({ kind: 'removed', a: nextA });
    rows.push(...added);
    added = [];
  };
  B.forEach((l, b) => {
    const a = pairOfB[b];
    if (a === undefined) return void added.push({ kind: 'added', b, ...(source[b] !== undefined ? { origin: source[b] } : {}) });
    const same = b === 0 || rename(A[a].text) === l.text;
    const row: CompareRow = { kind: same ? 'same' : 'changed', a, b };
    if (same && b > 0 && A[a].text !== l.text) row.renumbered = true;
    if (inPlace.has(b)) {
      flush(a);
      nextA = a + 1;
      rows.push(row);
      return;
    }
    const block = nameIn(after, l);
    const withBlock = l.id !== undefined && block !== undefined && blockMoved.has(block) && nameIn(before, A[a]) === block;
    if (!withBlock) row.moved = true;
    added.push(row);
  });
  flush(A.length);
  return finish(rows, true, renamed);
}

const cache = new WeakMap<IRSnapshot, WeakMap<IRSnapshot, Comparison>>();

/** `sameCompile`: the snapshots are from one compile, so their identities mean the same thing */
export function compare(before: IRSnapshot, after: IRSnapshot, sameCompile = true): Comparison {
  if (!sameCompile) return byText(before, after);
  let known = cache.get(after);
  if (!known) cache.set(after, (known = new WeakMap()));
  let result = known.get(before);
  if (!result) known.set(before, (result = byIdentity(before, after) ?? byText(before, after)));
  return result;
}

// ------------------------------------------------------------------ one value through the steps

export interface TrackStep {
  /** the step's index, and the value's line in its snapshot (absent: it is not in this one) */
  step: number;
  line?: number;
  /** what this step did to it. 'replaced': another existing or new value took its uses */
  did: 'same' | 'changed' | 'moved' | 'created' | 'replaced' | 'removed' | 'start' | 'absent';
}

/** the value that took over an erased one's uses, as its last event names it */
export function replacement(events: readonly string[] | undefined, after: IRSnapshot): number | undefined {
  const ref = events?.map(e => /: replaced by (%\S+)$/.exec(e)?.[1]).filter(Boolean).pop();
  const line = ref === undefined ? -1 : after.lines.findIndex(l => l.ref === ref);
  return line < 0 ? undefined : line;
}

/**
 * The path of the value on `line` of `snaps[at]`, one entry per snapshot. Going back, a value continues as the one it
 * was made from; going forward, as its pair or the value that replaced it.
 */
export function track(snaps: readonly { step: number; snap: IRSnapshot }[], at: number, line: number): TrackStep[] {
  const out: TrackStep[] = snaps.map(s => ({ step: s.step, did: 'absent' }));
  out[at].line = line;
  const what = (c: Comparison, r: CompareRow): TrackStep['did'] => (r.kind === 'changed' ? 'changed' : r.moved ? 'moved' : 'same');
  for (let i = at; ; i--) {
    if (!i) {
      out[0].did = 'start';
      break;
    }
    const c = compare(snaps[i - 1].snap, snaps[i].snap);
    const r = c.rows[c.rowOfB[out[i].line!]];
    const a = r.a ?? r.origin;
    if (a === undefined) {
      out[i].did = 'created';
      break;
    }
    out[i].did = r.a === undefined ? 'changed' : what(c, r);
    out[i - 1].line = a;
  }
  for (let i = at + 1; i < snaps.length; i++) {
    const c = compare(snaps[i - 1].snap, snaps[i].snap);
    const r = c.rows[c.rowOfA[out[i - 1].line!]];
    if (r.b !== undefined) {
      out[i].line = r.b;
      out[i].did = what(c, r);
      continue;
    }
    const id = snaps[i - 1].snap.lines[out[i - 1].line!].id;
    const next = c.recorded && id !== undefined ? replacement(snaps[i].snap.events?.[id], snaps[i].snap) : undefined;
    out[i].did = next === undefined ? 'removed' : 'replaced';
    if (next === undefined) break;
    out[i].line = next;
  }
  return out;
}

// ------------------------------------------------------------------ the changed parts of a line

const TOKEN = /%[\w.$-]+|"(?:[^"\\]|\\.)*"|[\w.$-]+|\s+|[^\s]/g;
export const tokens = (text: string): string[] => text.match(TOKEN) ?? [];

/** which tokens of two versions of a line differ, an operand's new number aside */
export function changedTokens(a: string[], b: string[], renamed: Map<string, string>): { a: boolean[]; b: boolean[] } {
  const A = a.map(t => (t[0] === '%' && t.length > 1 ? renamed.get(t) ?? `${t}?` : t));
  const n = A.length;
  const m = b.length;
  const len = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = A[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const matters = (t: string) => /[\w%"]/.test(t); // not a space or a comma
  const out = { a: a.map(matters), b: b.map(matters) };
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (A[i] === b[j]) out.a[i++] = out.b[j++] = false;
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return out;
}
