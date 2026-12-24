// mid.ts — the rows IR to Mid. Every function becomes a function, and `main` becomes `step(fuel)`, which runs until
// the query is finished, until it has read `fuel` rows, or until nothing can go on without an answer.
//
// A condition is kept as two bits, "it is true" and "it is false", and NULL is neither. Then AND, OR and NOT are one
// or two instructions each, a comparison with NULL needs no test because NaN compares as false, and a branch looks at
// the first bit only. The second bit is dead code wherever nobody asks for it.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue as V, Block } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram, MidType } from '@go-go-golems/ctk-mid';
import { define, midType } from './code.ts';
import type { Code, X } from './code.ts';
import {
  AFTER, CALL, ENTRY, FINISHED, KEPT, KINDS, LINE, LIST, MORE, PASSED, ROW, SEAT, SITE, TABLE, TURN, TURNS, WAITING, WAITS, holds, isNumber, place, record, took,
} from './layout.ts';
import type { Fields, Placement, Storage } from './layout.ts';
import type { Agg, SqlType, Value } from './model.ts';
import { placeOf, typeOf } from './rows.ts';
import type { Groups, List, RowType, RowsFn, RowsModule, SeatRows, Source, TableRows } from './rows.ts';
import { Runtime } from './runtime.ts';
import type { Pair } from './runtime.ts';

/** Where a list is, and what its rows look like. */
export interface ListPlace {
  readonly id: string;
  readonly words: number;
  readonly ledger: boolean;
  readonly size: number;
  readonly fields: readonly { readonly id: string; readonly type: RowType; readonly at: number }[];
}
/** A function of `scalar.ts` that the program calls because it works on texts. */
export interface TextFunction {
  readonly name: string;
  readonly what: string;
  readonly args: readonly RowType[];
  readonly gives: SqlType;
}
export interface Compiled {
  readonly program: MidProgram;
  readonly placement: Placement;
  readonly runtime: Runtime;
  /** `table.column`, in the order of their addresses */
  readonly columns: readonly string[];
  readonly literals: readonly string[];
  readonly result: ListPlace;
  readonly lists: readonly ListPlace[];
  readonly names: readonly string[];
  /** the slow functions, by the number that a call has */
  readonly slow: readonly { readonly name: string; readonly args: readonly RowType[]; readonly gives: SqlType }[];
  readonly texts: readonly TextFunction[];
  /** by loop, counted as in H.step: the words of the seats that end it, and how many there are, if its rows ask first */
  readonly limits: ReadonlyMap<number, { readonly seat: number; readonly count: number }>;
  /** the functions a line can go on with, by the number it has in the line */
  readonly sites: readonly { readonly name: string; readonly stop: string; readonly what?: string }[];
}

interface Truth { readonly yes: V; readonly no: V }
type Val = V | Truth;
const isTruth = (x: Val): x is Truth => 'yes' in x;

const HOST = new Set(['||', 'like', 'lower', 'upper', 'trim', 'instr', 'substr', 'replace', 'round', 'integer to text', 'real to text', 'text to integer', 'text to real']);
const LARGEST = Number.MAX_SAFE_INTEGER;
/** What a group keeps for an aggregate: a count; a sum and how many; where its texts are; the best so far. */
const stateOf = (a: Agg): RowType[] => (a.fn === 'count' || a.fn === 'group_concat' ? ['row'] : a.fn === 'sum' || a.fn === 'avg' ? ['real', 'row'] : [a.type]);

export function toMid(m: RowsModule, storage: Storage): Compiled {
  const fns = m.fns as readonly RowsFn[], all = fns.flatMap(f => f.values() as V[]), main = m.fn('main');
  const p = mid.program({ mems: [{ limits: { min: 1, max: 65535 } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] });

  // ---- what the program reads, and the functions it cannot do without the host
  const unique = <T>(xs: readonly T[]) => [...new Set(xs)];
  const columns = unique(all.filter(v => v.kind === 'get' && v.attrs.on.kind === 'table').map(v => `${v.attrs.on.table.name}.${v.attrs.at}`));
  const groupsOf = unique(all.map(v => v.attrs.on as Source).filter((s): s is Groups => s?.kind === 'groups'));
  const literals = unique([
    ...all.filter(v => v.kind === 'const' && typeof v.attrs.value === 'string').map(v => v.attrs.value as string),
    ...groupsOf.flatMap(g => g.aggs.flatMap(a => (a.fn === 'group_concat' ? [a.between!] : []))),
  ]);
  const placement = place(storage, columns, literals);
  const texts = new Map<string, TextFunction>();
  for (const v of all) {
    if (v.kind !== 'calc' || !HOST.has(v.attrs.what)) continue;
    const name = `${v.attrs.what}/${v.args.length}`;
    if (texts.has(name)) continue;
    texts.set(name, { name, what: v.attrs.what, args: v.args.map(typeOf), gives: v.attrs.type });
    p.importFunction('text', name, v.args.map((x: V) => midType(typeOf(x))), [midType(v.attrs.type)]);
  }
  if (literals.length && groupsOf.some(g => g.aggs.some(a => a.fn === 'group_concat'))) p.importFunction('text', 'join', ['i32', 'i32'], ['i32']);

  const rt = new Runtime(p, placement.header), { h } = rt;
  const slow: { name: string; args: RowType[]; gives: SqlType }[] = [], limits = new Map<number, { seat: number; count: number }>();

  // ---- where the program's objects are
  const memo = <K extends { id: string }, T>(make: (k: K) => T) => {
    const known = new Map<string, T>();
    return (k: K): T => { if (!known.has(k.id)) known.set(k.id, make(k)); return known.get(k.id)!; };
  };
  const lists: ListPlace[] = [];
  const listOf = memo((l: List): ListPlace => {
    const slots = l.slots && record(l.slots, LINE.end), own = record(l.fields.map(f => f.type), ROW);
    lists.push({
      id: l.id, words: rt.words(LIST.end, l.id, LIST), ledger: !!l.slots, size: slots ? slots.size : own.size,
      fields: l.fields.map((f, i) => ({ ...f, at: slots ? slots.at[l.at!.get(f.id)!] : own.at[i] })),
    });
    return lists[lists.length - 1];
  });
  const slotsOf = memo((l: List): Fields => record(l.slots!, LINE.end));
  const groupOf = memo((g: Groups) => {
    const types = [...g.keys.map(k => k.type), ...g.aggs.flatMap(stateOf)], fields = record(types, ENTRY.end);
    let n = g.keys.length;
    return { words: rt.words(TABLE.end, g.id, TABLE), fields, aggs: g.aggs.map(a => stateOf(a).map(() => fields.at[n++])) };
  });
  const group = (c: Code, g: Groups, keys: readonly Pair[]): V => {
    const { words, fields, aggs } = groupOf(g);
    return rt.entry(c, `${g.id}_find`, words, fields, keys, (c, e) => g.aggs.forEach((a, i) => {
      if ((a.fn === 'min' || a.fn === 'max') && isNumber(a.type)) c.store(e, NaN, aggs[i][0], 'f64');
    }));
  };

  /** Seats: how many are used up, or a record with everything SEAT has if rows wait for one. */
  let kinds = 0;
  const seatOf = memo((s: SeatRows) => {
    if (!s.waits) return { at: rt.words(4, `${s.id}.taken`), flags: [0, 0], kind: -1 };
    if (s.keys.length) {
      const { at, size } = record(s.keys.map(k => k.type), ENTRY.end);
      return { at: rt.words(TABLE.end, s.id, TABLE), work: rt.words(4, `${s.id}.free`), fields: { at, size: size + SEAT.end }, seat: size, flags: [0, 0], kind: -1 };
    }
    return { at: rt.words(SEAT.end, s.id, SEAT), work: rt.words(4, `${s.id}.free`), ...numbered() };
  });
  function numbered() {
    if (kinds === KINDS) throw new RangeError(`more than ${KINDS} limits over slow functions are not supported`);
    return { kind: kinds, flags: [holds(kinds), took(kinds++)] };
  }
  /** a limit that counts rows after they asked gets a flag too, so that rows that have passed are not ended with the rest */
  const passFlag = memo((_: SeatRows) => numbered().flags[1]);
  const seat = (c: Code, s: SeatRows, keys: readonly Pair[]): X => {
    const o = seatOf(s);
    return s.keys.length ? c.add(rt.entry(c, `${s.id}_find`, o.at, o.fields!, keys), o.seat!) : o.at;
  };
  const room = (c: Code, s: SeatRows, ahead = h.most): X => (s.keys.length ? s.count : c.add(c.get(ahead), Math.min(s.count, 0x7fffffff)));

  const turns = Math.max(0, ...all.filter(v => v.kind === 'wait').map(v => v.attrs.nth));
  if (turns > TURNS / TURN) throw new RangeError(`more than ${TURNS / TURN} limits and distincts over slow functions are not supported`);
  for (let i = 1; i <= turns; i++) rt.turns.push(rt.words(4, `turn${i}`));

  // ---- the functions
  const isPiece = (f: RowsFn) => f.meta.params[0] === 'line';
  const nearOf = memo((s: SeatRows) => { const keys = record(s.keys.map(k => k.type), 8); return { at: rt.words(keys.size, `${s.id}.passed`), keys }; });
  const pieces = fns.filter(f => isPiece(f) && f.meta.after.stop !== 'out'), site = new Map(pieces.map((f, i) => [f.name, i + 1]));
  /** by the function that goes on with a seat: the one for a row that gets none, if it has to do something */
  const outs = new Map(all.filter(v => v.kind === 'stand' && v.attrs.out).map(v => [v.attrs.then as string, v.attrs.out as string]));
  if (pieces.length > 0xfff) throw new RangeError('the query has too many places where a row can wait');
  const loops = new Set((main.values('each') as V[]).map(v => v.attrs.run as string));
  /** by function: whether the row it was called for may have asked already */
  const underPiece = new Set(pieces.flatMap(f => (f.values('each') as V[]).map(v => v.attrs.run as string)));
  const results = (f: RowsFn): MidType[] => ((f.values('ret') as V[]).some(v => v.args.length) ? ['i32'] : []);
  for (const f of fns) if (f !== main) p.declare(f.name, f.meta.params.map(midType), results(f));
  p.declare('resume', ['i32'], []);
  if (outs.size) p.declare('shut', ['i32'], []);
  for (const f of fns) if (f !== main) define(p, f.name, f.meta.params.map(midType), results(f), (c, ...args) => translate(c, f, args));
  /** Calls the function that belongs to a line's site. */
  const bySite = (c: Code, line: V, at: ReadonlyMap<number, string>, otherwise: () => void) => {
    const arms = [...at].map(([i, name]) => ({ i, name, label: c.label(name) })), none = c.label('others');
    c.b.switch(c.and(c.load(line, LINE.state), SITE), arms.map(({ i, label }) => [i, label.block.to()]), none.block.to());
    c.vars.edgesOut();
    for (const { name, label } of arms) {
      c.bind(label);
      c.call(name, line);
      c.ret();
    }
    c.bind(none);
    otherwise();
  };
  define(p, 'resume', ['i32'], [], (c, line) => bySite(c, line, new Map([...site].map(([name, i]) => [i, name])), () => c.b.unreachable()));
  if (outs.size) define(p, 'shut', ['i32'], [], (c, line) => bySite(c, line, new Map([...outs].map(([then, out]) => [site.get(then)!, out])), () => rt.close(c, line)));
  defineMain();
  rt.forEngine();
  define(p, 'reserve', ['i32'], ['i32'], (c, bytes) => c.ret(rt.alloc(c, bytes)));
  for (const name of ['step', 'reserve']) p.exportFunction(name, p.index(name));
  const program = p.finish();
  return {
    program, placement, runtime: rt, columns, literals, slow, limits, texts: [...texts.values()],
    result: listOf(m.meta.result as List), lists, names: m.meta.names as string[],
    sites: [{ name: '', stop: '' }, ...pieces.map(f => ({ name: f.name, ...(f.meta.after as { stop: string; what?: string }) }))],
  };

  /** One function of the rows IR. */
  function translate(c: Code, f: RowsFn, args: readonly V[]): void {
    const vals = new Map<V, Val>(), labels = new Map<Block<any>, Label>(), { rpo } = tk.std.depthFirst<any>(f as any);
    const line = isPiece(f) ? args[0] : null;

    // ---- values
    const bit = (x: boolean) => c.value(Number(x), 'i32');
    /** a value as it is kept in memory and handed to functions */
    const word = (x: Val): V => (isTruth(x) ? c.sub(x.yes, c.not(c.or(x.yes, x.no))) : x);
    const read = (type: RowType, x: V): Val => (type === 'boolean' ? { yes: c.eq(x, 1), no: c.not(x) } : x);
    const get = (v: V): Val => vals.get(v)!;
    const plain = (v: V): V => word(get(v));
    const pair = (v: V): Pair => [typeOf(v), plain(v)];
    const truth = (v: V): Truth => get(v) as Truth;
    const nothing = (type: RowType): number => (isNumber(type) ? NaN : type === 'boolean' ? -1 : 0);
    const isSome = (type: RowType, x: Val): V => (isTruth(x) ? c.or(x.yes, x.no) : isNumber(type) ? c.op('f64.eq', x, x) : c.ne(x, 0));
    const known = (type: RowType, value: Value): Val =>
      type === 'boolean' ? { yes: bit(value === true), no: bit(value === false) }
        : value === null ? c.value(nothing(type), midType(type))
          : typeof value === 'string' ? c.value(placement.literals.get(value)!, 'i32') : c.value(value as number, 'f64');
    /** An INTEGER is a double without a fraction, and exact up to 2^53. NULL passes. */
    const whole = (x: V): V => {
      c.if(c.op('f64.gt', c.op('f64.abs', x), LARGEST), () => rt.fail(c, 1));
      return x;
    };
    /** a field of a record. There may be no record: the row of a LEFT JOIN without a match. */
    const field = (type: RowType, row: V, at: number, sure: boolean): Val => {
      const x = c.load(row, at, midType(type));
      return read(type, sure ? x : c.select(row, x, nothing(type), midType(type)));
    };

    function calc(v: V): Val {
      const { what, type } = v.attrs as { what: string; type: SqlType }, xs = v.args as V[], of = xs.length ? typeOf(xs[0]) : type;
      const host = () => read(type, c.call(`${what}/${xs.length}`, ...xs.map(plain)));
      if (HOST.has(what)) return host();
      const int = (x: V) => (type === 'integer' ? whole(x) : x);
      /** two values that are both there and equal, and two that are both there and differ */
      const equal = (): Truth => {
        const [x, y] = xs.map(plain);
        // "not equal" is true for NaN, so it takes two comparisons to say that two numbers are there and differ
        if (isNumber(of)) return { yes: c.op('f64.eq', x, y), no: c.or(c.op('f64.lt', x, y), c.op('f64.gt', x, y)) };
        const both = c.and(isSome(of, get(xs[0])), isSome(of, get(xs[1])));
        return { yes: c.and(c.eq(x, y), both), no: c.and(c.ne(x, y), both) };
      };
      const ordered = (test: string, opposite: string): Truth => {
        const [x, y] = xs.map(plain);
        if (isNumber(of)) return { yes: c.op(`f64.${test}`, x, y), no: c.op(`f64.${opposite}`, x, y) };
        const both = c.and(c.ne(x, 0), c.ne(y, 0)), o = rt.compareText(c, x, y);
        return { yes: c.and(c.op(`i32.${test}_s`, o, 0), both), no: c.and(c.op(`i32.${opposite}_s`, o, 0), both) };
      };
      switch (what) {
        case '+': return int(c.op('f64.add', plain(xs[0]), plain(xs[1])));
        case '-': return int(c.op('f64.sub', plain(xs[0]), plain(xs[1])));
        case '*': return int(c.op('f64.mul', plain(xs[0]), plain(xs[1])));
        case '/': {
          const [x, y] = xs.map(plain), q = c.op('f64.div', x, y);
          return c.select(c.op('f64.eq', y, 0), NaN, type === 'integer' ? c.op('f64.trunc', q) : q, 'f64');
        }
        case '%': {
          const [x, y] = xs.map(plain), wide = (z: V) => c.op('i64.trunc_sat_f64_s', z);
          const some = c.and(c.op('f64.eq', x, x), c.or(c.op('f64.lt', y, 0), c.op('f64.gt', y, 0)));
          const rest = c.b['i64.rem_s'](wide(x), c.b.select(wide(y), c.b['i64.const'](1n), some));
          return c.select(some, c.op('f64.convert_i64_s', rest), NaN, 'f64');
        }
        case 'neg': return c.op('f64.neg', plain(xs[0]));
        case 'abs': return c.op('f64.abs', plain(xs[0]));
        case 'integer to real': return plain(xs[0]);
        case 'real to integer': return whole(c.op('f64.trunc', plain(xs[0])));
        case 'length': return c.select(plain(xs[0]), rt.textLength(c, plain(xs[0])), NaN, 'f64');
        case '=': return equal();
        case '<>': { const { yes, no } = equal(); return { yes: no, no: yes }; }
        case '<': return ordered('lt', 'ge');
        case '<=': return ordered('le', 'gt');
        case '>': return ordered('gt', 'le');
        case '>=': return ordered('ge', 'lt');
        case 'and': return { yes: xs.map(x => truth(x).yes).reduce(c.and), no: xs.map(x => truth(x).no).reduce(c.or) };
        case 'or': return { yes: xs.map(x => truth(x).yes).reduce(c.or), no: xs.map(x => truth(x).no).reduce(c.and) };
        case 'not': return { yes: truth(xs[0]).no, no: truth(xs[0]).yes };
        case 'is null': { const some = isSome(of, get(xs[0])); return { yes: c.not(some), no: some }; }
        case 'coalesce': return xs.slice(0, -1).reduceRight((rest, x) => choose(isSome(type, get(x)), get(x), rest, type), get(xs[xs.length - 1]));
        case 'case': {
          let rest = get(xs[xs.length - 1]);
          for (let i = xs.length - 3; i >= 0; i -= 2) rest = choose(truth(xs[i]).yes, get(xs[i + 1]), rest, type);
          return rest;
        }
      }
      throw new Error(`mid: no case for ${what}`);
    }
    const choose = (test: V, x: Val, y: Val, type: RowType): Val =>
      isTruth(x) && isTruth(y) ? { yes: c.select(test, x.yes, y.yes), no: c.select(test, x.no, y.no) } : c.select(test, x as V, y as V, midType(type));

    // ---- rows and groups
    const sure = (row: V) => row.kind === 'param' && loops.has(f.name);
    function column(v: V): Val {
      const { on, at, type } = v.attrs as { on: Source; at: string; type: RowType }, [r] = v.args as V[], row = plain(r);
      if (on.kind === 'table') return read(type, c.load(c.shl(row, isNumber(type) ? 3 : 2), placement.columns.get(`${on.table.name}.${at}`)!, midType(type)));
      if (on.kind === 'list') return field(type, row, listOf(on).fields.find(x => x.id === at)!.at, sure(r));
      const { fields, aggs } = groupOf(on), key = on.keys.findIndex(k => k.id === at);
      if (key >= 0) return field(type, row, fields.at[key], sure(r));
      const i = on.aggs.findIndex(a => a.id === at), [first, count] = aggs[i], a = on.aggs[i];
      const x = a.fn === 'count' ? c.op('f64.convert_i32_u', c.load(row, first))
        : a.fn === 'sum' ? c.select(c.load(row, count), c.load(row, first, 'f64'), NaN, 'f64')
          : a.fn === 'avg' ? c.op('f64.div', c.load(row, first, 'f64'), c.op('f64.convert_i32_u', c.load(row, count))) // 0 / 0 is NaN, which is NULL
            : a.fn === 'group_concat' ? rt.joined(c, row, first, placement.literals.get(a.between!)!)
              : c.load(row, first, midType(type));
      return sure(r) ? x : c.select(row, x, nothing(type), midType(type));
    }
    function update(v: V): void {
      const on = v.attrs.on as Groups, a = on.aggs[v.attrs.agg], [first, second] = groupOf(on).aggs[v.attrs.agg], g = plain(v.args[0]), x = v.args[1] as V | undefined;
      if (a.fn === 'count') return c.bump(g, x ? isSome(typeOf(x), get(x)) : 1, first);
      const type = typeOf(x!), given = plain(x!), some = isSome(type, get(x!)), old = c.load(g, first, midType(a.fn === 'group_concat' ? 'text' : a.fn === 'min' || a.fn === 'max' ? type : 'real'));
      if (a.fn === 'sum' || a.fn === 'avg') {
        const sum = c.op('f64.add', old, c.select(some, given, 0, 'f64'));
        c.store(g, a.type === 'integer' ? whole(sum) : sum, first, 'f64');
        c.bump(g, some, second);
      } else if (a.fn === 'group_concat') c.if(some, () => rt.addText(c, g, first, given));
      else if (type === 'text') {
        const better = () => { const o = rt.compareText(c, given, old); return a.fn === 'min' ? c.op('i32.lt_s', o, 0) : c.op('i32.gt_s', o, 0); };
        c.if(some, () => c.if(c.not(old), () => c.store(g, given, first), () => c.if(better(), () => c.store(g, given, first))));
      } else c.store(g, c.select(c.or(c.op(a.fn === 'min' ? 'f64.lt' : 'f64.gt', given, old), c.op('f64.ne', old, old)), given, old, 'f64'), first, 'f64');
    }
    /** Is the row among the first `count`, or equal to the last of them? */
    function near(v: V): Truth {
      const on = v.attrs.on as SeatRows, last = nearOf(on), keys = (v.args as V[]).map(pair), n = c.get(last.at);
      const yes = c.or(c.lt(n, on.count), keys.map(([t, x], i) => rt.same(c, t, c.get(last.at + last.keys.at[i], midType(t)), x)).reduce(c.and));
      c.if(yes, () => {
        c.set(last.at, c.add(n, 1));
        keys.forEach(([t, x], i) => c.set(last.at + last.keys.at[i], x, midType(t)));
      }, () => c.set(h.full, 1));
      return { yes, no: c.not(yes) };
    }
    /** The rows of a list for one row of another: those with its key, or all. */
    function matches(v: V): void {
      const a = v.attrs as { on: List; run: string; keys: number; left?: boolean; where?: string }, xs = v.args as V[];
      const keys = xs.slice(0, a.keys).map(pair), rest = xs.slice(a.keys).map(plain), some = c.let('i32', 0);
      const visit = (row: V) => {
        const go = () => {
          if (a.left) some.v = 1;
          c.call(a.run, ...rest, row);
        };
        if (a.where) c.if(c.call(a.where, ...rest, row), go);
        else go();
      };
      const l = listOf(a.on);
      if (a.keys) rt.matches(c, l.words, keys, keysOf(a.on), visit);
      else rt.rows(c, l.words, l.ledger, visit);
      if (a.left) c.if(c.not(some.v), () => c.call(a.run, ...rest, 0));
    }
    /** A limit or distinct has let a row through. */
    function take(v: V): void {
      const on = v.attrs.on as SeatRows, { at, flags } = seatOf(on);
      if (on.waits) {
        if (on.keys.length) return void rt.take(c, seat(c, on, (v.args as V[]).map(pair)), on.count);
        rt.flag(c, line!, flags[1], flags[0]);
        return c.if(rt.take(c, at, on.count), () => rt.full(c, flags[1]));
      }
      // rows that come later have asked already, if this row had to wait for its turn
      const passed = line ? passFlag(on) : 0;
      if (line) rt.flag(c, line, passed);
      c.set(at, c.add(c.get(at), 1));
      c.if(c.ge(c.get(at), on.count), () => (line || underPiece.has(f.name) ? rt.full(c, passed) : c.set(h.full, 1)));
    }

    // ---- one operation after the other
    function emit(v: V): void {
      const a = v.attrs, xs = v.args as V[], give = (x: Val) => void vals.set(v, x);
      switch (v.kind) {
        case 'const': return give(known(a.type, a.value));
        case 'get': return give(column(v));
        case 'calc': return give(calc(v));
        case 'find': return give(rt.find(c, `${a.on.id}_find`, listOf(a.on).words, xs.map(pair), keysOf(a.on)));
        case 'add': {
          const l = listOf(a.on), row = rt.alloc(c, l.size);
          xs.forEach((x, i) => c.store(row, plain(x), l.fields[i].at, midType(l.fields[i].type)));
          return rt.append(c, l.words, row);
        }
        case 'group': return give(group(c, a.on, xs.map(pair)));
        case 'update': return update(v);
        case 'fresh': {
          const count = groupOf(a.on).words + TABLE.count, before = c.get(count);
          group(c, a.on, xs.map(pair));
          const yes = c.ne(c.get(count), before);
          return give({ yes, no: c.not(yes) });
        }
        case 'near': return give(near(v));
        case 'past': {
          const { at } = seatOf(a.on), n = c.get(at), yes = c.ge(n, a.count);
          c.set(at, c.add(n, 1));
          return give({ yes, no: c.not(yes) });
        }
        case 'take': return take(v);
        case 'leave': {
          const on = a.on as SeatRows;
          if (seatOf(on).flags[0]) rt.flag(c, line!, 0, seatOf(on).flags[0]);
          return rt.leave(c, seat(c, on, xs.map(pair)), seatOf(on).work!, room(c, on));
        }
        case 'each': return matches(v);
        case 'line': return give(rt.line(c, listOf(a.on).words, slotsOf(a.on).size));
        case 'save': return c.store(plain(xs[0]), plain(xs[1]), slotsOf(f.meta.ledger).at[a.slot], midType(typeOf(xs[1])));
        case 'load': return give(read(a.type, c.load(plain(xs[0]), slotsOf(f.meta.ledger).at[a.slot], midType(a.type))));
        case 'answer': return give(read(a.type, c.load(c.load(plain(xs[0]), LINE.call), CALL.value, midType(a.type))));
        case 'request': {
          const [l, ...given] = xs;
          rt.goOn(c, plain(l), site.get(a.then)!);
          return rt.wantAnswer(c, plain(l), callOf(c, a.what, given.map(pair), a.type));
        }
        case 'stand': {
          const [l, ...keys] = xs, on = a.on as SeatRows, s = seatOf(on);
          rt.goOn(c, plain(l), site.get(a.then)!);
          return rt.stand(c, plain(l), seat(c, on, keys.map(pair)), s.work!, on.count, room(c, on));
        }
        case 'wait': return rt.goOn(c, plain(xs[0]), site.get(a.then)!, WAITS);
        case 'confirm': // without looking ahead there are never more rows with a seat than seats
          return c.if(c.get(h.most), () => {
            rt.goOn(c, plain(xs[0]), site.get(a.then)!, PASSED);
            c.set(h.passed, c.add(c.get(h.passed), 1));
            c.set(h.check, 1);
          }, () => c.call(a.then, plain(xs[0])));
        case 'keep': return rt.close(c, plain(xs[0]), true);
        case 'close': return rt.close(c, plain(xs[0]));
        case 'ret': return xs.length ? c.ret(truth(xs[0]).yes) : c.ret();
        case 'jump': return c.goto(labels.get(v.edges[0].block)!, ...v.edges[0].args.map(plain));
        case 'br': case 'seat': {
          const [yes, no] = v.edges.map((e: { block: Block<any> }) => labels.get(e.block)!), [x] = v.own as V[];
          return c.branch(v.kind === 'seat' ? c.lt(c.get(seatOf(a.on).at), Math.min(a.on.count, 0x7fffffff)) : isTruth(get(x)) ? truth(x).yes : plain(x), yes, no);
        }
      }
      throw new Error(`mid: no case for ${v.kind}`);
    }

    for (const b of rpo) if (b !== (f.entry as unknown)) labels.set(b, c.label(b.name, (b.params as V[]).map(x => midType(typeOf(x)))));
    (f.params as V[]).forEach((x, i) => vals.set(x, read(typeOf(x), args[i])));
    for (const b of rpo) {
      const l = labels.get(b);
      if (l) c.bind(l).forEach((x, i) => vals.set(b.params[i], read(typeOf(b.params[i]), x)));
      for (const v of b.values() as V[]) {
        if (v.kind === 'arg') continue;
        c.b.loc(placeOf(v));
        emit(v);
      }
    }
  }

  /** The key of a list's row, for its index or its sort. */
  function keysOf(l: List): (c: Code, row: V) => Pair[] {
    const keys = listOf(l).fields.slice(0, l.keys);
    return (c, row) => keys.map((k): Pair => [k.type, c.load(row, k.at, midType(k.type))]);
  }
  /** The record of a call, by its function and arguments. */
  function callOf(c: Code, name: string, args: readonly Pair[], gives: SqlType): V {
    let n = slow.findIndex(s => s.name === name);
    if (n < 0) n = slow.push({ name, args: args.map(a => a[0]), gives }) - 1;
    const fields = record(args.map(a => a[0]), CALL.args);
    return rt.entry(c, `call_${name}`, h.calls, fields, args, (c, e) => c.store(e, n, CALL.fn), n);
  }

  // ---------------------------------------------------------------- main
  function defineMain(): void {
    const steps = (main.values() as V[]).filter(v => v.kind !== 'ret'), eachs = steps.filter(v => v.kind === 'each');
    define(p, 'step', ['i32'], ['i32'], (c, given) => {
      const fuel = c.let('i32', given), start = c.label('start', [], true), end = c.label('finished', [], true);
      const runs = eachs.map(v => c.label(v.attrs.run, [], true));
      c.b.switch(c.get(h.step), [[0, start.block.to()], ...runs.map((l, i) => [i + 1, l.block.to()] as [number, any])], end.block.to());
      c.vars.edgesOut();
      c.bind(start);
      c.seal(start);
      for (const v of steps) {
        c.b.loc(placeOf(v));
        const { on } = v.attrs;
        if (v.kind === 'open') { if (!on.keys.length) group(c, on, []); }
        else if (v.kind === 'index') rt.index(c, `${on.id}_index`, listOf(on).words, listOf(on).ledger, keysOf(on));
        else if (v.kind === 'sort') rt.sort(c, `${on.id}_sort`, listOf(on).words, listOf(on).ledger, keysOf(on), v.attrs.desc);
        else loop(c, v, eachs.indexOf(v), runs[eachs.indexOf(v)], fuel);
      }
      c.set(h.step, eachs.length + 1);
      c.goto(end);
      c.bind(end);
      c.seal(end);
      c.ret(c.value(FINISHED, 'i32'));
    });
  }
  function loop(c: Code, v: V, i: number, run: Label, fuel: { v: X }): void {
    const { on, run: name, until = [], guess } = v.attrs as { on?: TableRows | List | Groups; run: string; until?: readonly SeatRows[]; guess?: boolean };
    const list = on?.kind === 'list' ? listOf(on) : null, count = !on ? 1 : on.kind === 'table' ? on.table.rows : 0;
    const reached = reach(name), stops = reached.flatMap(f => f.values() as V[]), ledger = reached.find(f => f.meta.ledger)?.meta.ledger as List | undefined;
    const first = (): X => (list ? c.get(list.words + LIST.first) : on?.kind === 'groups' ? c.get(groupOf(on).words + TABLE.first) : 1);
    const isRow = (at: V): V => (count || on?.kind === 'table' ? c.ge(count, at) : c.ne(at, 0));
    /** the row after this one */
    const next = (at: V): V => (count || on?.kind === 'table' ? c.add(at, 1) : c.load(at, list ? AFTER : ENTRY.after));
    const pull = (at: V) => {
      const go = () => c.call(name, ...(on ? [at] : []));
      if (list?.ledger) c.if(c.and(c.load(at, LINE.state), KEPT), go);
      else go();
    };
    const more = () => c.ret(c.value(MORE, 'i32'));

    c.set(h.step, i + 1);
    c.set(h.at, first());
    c.set(h.full, 0);
    if (ledger) {
      for (const word of [h.ready, h.open, h.check, h.out, h.most, h.passed, ...rt.turns]) c.set(word, 0);
      c.set(h.ledger, listOf(ledger).words);
    }
    c.goto(run);
    c.bind(run);
    c.seal(run);
    if (!ledger) {
      // no row waits: nothing but the position has to be remembered
      const at = c.let('i32', c.get(h.at)), had = c.let('i32', 0);
      const note = () => {
        c.set(h.at, at.v);
        c.set(h.rows, c.add(c.get(h.rows), had.v));
      };
      c.loop(leave => {
        leave(c.not(isRow(at.v)));
        if (until.length) leave(c.get(h.full));
        c.if(c.not(fuel.v as V), () => {
          note();
          more();
        });
        const row = at.v;
        pull(row);
        at.v = next(row);
        had.v = c.add(had.v, 1);
        fuel.v = c.sub(fuel.v, 1);
      });
      note();
      return;
    }
    const kinds = [...new Map(stops.filter(s => s.kind === 'stand').map(s => [s.attrs.on.id, s.attrs.on as SeatRows])).values()];
    for (const s of kinds) if (!s.keys.length) limits.set(i + 1, { seat: seatOf(s).at, count: s.count });
    const settle = `${name}'s next`;
    define(p, settle, [], ['i32'], c => {
      const did = (x: V) => c.if(x, () => c.ret(c.value(1, 'i32')));
      did(rt.ready(c));
      for (const s of kinds) did(rt.grant(c, `${s.id}_grant`, seatOf(s).work!, c => room(c, s), seatOf(s).flags[0]));
      for (let nth = 1; nth <= Math.max(0, ...stops.filter(s => s.kind === 'wait').map(s => s.attrs.nth)); nth++) did(rt.turn(c, nth));
      for (const s of stops.filter(s => s.kind === 'confirm')) did(rt.sure(c, seatOf(s.attrs.on).kind, Math.min(s.attrs.on.count, 0x7fffffff), site.get(s.attrs.then)!));
      c.set(h.check, 0);
      c.ret(c.value(0, 'i32'));
    });
    // How far to look ahead can have changed since the program was here. If it is farther now, there are more seats. If it
    // is less, that holds for new rows only: a row that stands before others with a seat has to get one like them.
    c.set(h.most, c.select(c.lt(c.get(h.most), c.get(h.ahead)), c.get(h.ahead), c.get(h.most)));
    for (const s of kinds) if (!s.keys.length) rt.offer(c, seatOf(s).at, seatOf(s).work!, room(c, s));
    c.loop(leave => {
      c.while(() => c.call(settle), () => {});
      const at = c.get(h.at), left = c.and(isRow(at), c.not(c.get(h.full)));
      // a new row, if it can ask right away
      const free = kinds.filter(s => !s.keys.length).map(s => {
        const o = seatOf(s).at;
        return c.and(c.lt(c.add(c.get(o + SEAT.taken), c.get(o + SEAT.live)), room(c, s, h.ahead)), c.not(c.get(o + SEAT.queue)));
      });
      const may = guess ? c.lt(c.get(h.open), c.add(c.get(h.ahead), 1)) : c.lt(c.get(h.unanswered), c.get(h.window));
      c.if([left, may, ...free].reduce(c.and), () => {
        c.if(c.not(fuel.v as V), more);
        fuel.v = c.sub(fuel.v, 1);
        c.set(h.at, next(at));
        c.set(h.rows, c.add(c.get(h.rows), 1));
        pull(at);
      }, () => {
        c.if(c.or(left, c.get(h.open)), () => c.ret(c.value(WAITING, 'i32')));
        leave();
      });
    });
  }
  /** The functions a loop can get to: its own, those that go on for it, and those for the matches of its rows. */
  function reach(name: string, seen = new Set<string>()): RowsFn[] {
    if (seen.has(name)) return [];
    seen.add(name);
    const f = m.fn(name) as RowsFn;
    return [f, ...(f.values() as V[]).flatMap(v => [v.attrs.then, v.kind === 'each' ? v.attrs.run : undefined].flatMap(n => (n ? reach(n, seen) : [])))];
  }
}
