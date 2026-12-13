// serial.ts — a module in mid as text (JSON), and back: the module description (a WasmModule) and every function, block,
// block parameter and value with its attributes. It lets one process lower a program and another run it: ctk-c's
// corpus and real-world harnesses compile in the parent and interpret in child processes, as they would run a Wasm
// binary.
//
// The format (`ctk-mid/1`): { format, module, meta, fns: [{ name, meta, params, blocks: [{ name, params: [type…],
// values: [[kind, attrs, args]…] }] }] }. A value is named by its number: the function's parameters first, then the
// parameters of each block in order, then the values of each block in order. A terminator's args are its own operands
// followed by its edges as [block, [args…]]. Attributes and the description are JSON, with BigInts as
// {"$big": "…"}, v128 constants as {"$v128": […]}, byte arrays as {"$u8": "base64"} and Maps as {"$map": […]}.
// Values are rebuilt block by block in reverse postorder of the edges the text names (a value's definition dominates its
// uses, so it is made before them), each in its own block.

import type { AnyBuilder, AnyValue, Block as TkBlock, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { ARG_TYPE, Mid, typedParams } from './ir.ts';
import { requireStandardMid } from './verify.ts';
import type { MidIR, MidType } from './ir.ts';
import type { WasmModule } from './module.ts';
import { v128 } from './simd.ts';

type Value = AnyValue;
type Block = TkBlock<any>;

export const MID_FORMAT = 'ctk-mid/1';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 3) {
    const n = (u[i] << 16) | ((u[i + 1] ?? 0) << 8) | (u[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < u.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < u.length ? B64[n & 63] : '=');
  }
  return s;
}
function fromBase64(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 4) {
    const c = [0, 1, 2, 3].map(k => (s[i + k] === '=' ? 0 : B64.indexOf(s[i + k])));
    const n = (c[0] << 18) | (c[1] << 12) | (c[2] << 6) | c[3];
    out.push((n >> 16) & 255);
    if (s[i + 2] !== '=') out.push((n >> 8) & 255);
    if (s[i + 3] !== '=') out.push(n & 255);
  }
  return new Uint8Array(out);
}

/** JSON.stringify's replacer for the format's special values */
function replacer(this: unknown, _k: string, v: unknown): unknown {
  if (typeof v === 'bigint') return { $big: v.toString() };
  if (v instanceof Uint8Array) return { $u8: toBase64(v) };
  if (v instanceof Map) return { $map: [...v] };
  if (Array.isArray(v) && v.length === 16 && Object.isFrozen(v)) return { $v128: [...v] };
  return v;
}
/** JSON.parse's reviver for them */
function reviver(_k: string, v: unknown): unknown {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if (typeof o.$big === 'string') return BigInt(o.$big);
    if (typeof o.$u8 === 'string') return fromBase64(o.$u8);
    if (Array.isArray(o.$map)) return new Map(o.$map as [unknown, unknown][]);
    if (Array.isArray(o.$v128)) return v128(o.$v128 as number[]);
  }
  return v;
}

/** the blocks 0..n-1 of a function in reverse postorder from block 0 (`succs` gives each one's successors), then
   any block it does not reach */
function rpo(n: number, succs: (b: number) => number[]): number[] {
  const seen = new Uint8Array(n);
  const post: number[] = [];
  // iterative: functions with thousands of blocks in a chain would overflow the stack
  const stack: [number, number[], number][] = [[0, succs(0), 0]];
  seen[0] = 1;
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (top[2] < top[1].length) {
      const s = top[1][top[2]++];
      if (!seen[s]) {
        seen[s] = 1;
        stack.push([s, succs(s), 0]);
      }
    } else {
      post.push(top[0]);
      stack.pop();
    }
  }
  const out = post.reverse();
  for (let b = 0; b < n; b++) if (!seen[b]) out.push(b);
  return out;
}

/** a module in mid, with its description, as text */
export function writeMid(module: WasmModule, ir: ModuleOf<MidIR>): string {
  const fns = ir.fns.map(fn => {
    requireStandardMid(fn);
    const ids = new Map<Value, number>();
    fn.params.forEach((p: Value) => ids.set(p, ids.size));
    const blocks = fn.blocks as Block[];
    for (const blk of blocks) for (const p of blk.params as Value[]) ids.set(p, ids.size);
    for (const blk of blocks) for (const v of blk.values() as Value[]) if (!v.op.terminator && v.kind !== 'arg') ids.set(v, ids.size);
    const ref = (v: Value) => {
      const i = ids.get(v);
      if (i === undefined) throw new Error(`writeMid: ${fn.name}: ${v.ref} is not a value of the function`);
      return i;
    };
    const index = new Map(blocks.map((b, i) => [b, i] as const));
    return {
      name: fn.name,
      meta: fn.meta,
      params: fn.params.length,
      blocks: blocks.map(blk => ({
        name: blk.name,
        params: (blk.params as Value[]).map(p => ARG_TYPE.get(p) as MidType),
        values: (blk.values() as Value[]).filter(v => v.kind !== 'arg').map(v =>
          v.op.terminator
            ? [v.kind, v.attrs, [...(v.own as Value[]).map(ref), ...(v.edges as { block: Block; args: Value[] }[]).map(e => [index.get(e.block)!, e.args.map(ref)])]]
            : [v.kind, v.attrs, (v.args as Value[]).map(ref)],
        ),
      })),
    };
  });
  return JSON.stringify({ format: MID_FORMAT, module, meta: ir.meta, fns }, replacer);
}

type FnText = {
  name: string;
  meta: Record<string, unknown>;
  params: number;
  blocks: { name: string; params: MidType[]; values: [string, Record<string, unknown>, unknown[]][] }[];
};

/** a module in mid, with its description, from text written by writeMid */
export function readMid(text: string): { module: WasmModule; ir: ModuleOf<MidIR> } {
  const doc = JSON.parse(text, reviver) as { format: string; module: WasmModule; meta: Record<string, unknown>; fns: FnText[] };
  if (doc.format !== MID_FORMAT) throw new Error(`readMid: not ${MID_FORMAT} (${String(doc.format)})`);
  const ir = Mid.module() as ModuleOf<MidIR>;
  Object.assign(ir.meta, doc.meta);
  for (const f of doc.fns) {
    const fn = ir.fn(
      f.name,
      new Array(f.params).fill(null),
      (b: AnyBuilder, ...ps: Value[]) => {
        Object.assign((b.current as Block).fn.meta, f.meta);
        const vals: Value[] = [...ps];
        const blocks: Block[] = f.blocks.map((bt, i) => (i === 0 ? (b.current as Block) : (b.block(bt.name) as Block)));
        f.blocks.forEach((bt, i) => vals.push(...typedParams(b, blocks[i], bt.params)));
        // the number each value gets: its block's values follow the block parameters of all blocks, block by block
        const first: number[] = [];
        let n = vals.length;
        for (const bt of f.blocks) {
          first.push(n);
          n += bt.values.filter(v => !isTerminator(v[0])).length;
        }
        const at = (i: number) => {
          const v = vals[i];
          if (!v) throw new Error(`readMid: ${f.name}: value ${i} is used before it is defined`);
          return v;
        };
        // the successors of a block: the blocks its terminator's edges name
        const succs = (k: number) => {
          const t = f.blocks[k].values.find(v => isTerminator(v[0]));
          return t ? t[2].filter(a => Array.isArray(a)).map(a => (a as [number, number[]])[0]) : [];
        };
        for (const k of rpo(f.blocks.length, succs)) {
          b.at(blocks[k]);
          let id = first[k];
          for (const [kind, attrs, args] of f.blocks[k].values) {
            if (isTerminator(kind)) {
              terminator(b, kind, attrs, args, blocks, at);
              continue;
            }
            vals[id++] = b[kind](...(args as number[]).map(at), attrs);
          }
        }
      },
      { entry: f.blocks[0]?.name },
    );
    void fn;
  }
  return { module: doc.module, ir };
}

const TERMINATORS = new Set(['jump', 'br', 'switch', 'ret', 'trap', 'unreachable']);
const isTerminator = (kind: string) => TERMINATORS.has(kind);

function terminator(b: AnyBuilder, kind: string, attrs: Record<string, unknown>, args: unknown[], blocks: Block[], at: (i: number) => Value): void {
  const own = args.filter(a => typeof a === 'number').map(a => at(a as number));
  const edges = args.filter(a => Array.isArray(a)).map(a => {
    const [blk, as] = a as [number, number[]];
    return blocks[blk].to(...as.map(at));
  });
  switch (kind) {
    case 'jump':
      return void b.jump(edges[0]);
    case 'br':
      return void b.br(own[0], edges[0], edges[1], attrs.hint);
    case 'switch':
      return void b.switch(own[0], (attrs.cases as unknown[]).map((k, i) => [k, edges[i]]), edges[edges.length - 1]);
    case 'ret':
      return void b.ret(...own);
    case 'trap':
      return void b.trap();
    case 'unreachable':
      return void b.unreachable();
  }
}
