// emit.ts — wasm trees (wtree.ts) to flat instruction lists (`Instr`, as the decoder gives them). A tree is walked in
// postorder (operands, then the operator), except that structured ops open before their children and close after
// them; a body, like the decoder gives it, has no final `end`. Branch targets are label ids in the tree; here they
// become depths, counted on the stack of open labels. Every instruction keeps the source position of the tree node it
// came from (for ctk-c, the C position `file:line:col`), so a listing can show which source line each instruction
// implements (ctk-c's --trace).

import type { Loc } from '@go-go-golems/compiler-toolkit';
import type { BlockType, Instr, ValType } from '@go-go-golems/ctk-mid';
import type { Node } from './wtree.ts';

export interface EmittedFunc {
  name: string;
  body: Instr[];
  /** the source position of each instruction of body (null for structure the tree did not place) */
  locs: (Loc | null)[];
  /** Direct origins by body index when keepOrigins is set. A synthetic instruction may have none. */
  contributors?: Node[][];
}

/** what a producer adds around some nodes (ctk-c's tree scheme: unwinding after calls, the frame before returns) */
export interface EmitHooks {
  /** Retain the values that contributed to each instruction, including both parts of a fused local. */
  keepOrigins?: boolean;
  /** instructions after a call (given the depth of a label), e.g. a branch to an unwinding pad */
  afterCall?(v: Node, depth: (label: number) => number): Instr[];
  /** instructions after a return's operands, before `return` */
  beforeReturn?(v: Node): Instr[];
}

/** the position a node came from: its own, or (for a node a pass rebuilt) its origin's */
export function locOf(v: Node): Loc | null {
  const seen = new Set<Node>();
  let cur: Node | undefined = v;
  while (cur && !seen.has(cur)) {
    if (cur.loc) return cur.loc;
    seen.add(cur);
    cur = (cur as unknown as { _origin: Node[] })._origin?.[0];
  }
  return null;
}

const MEM = /^[if](32|64)\.(load|store)/;

/** a function's tree as its body */
export function emitTree(name: string, root: Node, hooks: EmitHooks = {}): EmittedFunc {
  const body: Instr[] = [];
  const locs: (Loc | null)[] = [];
  const contributors: Node[][] | undefined = hooks.keepOrigins ? [] : undefined;
  const labels: number[] = [];
  const put = (ins: Instr, v: Node) => {
    // Fold adjacent set/get as we emit, so body and its metadata always share one index.
    const i = body.length - 1;
    const prev = body[i];
    if (ins.op === 'local.get' && prev?.op === 'local.set' && prev.x === ins.x) {
      body[i] = { op: 'local.tee', x: ins.x };
      locs[i] ??= locOf(v);
      contributors?.[i].push(...v.origin());
      return;
    }
    body.push(ins);
    locs.push(locOf(v));
    contributors?.push(v.origin());
  };
  const depth = (label: number, v: Node): number => {
    const i = labels.lastIndexOf(label);
    if (i < 0) throw new Error(`internal: branch to label ${label}, which is not open (${v.kind} in ${name})`);
    return labels.length - 1 - i;
  };
  const bt = (t: string): BlockType => (t ? (t as ValType) : null);
  const walk = (v: Node): void => {
    const a = v.attrs as Record<string, any>;
    const k = v.kind as string;
    switch (k) {
      case 'seq':
        for (const c of v.args) walk(c);
        return;
      case 'nop':
        return;
      case 'blk':
      case 'loop':
        put({ op: k === 'blk' ? 'block' : 'loop', bt: bt(a.type) }, v);
        labels.push(a.label);
        for (const c of v.args) walk(c);
        labels.pop();
        put({ op: 'end' }, v);
        return;
      case 'if': {
        walk(v.args[0]);
        put({ op: 'if', bt: bt(a.type) }, v);
        labels.push(a.label);
        walk(v.args[1]);
        if (v.args[2].args.length || v.args[2].kind !== 'seq') {
          put({ op: 'else' }, v);
          walk(v.args[2]);
        }
        labels.pop();
        put({ op: 'end' }, v);
        return;
      }
      case 'br':
        put({ op: 'br', x: depth(a.label, v) }, v);
        return;
      case 'br_if':
        walk(v.args[0]);
        put({ op: 'br_if', x: depth(a.label, v) }, v);
        return;
      case 'br_table':
        walk(v.args[0]);
        put({ op: 'br_table', labels: (a.labels as number[]).map(l => depth(l, v)), x: depth(a.dflt, v) }, v);
        return;
      case 'return':
        for (const c of v.args) walk(c);
        for (const ins of hooks.beforeReturn?.(v) ?? []) put(ins, v);
        put({ op: 'return' }, v);
        return;
    }
    for (const c of v.args) walk(c);
    if (k === 'instr') put(a.ins as Instr, v);
    else if (k === 'i32.const' || k === 'i64.const') put({ op: k, value: a.value }, v);
    else if (k === 'f32.const' || k === 'f64.const') put({ op: k, value: a.bits }, v);
    else if (k === 'local.get' || k === 'local.set' || k === 'local.tee') put({ op: k, x: a.local }, v);
    else if (k === 'global.get' || k === 'global.set') put({ op: k, x: a.global }, v);
    else if (k === 'call' || k === 'call_indirect') {
      put(k === 'call' ? { op: k, x: a.func } : { op: k, x: a.type, y: 0 }, v);
      for (const ins of hooks.afterCall?.(v, l => depth(l, v)) ?? []) put(ins, v);
    } else if (MEM.test(k)) put({ op: k, align: a.align, offset: a.offset }, v);
    else put({ op: k }, v);
  };
  walk(root);
  return { name, body, locs, ...(contributors ? { contributors } : {}) };
}
