// code.ts — functions of a task-specific IR as code in memory, for an interpreter to run.
//
// A meaning says what an op computes, not where its arguments come from. `machineOf` adds that: every op with a meaning
// becomes an instruction that names registers, and carries its attributes as constants. A few instructions of our own
// move values, jump and return. Each instruction has two layouts, both made from its list of fields:
//
//   packed   a byte for the opcode and for each register, then each constant and target as a word. Targets are relative.
//            This is what `assemble` writes, what is stored, and what an interpreter that decodes at every step reads.
//   ahead    every field as a word, a register as the offset of its slot, a target as an address. A loader makes it
//            from the packed code once (`decode` in machine.ts).

import type { AnyValue, Block, Fn, IR, Op } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { computing, endOf, entering, typesOf } from './flow.ts';
import type { Way } from './flow.ts';
import type { MeansFields } from './means.ts';
import { meaningOf, takesAt } from './means.ts';
import type { ValType } from './words.ts';

type B = Block<any>;
type V = AnyValue;

/** `to`: the register the result goes to; `from`: one that is read; `attr`: a constant; `target`: where control goes */
export type Role = 'to' | 'from' | 'attr' | 'target';
export interface Field {
  role: Role;
  /** an attribute's name */
  name: string;
  type: ValType;
  /** where it is in the packed instruction, and in the one decoded ahead */
  packed: number;
  ahead: number;
}
/** an instruction of the machine */
export interface Form {
  name: string;
  number: number;
  /** the op it computes; none for the machine's own */
  op?: Op;
  /** the argument a fused branch or an immediate form takes elsewhere: see `machineOf` */
  constant?: number;
  branch?: boolean;
  fields: Field[];
  packed: number;
  ahead: number;
}
export interface Machine {
  ir: IR<any>;
  forms: Form[];
  /** bytes per register: 8 when an op takes or gives a 64-bit value */
  slot: 4 | 8;
  form(name: string): Form;
  has(name: string): boolean;
}
export interface MachineOptions {
  /** the ops to make instructions of; default: every op with a meaning */
  ops?: readonly string[];
  /** a second form of each op with two i32 arguments, whose second argument is a constant in the instruction */
  immediates?: boolean;
  /** a second form of each op with an i32 result, that jumps when the result is zero instead of storing it */
  branches?: boolean;
}

const WORD = new Set(['i32', 'int', 'bool', 'bool?', 'int?', 'i32?']);
const wide = (t: ValType): boolean => t === 'i64' || t === 'f64';
const up4 = (n: number): number => (n + 3) & ~3;

/** the machine of an IR: an instruction for each op with a meaning, and the ones that move values and control */
export function machineOf(ir: IR<any>, { ops, immediates, branches }: MachineOptions = {}): Machine {
  const forms: Form[] = [], types = new Set<ValType>(['i32']);
  const add = (name: string, parts: [Role, ValType, string?][], more: Partial<Form> = {}): void => {
    // the packed layout: opcode and registers, a byte each, then words; the other one: words only
    let bytes = 1 + parts.filter(([r]) => r === 'to' || r === 'from').length, byte = 1, words = 4;
    bytes = up4(bytes);
    const fields = parts.map(([role, type, called = '']): Field => {
      const register = role === 'to' || role === 'from', size = register || !wide(type) ? 4 : 8;
      const f = { role, type, name: called, packed: register ? byte++ : bytes, ahead: words };
      if (!register) bytes += size;
      words += size;
      if (register) types.add(type);
      return f;
    });
    forms.push({ name, number: forms.length, fields, packed: bytes, ahead: words, ...more });
  };
  for (const op of [...(ir.ops() as Iterable<Op>)]) {
    const o = op.spec.terminator ? undefined : meaningOf(op), n = op.spec.args ?? 0;
    if (!o || n === '*' || (ops && !ops.includes(op.name))) continue;
    const attrs = Object.entries((op.spec.attrs ?? {}) as Record<string, string>);
    if (attrs.some(([, t]) => !WORD.has(t) && t !== 'i64')) continue; // not a number: it cannot be a field
    if (attrs.some(([, t]) => t.endsWith('?'))) fail(`machineOf: ${op.name} has optional attributes whose absence cannot be encoded`);
    if (attrs.some(([, t]) => t !== 'bool') && !(op.spec as MeansFields).wordAttrs)
      fail(`machineOf: ${op.name} needs wordAttrs: true to use numeric attributes as runtime word operands`);
    const from = Array.from({ length: n as number }, (_, k): [Role, ValType] => ['from', takesAt(o, k) ?? 'i32']);
    const constants = attrs.map(([name, t]): [Role, ValType, string] => ['attr', t === 'i64' ? 'i64' : 'i32', name]);
    add(op.name, [['to', o.gives], ...from, ...constants], { op });
    if (branches && o.gives === 'i32' && n) add(`${op.name}/z`, [...from, ...constants, ['target', 'i32']], { op, branch: true });
    if (!immediates || n !== 2 || takesAt(o, 1) !== 'i32') continue;
    const near: [Role, ValType, string?][] = [from[0], ['attr', 'i32', '#1'], ...constants];
    add(`${op.name}/i`, [['to', o.gives], ...near], { op, constant: 1 });
    if (branches && o.gives === 'i32') add(`${op.name}/iz`, [...near, ['target', 'i32']], { op, constant: 1, branch: true });
  }
  for (const t of types) add(t === 'i32' ? 'move' : `move.${t}`, [['to', t], ['from', t]]);
  add('jump', [['target', 'i32']]);
  add('jump/z', [['from', 'i32'], ['target', 'i32']]);
  add('jump/is', [['from', 'i32'], ['attr', 'i32', 'is'], ['target', 'i32']]);
  add('ret', [['from', 'i32']]);
  add('trap', []);
  if (forms.length > 256) throw new RangeError(`${forms.length} instructions: an opcode is one byte`);
  const byName = new Map(forms.map(f => [f.name, f]));
  return {
    ir, forms, slot: [...types].some(wide) ? 8 : 4, has: name => byName.has(name),
    form: name => byName.get(name) ?? fail(`${ir.name}: no instruction ${name}: the op has no meaning, or an attribute that is not a number`),
  };
}
const fail = (message: string): never => {
  throw new TypeError(message);
};

/** a function as packed code */
export interface Code {
  bytes: Uint8Array;
  /** how many registers it uses; its parameters start in the first of them, in order */
  registers: number;
  params: number[];
  /** one line per instruction, for people */
  listing: string[];
}

/** what an instruction's fields hold before they are laid out: registers and constants, and a label for the target */
interface Line {
  form: Form;
  holds: (number | bigint | B | string)[];
}

export function assemble(machine: Machine, fn: Fn<any>): Code {
  const types = typesOf(fn), { of: register, count } = registersOf(fn);
  const lines: (Line | { label: B | string })[] = [], order = laidOut(fn);
  const say = (name: string, ...holds: Line['holds']): void => void lines.push({ form: machine.form(name), holds });
  const users = usersOf(fn, order);
  const constantOf = (v: V): number | undefined => {
    const o = meaningOf(v.op);
    if (!o || v.args.length || o.gives !== 'i32') return undefined;
    return v.op.spec.eval!([], v.attrs as never, undefined as never) as number;
  };
  const immediate = (v: V): boolean => machine.has(`${v.kind}/i`) && constantOf(v.args[1]) !== undefined;
  /** whether a value is used only as the condition of the branch right behind it, and has a form that jumps itself */
  const fused = (v: V | undefined, b: B): v is V =>
    !!v && !v.op.terminator && v.block === b && machine.has(`${v.kind}/z`) && users.get(v)!.length === 1 && computing(b).at(-1) === v;
  /** a constant all of whose uses are immediate needs no register */
  const folded = (v: V): boolean => constantOf(v) !== undefined && users.get(v)!.length > 0 && users.get(v)!.every(u => typeof u !== 'string' && u.args[1] === v && u.args[0] !== v && immediate(u));

  const attrsOf = (v: V): (number | bigint)[] => Object.keys(v.op.spec.attrs ?? {}).map(k => {
    const x = (v.attrs as any)[k];
    return typeof x === 'bigint' ? x : Number(x ?? 0);
  });
  const operands = (v: V): (number | bigint)[] =>
    [...(immediate(v) ? [register(v.args[0]), constantOf(v.args[1])!] : v.args.map(register)), ...attrsOf(v)];

  let labels = 0;
  /** what an edge does: the values it passes, all at once, and then the jump unless the block comes next */
  const go = (w: Way, next: B | undefined): void => {
    const moves = w.gives.map(([to, from]): [number, number, ValType] => [register(to), register(from), types.get(to)!]).filter(([a, b]) => a !== b);
    while (moves.length) {
      const k = moves.findIndex(([to]) => !moves.some(([, from]) => from === to));
      const [to, from, t] = moves[k < 0 ? 0 : k], move = t === 'i32' ? 'move' : `move.${t}`;
      if (k >= 0) {
        say(move, to, from);
        moves.splice(k, 1);
      } else {
        say(move, count, to); // a cycle: keep what would be overwritten in the spare register
        for (const m of moves) if (m[1] === to) m[1] = count;
      }
    }
    if (w.to !== next) say('jump', w.to);
  };
  order.forEach((b, at) => {
    lines.push({ label: b });
    const next = order[at + 1], end = endOf(b);
    const on = 'ways' in end && end.ways[0].when && 'yes' in end.ways[0].when ? end.ways[0].when.on : undefined, own = fused(on, b);
    for (const v of computing(b)) {
      if ((own && v === on) || folded(v)) continue;
      say(immediate(v) ? `${v.kind}/i` : v.kind, register(v), ...operands(v));
    }
    if ('unknown' in end) throw new TypeError(`${fn.name}: ${end.unknown}`);
    if ('trap' in end) return say('trap');
    if ('ret' in end) {
      if (end.ret.length !== 1 || types.get(end.ret[0]) !== 'i32') throw new TypeError(`${fn.name}: the machine returns one i32`);
      return say('ret', register(end.ret[0]));
    }
    const { ways } = end;
    if (!ways[0].when) return go(ways[0], next);
    if (on) {
      const [yes, no] = ways, moves = no.gives.some(([to, from]) => register(to) !== register(from)), over: B | string = moves ? `L${labels++}` : no.to;
      if (own) say(`${on.kind}/${immediate(on) ? 'iz' : 'z'}`, ...operands(on), over);
      else say('jump/z', register(on), over);
      go(yes, moves ? undefined : next);
      if (moves) {
        lines.push({ label: over });
        go(no, next);
      }
      return;
    }
    const cases = ways.slice(0, -1).map(w => ({ w, label: `L${labels++}` }));
    for (const { w, label } of cases) say('jump/is', register((w.when as { on: V }).on), (w.when as unknown as { is: number }).is, label);
    go(ways[ways.length - 1], undefined);
    for (const { w, label } of cases) {
      lines.push({ label });
      go(w, undefined);
    }
  });

  // two passes: where every label is, and then the bytes
  const where = new Map<B | string, number>();
  let size = 0;
  for (const l of lines)
    if ('label' in l) where.set(l.label, size);
    else size += l.form.packed;
  if (count + 1 > 256) throw new RangeError(`${fn.name} needs ${count + 1} registers: a register is one byte`);
  const bytes = new Uint8Array(size), view = new DataView(bytes.buffer), listing: string[] = [];
  let at = 0;
  for (const l of lines) {
    if ('label' in l) {
      listing.push(`${typeof l.label === 'string' ? l.label : l.label.name}:`);
      continue;
    }
    bytes[at] = l.form.number;
    const shown = l.form.fields.map((f, k) => {
      const x = l.holds[k];
      if (f.role === 'target') {
        view.setInt32(at + f.packed, where.get(x as B)! - at, true);
        return typeof x === 'string' ? x : (x as B).name;
      }
      if (f.role === 'attr') {
        if (f.type === 'i64') view.setBigInt64(at + f.packed, BigInt(x as bigint), true);
        else view.setInt32(at + f.packed, Number(x), true);
        return String(x);
      }
      bytes[at + f.packed] = x as number;
      return `r${x}`;
    });
    listing.push(`  ${String(at).padStart(4)}  ${l.form.name.padEnd(9)} ${shown.join(', ')}`);
    at += l.form.packed;
  }
  return { bytes, registers: count + 1, params: (fn.params as V[]).map(register), listing };
}

/** the blocks in reverse postorder, the first way out of a block right after it where that is possible */
function laidOut(fn: Fn<any>): B[] {
  const seen = new Set<B>(), post: B[] = [];
  const visit = (b: B): void => {
    seen.add(b);
    for (const to of [...b.succs].reverse() as B[]) if (!seen.has(to)) visit(to);
    post.push(b);
  };
  visit(fn.entry);
  return post.reverse();
}

/** who uses a value: ops, and 'end' for a use by the block's end or by an edge */
function usersOf(fn: Fn<any>, order: B[]): Map<V, (V | string)[]> {
  const users = new Map<V, (V | string)[]>([...(fn.params as V[]), ...(fn.values() as V[])].map(v => [v, []]));
  for (const b of order) {
    for (const v of computing(b)) for (const a of v.args as V[]) users.get(a)!.push(v);
    for (const v of usedAtEnd(b)) users.get(v)!.push('end');
  }
  return users;
}
const usedAtEnd = (b: B): V[] => {
  const end = endOf(b);
  if ('ret' in end) return end.ret;
  if (!('ways' in end)) return [];
  const { when } = end.ways[0];
  return [...(when ? [when.on] : []), ...end.ways.flatMap(w => w.gives.map(([, from]) => from))];
};

/**
 * A register for every value: two values share one when they are never needed at the same time, and first the two ends
 * of an edge, so that a loop does not move its variables around.
 */
function registersOf(fn: Fn<any>): { of: (v: V) => number; count: number } {
  const blocks = fn.get(tk.std.depthFirst).rpo as B[], into = new Map<B, Set<V>>(blocks.map(b => [b, new Set()]));
  const out = (b: B): Set<V> => {
    const live = new Set<V>(usedAtEnd(b)), end = endOf(b);
    if ('ways' in end) for (const w of end.ways) for (const v of into.get(w.to)!) if (!entering(w.to).includes(v)) live.add(v);
    return live;
  };
  const clash = new Map<V, Set<V>>(), all: V[] = [];
  const meet = (v: V, live: Iterable<V>): void => {
    if (!clash.has(v)) clash.set(v, new Set()), all.push(v);
    for (const x of live)
      if (x !== v) {
        clash.get(v)!.add(x);
        if (!clash.has(x)) clash.set(x, new Set()), all.push(x);
        clash.get(x)!.add(v);
      }
  };
  const walk = (b: B, see?: typeof meet): Set<V> => {
    const live = out(b);
    for (const v of computing(b).reverse()) {
      if (v.hasResult) see?.(v, live);
      live.delete(v);
      for (const a of v.args as V[]) live.add(a);
    }
    for (const p of entering(b)) see?.(p, live), live.add(p);
    return live;
  };
  for (let again = true; again; ) {
    again = false;
    for (const b of [...blocks].reverse()) {
      const live = walk(b), before = into.get(b)!;
      if (live.size !== before.size) into.set(b, live), (again = true);
    }
  }
  for (const p of fn.params as V[]) meet(p, fn.params as V[]), meet(p, into.get(blocks[0])!);
  for (const b of blocks) walk(b, meet);
  // values that share a register: join the ends of edges while nothing in one group clashes with the other
  const group = new Map<V, V[]>(all.map(v => [v, [v]]));
  for (const b of [...blocks].reverse()) {
    const end = endOf(b);
    if (!('ways' in end)) continue;
    for (const w of end.ways)
      for (const [to, from] of w.gives) {
        const [p, q] = [group.get(to), group.get(from)];
        if (!p || !q || p === q || p.some(x => q.some(y => clash.get(x)!.has(y)))) continue;
        p.push(...q);
        for (const v of q) group.set(v, p);
      }
  }
  // the parameters start in the first registers, in order: they all clash, so each is in a group of its own
  const number = new Map<V[], number>((fn.params as V[]).map((p, k) => [group.get(p)!, k]));
  let count = number.size;
  for (const g of new Set(group.values())) {
    if (number.has(g)) continue;
    const taken = new Set(g.flatMap(v => [...clash.get(v)!].map(x => number.get(group.get(x)!))));
    let n = 0;
    while (taken.has(n)) n++;
    number.set(g, n);
    count = Math.max(count, n + 1);
  }
  return { count, of: v => number.get(group.get(v)!) ?? fail(`${fn.name}: ${v.ref} has no register`) };
}
