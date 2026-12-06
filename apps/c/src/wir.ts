// wir.ts — the wasm tree IR: a toolkit IR without blocks ("free expressions") whose ops are WebAssembly instructions,
// named as wasm names them, with their immediates as attributes. A C function becomes one tree: its root is a `seq`,
// statements are its children, and structured control (`block`, `loop`, `if`, `br`, `br_if`, `br_table`, `return`) is
// part of the tree, with branch targets named by label ids instead of depths (emit.ts computes the depths). The
// numeric ops evaluate with apps/wasm's own semantics (numeric.ts: i64 as BigInt, floats as bit patterns), which is
// what makes constant folding exact (opt.ts).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { BINARY, LOADS, SIGS, STORES, TRAPPING, UNARY } from '@go-go-golems/ctk-wasm';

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
  .op('return', { args: '*', effect: 'control' });

/** the IR: its builders have one method per op (`b['i32.add'](x, y)`, `b.seq(...)`) */
export const W = ir as ReturnType<typeof tk.ir>;

export const CONSTS = new Set(['i32.const', 'i64.const', 'f32.const', 'f64.const']);
export const isConst = (v: Node): boolean => CONSTS.has(v.kind);

/** the wasm result type of a numeric op, from apps/wasm's signature table */
export const resultType = (name: string): string | undefined => SIGS.get(name)?.results[0];

/** the constant op of a wasm type, and its attribute */
export const constOf = (t: string): { op: string; attr: string } =>
  t === 'i32' ? { op: 'i32.const', attr: 'value' } : t === 'i64' ? { op: 'i64.const', attr: 'value' } : t === 'f32' ? { op: 'f32.const', attr: 'bits' } : { op: 'f64.const', attr: 'bits' };

/** a tree as indented text (the CLI's --wir) */
export function printTree(root: Node): string {
  const out: string[] = [];
  const attrText = (v: Node): string => {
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
  const walk = (v: Node, ind: string): void => {
    const at = attrText(v);
    const head = at ? `${v.kind} ${at}` : v.kind;
    const simple = v.args.every((a: Node) => !a.args.length) && v.args.length <= 3 && !['seq', 'blk', 'loop', 'if'].includes(v.kind);
    if (simple) {
      out.push(`${ind}${v.args.length ? `(${head} ${v.args.map((a: Node) => `(${a.kind}${attrText(a) ? ' ' + attrText(a) : ''})`).join(' ')})` : `(${head})`}`);
      return;
    }
    out.push(`${ind}(${head}`);
    for (const a of v.args) walk(a, ind + '  ');
    out[out.length - 1] += ')';
  };
  walk(root, '');
  return out.join('\n');
}
