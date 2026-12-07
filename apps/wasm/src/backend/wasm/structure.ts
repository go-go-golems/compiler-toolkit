// structure.ts — a reducible mid function, its stack values and locals chosen, as a wasm tree (wtree.ts): Norman
// Ramsey's "Beyond Relooper: recursive translation of unstructured control flow to structured control flow" (ICFP
// 2022), as design §5.2 gives it. It needs the dominator tree and a reverse postorder:
//
//   doTree(x)       = if x is a loop header: loop { nodeWithin(x, labeledChildren(x)) }
//                     else nodeWithin(x, labeledChildren(x))
//   nodeWithin(x, [])      = code(x); x's terminator, each edge x → y as doBranch(x, y)
//   nodeWithin(x, y :: ys) = block { nodeWithin(x, ys) }; doTree(y)
//   doBranch(x, y)  = br to y's label   if x → y is a back edge (to y's loop), or y needs a label (to y's block's end)
//                     doTree(y)         otherwise (y has x as its only predecessor: it is written in place)
//
// A block needs a label when it has two or more forward incoming edges (a merge node), or when a switch branches to
// it (br_table takes labels only). x's labeled children in the dominator tree are taken by reverse-postorder number,
// highest first, so that every forward branch is a `br` outward. Every tree ends in an unconditional transfer (br,
// br_table, return, unreachable), so code after a nested tree is never fallen into. On a reducible CFG this copies no
// code and needs no label variable.
//
// The code of a block: its edge copies, if its one incoming terminator has several targets (critical edges with
// arguments are split before, so such a block has one source); then each value that is not a stack value or a
// constant, as its tree of stack operands followed by `local.set` (or `drop`, if nothing reads it); a call with
// several results sets each result's local, last first. A jump's copies come before its branch (as do those of a
// switch with one target, after its operand is read and dropped). A parallel copy goes
// through the stack: every source pushed, then every destination set, last first, so no cycle needs a temporary.
//
// Conditional branches: `br_if` to the first target when it needs a branch, else `br_if` on the negated condition to
// the second, else `if` around the first target's tree, with the second's after it. A switch is a br_table when its
// cases are dense (stackify.ts switchTable), else a chain of br_if. A block that only jumps on, with no copies left
// (the block of a split critical edge whose copies were coalesced away), is a trampoline: a branch to it goes to its
// target's label, so a loop's back edge stays one `br_if` and the loop's shape survives the round trip.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { SIMD, simdName } from '@go-go-golems/ctk-mid';
import type { Instr } from '@go-go-golems/ctk-mid';
import { W } from './wtree.ts';
import type { Node } from './wtree.ts';
import { REMAT, switchTable } from './stackify.ts';

type AnyFn = Fn<any>;
type AnyBlock = Block<any>;
type Edge = { block: AnyBlock; args: AnyValue[] };

const SIMD_KINDS: ReadonlySet<string> = new Set([...SIMD.values()].map(s => s.kind));
const MEMORY = /^[if](32|64)\.(load|store)/;
const REF_TYPES: ReadonlySet<string> = new Set(['funcref', 'externref']);

/** the Wasm instruction of a mid value (of the Wasm subset), without its operands */
export function instrOf(v: AnyValue): Instr {
  const k = v.kind as string;
  const a = v.attrs as Record<string, any>;
  switch (k) {
    case 'i32.const':
    case 'i64.const':
    case 'v128.const':
      return { op: k, value: a.value };
    case 'f32.const':
    case 'f64.const':
      return { op: k, value: a.bits };
    case 'global.get':
    case 'global.set':
      return { op: k, x: a.global };
    case 'call':
      return { op: k, x: a.func };
    case 'call_indirect':
      return { op: k, x: a.sig, y: a.table };
    case 'table.get':
    case 'table.set':
    case 'table.size':
    case 'table.grow':
    case 'table.fill':
      return { op: k, x: a.table };
    case 'table.copy':
      return { op: k, x: a.dst, y: a.src };
    case 'table.init':
      return { op: k, x: a.elem, y: a.table };
    case 'elem.drop':
      return { op: k, x: a.elem };
    case 'memory.init':
    case 'data.drop':
      return { op: k, x: a.data };
    case 'ref.null':
      return { op: k, ref: a.ty };
    case 'ref.func':
      return { op: k, x: a.func };
    case 'select':
      return REF_TYPES.has(v.type as string) ? { op: k, types: [v.type as any] } : { op: k };
  }
  if (SIMD_KINDS.has(k)) {
    const ins: Instr = { op: simdName(k, a) };
    if (a.offset !== undefined) Object.assign(ins, { offset: a.offset, align: a.align });
    if (a.lane !== undefined) ins.lane = a.lane;
    if (a.lanes) ins.lanes = [...a.lanes];
    return ins;
  }
  if (MEMORY.test(k)) return { op: k, offset: a.offset, align: a.align };
  if (v.op.spec.terminator || ['arg', 'param', 'proj'].includes(k) || k.startsWith('ptr.') || k.startsWith('mem.') || k.includes('.addr') || k.startsWith('frame.') || k === 'stack.slot')
    throw new Error(`the Wasm emitter has no instruction for ${k} (${v.ref}): legalize mid first`);
  return { op: k };
}

export interface StructureInput {
  fn: AnyFn;
  /** the values written as operands (stackify.ts) */
  stack: ReadonlySet<AnyValue>;
  /** each value's local (locals.ts) */
  local: ReadonlyMap<AnyValue, number>;
  /** the function has results (its body's end must not be reachable as a fall-through) */
  results: number;
}

/** the function's body as a wasm tree (a seq) */
export function structure({ fn, stack, local, results }: StructureInput): Node {
  const b = W.builder() as any;
  const { rpo } = tk.std.depthFirst(fn);
  const num = new Map<AnyBlock, number>(rpo.map((x, i) => [x, i]));
  if (rpo.length !== fn.blocks.length) throw new Error(`internal: ${fn.name} has unreachable blocks`);
  const { idom } = tk.std.dominators(fn);
  const children = new Map<AnyBlock, AnyBlock[]>(rpo.map(x => [x, []]));
  for (const [c, p] of idom) if (c !== p) children.get(p)!.push(c);
  // edges whose copies go at the start of their target: from a terminator with several targets
  const startCopies = new Map<AnyBlock, Edge>();
  for (const x of rpo) {
    const t = x.terminator!;
    if (!t.targets || t.targets.length < 2) continue;
    for (const e of t.edges as Edge[]) if (e.args.length) startCopies.set(e.block, e);
  }
  // forward incoming edges, loop headers, switch targets
  const forwardIn = new Map<AnyBlock, number>();
  const headers = new Set<AnyBlock>();
  const switched = new Set<AnyBlock>();
  for (const x of rpo)
    for (const y of x.succs) {
      if (num.get(y)! <= num.get(x)!) headers.add(y);
      else {
        forwardIn.set(y, (forwardIn.get(y) ?? 0) + 1);
        if (x.terminator!.kind === 'switch') switched.add(y);
      }
    }
  const back = (x: AnyBlock, y: AnyBlock) => num.get(y)! <= num.get(x)!;
  // a block that only jumps on, its copies all coalesced away (a critical edge's block, usually): a branch to it is a
  // branch to where it jumps, so it is never written. Not a loop header, and not the dominator of its target (whose
  // block it would have to open)
  const tramp = new Map<AnyBlock, AnyBlock>();
  for (const y of rpo) {
    const t = y.terminator!;
    if (t.kind !== 'jump' || headers.has(y) || (y.values() as AnyValue[]).length !== 1 || startCopies.has(y)) continue;
    const e = (t.edges as Edge[])[0];
    const z = e.block;
    const ps = z.params as AnyValue[];
    if (e.args.some((a, i) => local.has(ps[i]) && local.get(ps[i]) !== local.get(a))) continue;
    if (idom.get(z) === y || !(back(y, z) || (forwardIn.get(z) ?? 0) >= 2 || switched.has(z))) continue;
    tramp.set(y, z);
  }
  for (const [y, z] of tramp) if (tramp.has(z)) tramp.delete(y);
  const labeled = (y: AnyBlock) => !tramp.has(y) && ((forwardIn.get(y) ?? 0) >= 2 || switched.has(y));
  const labeledChildren = (x: AnyBlock) =>
    children
      .get(x)!
      .filter(labeled)
      .sort((p, q) => num.get(q)! - num.get(p)!);

  let nextLabel = 0;
  const blockLabel = new Map<AnyBlock, number>();
  const loopLabel = new Map<AnyBlock, number>();
  const needsBr = (x: AnyBlock, y: AnyBlock) => back(x, y) || labeled(y);
  const labelOf = (x: AnyBlock, y: AnyBlock): number => {
    const l = back(x, y) ? loopLabel.get(y) : blockLabel.get(y);
    if (l === undefined) throw new Error(`internal: ${fn.name}: no label for ${x.name} -> ${y.name}`);
    return l;
  };
  /** the label of a branch x → y when it is one `br` (to a label, or through a trampoline), else null (y in place) */
  const dest = (x: AnyBlock, y: AnyBlock): number | null => {
    const z = tramp.get(y);
    if (z) return labelOf(y, z);
    return needsBr(x, y) ? labelOf(x, y) : null;
  };

  // values
  const ins = (i: Instr, ...args: Node[]): Node => b.instr(...args, { ins: i });
  const operand = (a: AnyValue): Node => {
    if (REMAT.has(a.kind)) return ins(instrOf(a));
    if (stack.has(a)) return tree(a);
    const l = local.get(a);
    if (l === undefined) throw new Error(`internal: ${fn.name}: ${a.ref} (${a.kind}) has no local and is not a stack value`);
    return b['local.get']({ local: l });
  };
  const tree = (v: AnyValue): Node => ins(instrOf(v), ...(v.args as AnyValue[]).map(operand));
  const not = (c: Node): Node => (c.kind === 'instr' && c.attrs.ins.op === 'i32.eqz' && c.args.length === 1 ? c.args[0] : ins({ op: 'i32.eqz' }, c));
  const copies = (e: Edge): Node[] => {
    const ps = e.block.params as AnyValue[];
    const moves = e.args.flatMap((a, i) => {
      const dst = local.get(ps[i]);
      return dst === undefined || local.get(a) === dst ? [] : [{ dst, src: a }];
    });
    if (moves.length === 1) return [b['local.set'](operand(moves[0].src), { local: moves[0].dst })];
    return [...moves.map(m => operand(m.src)), ...moves.reverse().map(m => ins({ op: 'local.set', x: m.dst }))];
  };
  const code = (x: AnyBlock): Node[] => {
    const out: Node[] = [];
    const e = startCopies.get(x);
    if (e) out.push(...copies(e));
    for (const v of x.values() as AnyValue[]) {
      const k = v.kind;
      if (k === 'arg' || k === 'proj' || v.op.terminator || stack.has(v) || REMAT.has(k)) continue;
      if (v.type === 'tuple') {
        out.push(tree(v));
        const projs = new Map<number, AnyValue>();
        for (const u of v.uses as AnyValue[]) if (u.kind === 'proj') projs.set(u.attrs.index, u);
        const n = (v.attrs.ty as string).split(',').length;
        for (let i = n - 1; i >= 0; i--) {
          const l = projs.has(i) ? local.get(projs.get(i)!) : undefined;
          out.push(l === undefined ? ins({ op: 'drop' }) : ins({ op: 'local.set', x: l }));
        }
      } else if (!v.hasResult) out.push(tree(v));
      else if (local.has(v)) out.push(b['local.set'](tree(v), { local: local.get(v) }));
      else out.push(b.drop(tree(v)));
    }
    return out;
  };

  // control
  const branch = (x: AnyBlock, y: AnyBlock): Node[] => {
    const l = dest(x, y);
    return l !== null ? [b.br({ label: l })] : doTree(y);
  };
  const terminator = (x: AnyBlock): Node[] => {
    const t = x.terminator!;
    const edges = (t.edges ?? []) as Edge[];
    switch (t.kind) {
      case 'ret':
        return [b.return(...(t.args as AnyValue[]).map(operand))];
      case 'trap':
      case 'unreachable':
        return [b.unreachable()];
      case 'jump':
        return [...copies(edges[0]), ...branch(x, edges[0].block)];
    }
    // one target (a switch with only its default): its operand is read, then the edge is a jump's
    if (t.targets!.length === 1) return [...(t.own as AnyValue[]).map(a => b.drop(operand(a))), ...copies(edges[0]), ...branch(x, edges[0].block)];
    switch (t.kind) {
      case 'br': {
        const c = operand(t.own[0]);
        const [yt, yf] = [edges[0].block, edges[1].block];
        const lt = dest(x, yt);
        if (lt !== null) return [b.br_if(c, { label: lt }), ...branch(x, yf)];
        const lf = dest(x, yf);
        if (lf !== null) return [b.br_if(not(c), { label: lf }), ...doTree(yt)];
        return [b.if(c, b.seq(...doTree(yt)), b.seq(), { label: nextLabel++, type: '' }), ...doTree(yf)];
      }
      case 'switch': {
        const cases = t.attrs.cases as number[];
        const to = (y: AnyBlock): number => {
          const l = dest(x, y);
          if (l === null) throw new Error(`internal: ${fn.name}: switch target ${y.name} has no label`);
          return l;
        };
        const dflt = to(edges[edges.length - 1].block);
        const tab = switchTable(t);
        if (tab) {
          const labels: number[] = new Array(tab.size).fill(dflt);
          for (let i = cases.length - 1; i >= 0; i--) labels[cases[i] - tab.min] = to(edges[i].block);
          let idx = operand(t.own[0]);
          if (tab.min !== 0) idx = ins({ op: 'i32.sub' }, idx, ins({ op: 'i32.const', value: tab.min }));
          return [b.br_table(idx, { labels, dflt })];
        }
        const seen = new Set<unknown>();
        const out: Node[] = [];
        cases.forEach((k, i) => {
          if (seen.has(k)) return;
          seen.add(k);
          const eq = ins({ op: 'i32.eq' }, operand(t.own[0]), ins({ op: 'i32.const', value: k }));
          out.push(b.br_if(eq, { label: to(edges[i].block) }));
        });
        return [...out, b.br({ label: dflt })];
      }
    }
    throw new Error(`the Wasm emitter has no translation of the terminator ${t.kind}`);
  };

  const doTree = (x: AnyBlock): Node[] => {
    const ys = labeledChildren(x);
    if (!headers.has(x)) return nodeWithin(x, ys);
    const l = nextLabel++;
    loopLabel.set(x, l);
    return [b.loop(...nodeWithin(x, ys), { label: l, type: '' })];
  };
  const nodeWithin = (x: AnyBlock, ys: AnyBlock[]): Node[] => {
    if (!ys.length) return [...code(x), ...terminator(x)];
    const [y, ...rest] = ys;
    const l = nextLabel++;
    blockLabel.set(y, l);
    const inner = nodeWithin(x, rest);
    // a branch to the block's own end, last in it, is a fall-through
    const last = inner[inner.length - 1];
    if (last && last.kind === 'br' && last.attrs.label === l) inner.pop();
    return [b.blk(...inner, { label: l, type: '' }), ...doTree(y)];
  };

  const body = doTree(fn.entry);
  const last = body[body.length - 1];
  if (results && !(last && ['br', 'br_table', 'return', 'unreachable'].includes(last.kind))) body.push(b.unreachable());
  return b.seq(...body);
}
