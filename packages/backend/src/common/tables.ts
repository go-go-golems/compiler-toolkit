// common/tables.ts — indirect tail calls through a table that never changes.
//
// A tail.call_indirect tests three things each time: the index, that the element is not null, and its signature. When
// the module cannot write a table after it is instantiated, and nobody else can, its elements are known here. A call
// then needs one test, of the index: for each signature that tail calls go through the table with, the module gets a
// table of code addresses. Where an element is null, or a function of another signature, that has the address of code
// which traps as the call would have.
//
// An index known to be small enough needs no test at all: `load8_u`, an interpreter's opcode, is below 256, so a
// table is made up to that long (`PADDED`), with the trap of an index out of range at its end.
//
// The same table gives mid's `tail.label` its address (goto.ts), and `tail.goto` then has nothing left to do but jump.

import { funcTypes, importCount, sameFuncType } from '@go-go-golems/ctk-mid';
import type { FuncType, MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';

/** what a code table has at an index: a function of the module, or the trap of a call there */
export type Entry = number | 'undefined' | 'null' | 'type';
export interface CodeTable {
  symbol: string;
  /** whether a call jumps through it, and whether a label is read from it (x86-64: two tables, addresses and offsets) */
  jumped: boolean;
  read: boolean;
  /** the elements, and then `undefined` for the indexes past them that a call reads without a test */
  entries: Entry[];
  /** the table's elements: an index from here on is out of range */
  size: number;
}
/** how a call goes through a code table: its symbol, and the size to test the index against, if it needs a test */
export type Through = { tab: string; size?: number };
/** the code that an entry other than a function has the address of */
export const trapEntry = (e: Entry): string => `__ctkw_no_${e}`;

/** the largest value an index can have, as far as its op tells */
export function mostOf(i: AnyValue): number {
  const k = (n: number): number | null => (i.args[n].kind === 'i32.const' ? (i.args[n].attrs.value as number) : null);
  if (i.kind === 'i32.load8_u') return 0xff;
  if (i.kind === 'i32.const') return i.attrs.value >>> 0;
  if (i.kind === 'i32.and') return Math.min(...[k(0), k(1)].map(c => (c === null ? Infinity : c >>> 0)));
  if (i.kind === 'i32.shr_u') return k(1) === null ? Infinity : 0xffffffff >>> (k(1)! & 31);
  return Infinity;
}

/** the longest table made for an index that then needs no test: a byte */
const PADDED = 256;

export class CodeTables {
  private readonly elements: (readonly (number | null)[] | null)[];
  private readonly types: readonly FuncType[];
  private readonly funcs: readonly FuncType[];
  private readonly imports: number;
  private readonly made = new Map<string, CodeTable | null>();

  constructor(m: WasmModule, ir: ModuleOf<MidIR>) {
    this.elements = constantTables(m, ir);
    this.types = m.types;
    this.funcs = funcTypes(m);
    this.imports = importCount(m, 'func');
  }

  /** the code table for calls through `table` with signature `sig`; null when a call must look at the table itself */
  of(table: number, sig: number): CodeTable | null {
    const key = `${table}_${sig}`;
    let t = this.made.get(key);
    if (t === undefined) {
      const all = this.elements[table], want = this.types[sig];
      const entries = all?.map((f): Entry => (f === null ? 'null' : sameFuncType(this.funcs[f], want) ? f : 'type')) ?? null;
      // an imported function has code of another module, and needs that module's context
      const own = entries?.every(e => typeof e !== 'number' || e >= this.imports);
      this.made.set(key, (t = own ? { symbol: `__ctkw_code_${key}`, jumped: false, read: false, entries: entries!, size: entries!.length } : null));
    }
    return t;
  }

  /** a call through it; `most`: the largest index there can be */
  through(table: number, sig: number, most = Infinity): Through | null {
    const t = this.of(table, sig);
    if (!t) return null;
    t.jumped = true;
    if (most >= t.entries.length && most < PADDED) while (t.entries.length <= most) t.entries.push('undefined');
    return most < t.entries.length ? { tab: t.symbol } : { tab: t.symbol, size: t.size };
  }

  /** a label read from it: the index is held to `size`, which has the trap of an index out of range */
  label(table: number, sig: number): Required<Through> | null {
    const t = this.of(table, sig);
    if (!t) return null;
    t.read = true;
    if (t.entries.length === t.size) t.entries.push('undefined');
    return { tab: t.symbol, size: t.size };
  }

  /** the tables in use, for the module's emitter */
  used(): CodeTable[] {
    return [...this.made.values()].filter((t): t is CodeTable => !!t && (t.jumped || t.read));
  }
}

/** per table, the function at each index (or null), or null for a table whose elements can change or are not known */
export function constantTables(m: WasmModule, ir: ModuleOf<MidIR>): (readonly (number | null)[] | null)[] {
  const imported = importCount(m, 'table');
  const open = new Set<number>(Array(imported).keys());
  for (const e of m.exports) if (e.kind === 'table') open.add(e.index);
  for (const f of ir.fns) for (const v of f.values())
    if (v.kind === 'table.copy') open.add(v.attrs.dst);
    else if (v.kind === 'table.set' || v.kind === 'table.grow' || v.kind === 'table.fill' || v.kind === 'table.init') open.add(v.attrs.table);
  const all = [...Array(imported).fill(null), ...m.tables.map((t, i) => (open.has(imported + i) || t.elem !== 'funcref' ? null : Array(t.limits.min).fill(null)))];
  for (const e of m.elems) {
    const t = all[e.table] as (number | null)[] | null;
    if (e.mode !== 'active' || !t) continue;
    const at = e.offset?.length === 1 && e.offset[0].op === 'i32.const' ? (e.offset[0].value as number) >>> 0 : Infinity;
    const init = e.init.map(x => (x.length !== 1 ? undefined : x[0].op === 'ref.func' ? x[0].x! : x[0].op === 'ref.null' ? null : undefined));
    // an offset or element not known here, or a segment that does not fit (instantiation traps)
    if (at + init.length > t.length || init.includes(undefined)) all[e.table] = null;
    else init.forEach((f, k) => (t[at + k] = f as number | null));
  }
  return all;
}
