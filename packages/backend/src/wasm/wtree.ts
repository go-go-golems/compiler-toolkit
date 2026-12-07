// wtree.ts — `wtree`, Wasm as trees: a toolkit IR without blocks ("free expressions") whose ops are WebAssembly
// instructions, named as Wasm names them, with their immediates as attributes. A function is one tree: its root is a
// `seq`, statements are its children, and structured control (`blk` for Wasm's block, `loop`, `if`, `br`, `br_if`,
// `br_table`, `return`) is part of the tree, with branch targets named by label ids instead of depths (emit.ts computes
// the depths). It is the output form of the Wasm emitter (structure.ts) and of ctk-c's code generator.
//
// The numeric ops evaluate with mid's semantics (numeric.ts: i64 as BigInt, floats as bit patterns), which is what
// makes ctk-c's constant folding exact. `instr` stands for any other instruction: its immediates are an `Instr`
// (module.ts), its children its operands, so the emitter needs no op per SIMD, table or reference instruction.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { BINARY, LOADS, SIGS, STORES, TRAPPING, UNARY } from '@go-go-golems/ctk-mid';
import type { Instr } from '@go-go-golems/ctk-mid';

export type Node = AnyValue;

let ir = tk
  .ir('wtree')
  .op('i32.const', { attrs: { value: 'i32' }, eval: (_: unknown, { value }: { value: number }) => value | 0 })
  .op('i64.const', { attrs: { value: 'any' }, eval: (_: unknown, { value }: { value: bigint }) => value })
  .op('f32.const', { attrs: { bits: 'int' }, eval: (_: unknown, { bits }: { bits: number }) => bits })
  .op('f64.const', { attrs: { bits: 'any' }, eval: (_: unknown, { bits }: { bits: bigint }) => bits }) as any;

for (const [name, fn] of Object.entries(UNARY)) {
  const f = fn as (a: unknown) => unknown;
  ir = ir.op(name, { args: 1, eval: ([a]: unknown[]) => f(a), ...(TRAPPING.has(name) ? { effect: 'trap' } : {}) });
}
for (const [name, fn] of Object.entries(BINARY)) {
  const f = fn as (a: unknown, b: unknown) => unknown;
  ir = ir.op(name, { args: 2, eval: ([a, b]: unknown[]) => f(a, b), ...(TRAPPING.has(name) ? { effect: 'trap' } : {}) });
}
for (const name of LOADS) ir = ir.op(name, { args: 1, attrs: { offset: 'int', align: 'int' }, effect: 'read' });
for (const name of STORES) ir = ir.op(name, { args: 2, attrs: { offset: 'int', align: 'int' }, effect: 'write' });

ir = ir
  .op('local.get', { attrs: { local: 'int' }, effect: 'read' })
  .op('local.set', { args: 1, attrs: { local: 'int' }, effect: 'write' })
  .op('local.tee', { args: 1, attrs: { local: 'int' }, effect: 'write' })
  .op('global.get', { attrs: { global: 'int' }, effect: 'read' })
  .op('global.set', { args: 1, attrs: { global: 'int' }, effect: 'write' })
  // `unwind`: the call may return while a longjmp unwinds (codegen's may-unwind analysis); emit.ts follows it with
  // `global.get $jtok; br_if unwind`, a branch to the function's unwinding pad (a label open around the call)
  .op('call', { args: '*', attrs: { func: 'int', unwind: 'int?' }, effect: 'call' })
  .op('call_indirect', { args: '*', attrs: { type: 'int', unwind: 'int?' }, effect: 'call' })
  .op('drop', { args: 1, effect: 'write' })
  .op('select', { args: 3 })
  .op('memory.copy', { args: 3, effect: 'write' })
  .op('memory.fill', { args: 3, effect: 'write' })
  .op('memory.size', { effect: 'read' })
  .op('memory.grow', { args: 1, effect: 'write' })
  .op('unreachable', { effect: 'control' })
  .op('nop', { effect: 'control' })
  // structure: `seq` is a list of statements (its value, if any, is its last child's)
  .op('seq', { args: '*', effect: 'control' })
  // 'blk' is wasm's block (the builder's own `block` method makes a CFG block)
  .op('blk', { args: '*', attrs: { label: 'int', type: 'str' }, effect: 'control' })
  .op('loop', { args: '*', attrs: { label: 'int', type: 'str' }, effect: 'control' })
  // if(cond, then, else): then and else are seqs
  .op('if', { args: 3, attrs: { label: 'int', type: 'str' }, effect: 'control' })
  .op('br', { attrs: { label: 'int' }, effect: 'control' })
  .op('br_if', { args: 1, attrs: { label: 'int' }, effect: 'control' })
  .op('br_table', { args: 1, attrs: { labels: 'any', dflt: 'int' }, effect: 'control' })
  .op('return', { args: '*', effect: 'control' })
  // any other instruction: `ins` (an Instr) after its operands
  .op('instr', { args: '*', attrs: { ins: 'any' }, effect: 'write' });

/** the IR: its builders have one method per op (`b['i32.add'](x, y)`, `b.seq(...)`) */
export const W = ir as ReturnType<typeof tk.ir>;

export const CONSTS = new Set(['i32.const', 'i64.const', 'f32.const', 'f64.const']);
export const isConst = (v: Node): boolean => CONSTS.has(v.kind);

/** the wasm result type of a numeric op, from apps/wasm's signature table */
export const resultType = (name: string): string | undefined => SIGS.get(name)?.results[0];

/** the constant op of a wasm type, and its attribute */
export const treeConstOf = (t: string): { op: string; attr: string } =>
  t === 'i32' ? { op: 'i32.const', attr: 'value' } : t === 'i64' ? { op: 'i64.const', attr: 'value' } : t === 'f32' ? { op: 'f32.const', attr: 'bits' } : { op: 'f64.const', attr: 'bits' };

/** a tree as indented text (the CLI's --wir) */
export function printTree(root: Node): string {
  const out: string[] = [];
  const attrText = (v: Node): string => {
    if (v.kind === 'instr') return instrText(v.attrs.ins as Instr);
    const a = v.attrs as Record<string, unknown>;
    return Object.keys(a)
      .filter(k => a[k] !== undefined && a[k] !== '')
      .map(k => {
        const x = a[k];
        if (k === 'bits' && v.kind === 'f64.const') return String(new Float64Array(new BigUint64Array([x as bigint]).buffer)[0]);
        if (k === 'bits' && v.kind === 'f32.const') return String(new Float32Array(new Uint32Array([x as number]).buffer)[0]);
        if (Array.isArray(x)) return `[${x.join(' ')}]`;
        return k === 'value' ? String(x) : `${k}=${String(x)}`;
      })
      .join(' ');
  };
  const leaf = (a: Node) => (a.kind === 'instr' ? `(${attrText(a)})` : `(${a.kind}${attrText(a) ? ' ' + attrText(a) : ''})`);
  const walk = (v: Node, ind: string): void => {
    const at = attrText(v);
    const head = v.kind === 'instr' ? at : at ? `${v.kind} ${at}` : v.kind;
    const simple = v.args.every((a: Node) => !a.args.length) && v.args.length <= 3 && !['seq', 'blk', 'loop', 'if'].includes(v.kind);
    if (simple) {
      out.push(`${ind}${v.args.length ? `(${head} ${v.args.map(leaf).join(' ')})` : `(${head})`}`);
      return;
    }
    out.push(`${ind}(${head}`);
    for (const a of v.args) walk(a, ind + '  ');
    out[out.length - 1] += ')';
  };
  walk(root, '');
  return out.join('\n');
}

const f32 = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0];
const f64 = (bits: bigint) => new Float64Array(new BigUint64Array([bits]).buffer)[0];

/** an instruction in the text format's style: its mnemonic and its immediates (not meant to be parsed back) */
export function instrText(i: Instr): string {
  const parts = [i.op];
  if (i.bt !== undefined && i.bt !== null) parts.push(typeof i.bt === 'number' ? `(type ${i.bt})` : `(result ${i.bt})`);
  if (i.op === 'br_table') parts.push(...i.labels!.map(String), String(i.x));
  else if (i.op === 'call_indirect') parts.push(`(type ${i.x})`);
  else if (i.x !== undefined) parts.push(String(i.x));
  if (i.y !== undefined && i.op !== 'call_indirect') parts.push(String(i.y));
  if (i.offset) parts.push(`offset=${i.offset}`);
  if ((i.align !== undefined && i.op.includes('load')) || i.op.includes('store')) parts.push(`align=${1 << (i.align ?? 0)}`);
  if (i.lane !== undefined) parts.push(String(i.lane));
  if (i.lanes) parts.push(i.lanes.join(' '));
  if (i.types) parts.push(`(result ${i.types.join(' ')})`);
  if (i.ref) parts.push(i.ref);
  if (i.value !== undefined) {
    if (i.op === 'f32.const') parts.push(String(f32(i.value as number)));
    else if (i.op === 'f64.const') parts.push(String(f64(i.value as bigint)));
    else if (typeof i.value === 'object') parts.push(`i8x16 ${Array.from(i.value as ArrayLike<number>).join(' ')}`);
    else parts.push(String(i.value));
  }
  return parts.join(' ');
}
