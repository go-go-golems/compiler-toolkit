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
// Each call also knows the block its code falls into at its end, if any (the block written after the `block` it is in,
// or after the `if`): a forward `br` to that block is left out, as Ramsey's paper does with its context.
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
// A value with several uses that stackify.ts computes in a tree is written there as `local.tee`, its other uses read
// its local. A copy that every way out of a branch makes is made once before it, and so are the copies of a two-way
// branch's way that only jumps on when their destinations are dead on the other way (see `hoistAt`): that way is
// then a trampoline (below). A `return` last in the function is its end.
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
/** a copy into a local */
type Move = { dst: number; src: AnyValue };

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
    case 'tail.call':
      return { op: 'return_call', x: a.func };
    case 'tail.call_indirect':
      return { op: 'return_call_indirect', x: a.sig, y: a.table };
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
  /** the values written as operands (stackify.ts), and those also set to their local where first read */
  stack: ReadonlySet<AnyValue>;
  tee: ReadonlyMap<AnyValue, { user: AnyValue; slot: number }>;
  /** each value's local (locals.ts) */
  local: ReadonlyMap<AnyValue, number>;
  /** the function has results (its body's end must not be reachable as a fall-through) */
  results: number;
  /** Link value instructions back to their Mid definitions for inspection. */
  keepOrigins?: boolean;
}

/** the function's body as a wasm tree (a seq) */
export function structure({ fn, stack, tee, local, results, keepOrigins }: StructureInput): Node {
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
  /** y has no code: a jump, and constants (which its edge's copies may read) */
  const jumpsOn = (y: AnyBlock) =>
    y.terminator!.kind === 'jump' && !headers.has(y) && (y.values() as AnyValue[]).every(v => v.op.terminator || REMAT.has(v.kind));

  // An edge's copies, local by local, and those done before the branch instead (`hoisted`). A way out of a branch or
  // switch is the edge's own copies at its target's start or, for a target that only jumps on, its jump's. A copy
  // every way makes (the same source, constant or local, into the same local) is made once, before the branch, when no
  // other copy of those ways reads its destination and the branch's operand does not either (a loop's counter set to
  // 0 on its guard's two ways, an edge each after splitting, is set once; the guard is a br_if again). And a two-way
  // branch whose one way only jumps on makes all of that way's copies before it when their destinations are dead on
  // the other way (a loop's back edge that copies the next counter into the counter's local: the copy is made before
  // the exit test, as a C compiler does, and the back edge is one br_if).
  const moves = (e: Edge, h?: ReadonlySet<number>): Move[] => {
    const ps = e.block.params as AnyValue[];
    return e.args.flatMap((a, i) => {
      const dst = local.get(ps[i]);
      return dst === undefined || local.get(a) === dst || h?.has(dst) ? [] : [{ dst, src: a }];
    });
  };
  // the destinations hoisted out of a block's copies: those at its start, or those before its jump
  const hoistedStart = new Map<AnyBlock, Set<number>>();
  const hoistedJump = new Map<AnyBlock, Set<number>>();
  const hoistAt = new Map<AnyBlock, Move[]>();
  const onlyJumps = (y: AnyBlock) => jumpsOn(y) && y.preds.length === 1;
  const srcKey = (a: AnyValue): string | null =>
    REMAT.has(a.kind) ? `${a.kind} ${JSON.stringify(a.attrs, (_, x) => (typeof x === 'bigint' ? String(x) : x))}` : local.has(a) ? `l${local.get(a)}` : null;
  /** whether operand i of u is computed where it is read (a stack value, or a tee's first read) */
  const inTree = (u: AnyValue, i: number, v: AnyValue): boolean => {
    const tv = tee.get(v);
    return stack.has(v) || (tv !== undefined && tv.user === u && tv.slot === i);
  };
  /** whether operand i of u, v, reads or sets local l */
  const reads = (u: AnyValue, i: number, v: AnyValue, l: number): boolean =>
    local.get(v) === l || (inTree(u, i, v) && (v.args as AnyValue[]).some((a, j) => reads(v, j, a, l)));
  /** whether operand i of u, v, computes a (a tee in it sets a's local only when it runs) */
  const computes = (u: AnyValue, i: number, v: AnyValue, a: AnyValue): boolean =>
    inTree(u, i, v) && (v === a || (v.args as AnyValue[]).some((o, j) => computes(v, j, o, a)));
  // the locals live where each block's code starts (its start copies included), in the code before any hoisting
  const liveAt = (() => {
    const gen = new Map<AnyBlock, Set<number>>();
    const kill = new Map<AnyBlock, Set<number>>();
    for (const x of rpo) {
      const g = new Set<number>(),
        k = new Set<number>();
      const read = (l: number | undefined) => l !== undefined && !k.has(l) && g.add(l);
      const copy = (ms: Move[]) => {
        for (const m of ms) read(local.get(m.src));
        for (const m of ms) k.add(m.dst);
      };
      const e = startCopies.get(x);
      if (e) copy(moves(e));
      for (const v of x.values() as AnyValue[]) {
        if (v.kind === 'arg' || REMAT.has(v.kind)) continue;
        const ops = (v.op.terminator ? v.own : v.args) as AnyValue[];
        ops.forEach((a, i) => inTree(v, i, a) || read(local.get(a)));
        if (v.kind === 'jump') copy(moves((v.edges as Edge[])[0]));
        const l = local.get(v);
        if (l !== undefined) k.add(l);
      }
      gen.set(x, g);
      kill.set(x, k);
    }
    const live = new Map<AnyBlock, Set<number>>(rpo.map(x => [x, new Set(gen.get(x))]));
    for (let changed = true; changed; ) {
      changed = false;
      for (let i = rpo.length - 1; i >= 0; i--) {
        const x = rpo[i],
          inn = live.get(x)!,
          k = kill.get(x)!,
          n = inn.size;
        for (const y of x.succs as AnyBlock[]) for (const l of live.get(y)!) if (!k.has(l)) inn.add(l);
        if (inn.size !== n) changed = true;
      }
    }
    return live;
  })();
  for (const x of rpo) {
    const t = x.terminator!;
    if (!t.targets || new Set(t.targets).size < 2) continue;
    // (each target has x as its only predecessor: critical edges are split)
    const ways = (t.edges as Edge[]).map(({ block: y }) =>
      startCopies.has(y)
        ? { at: hoistedStart, y, ms: moves(startCopies.get(y)!) }
        : onlyJumps(y)
          ? { at: hoistedJump, y, ms: moves((y.terminator!.edges as Edge[])[0]) }
          : { at: null, y, ms: [] },
    );
    const all = ways.map(w => w.ms);
    const key = (m: Move) => `${m.dst} ${srcKey(m.src)}`;
    const keys = all.map(ms => new Set(ms.map(key)));
    /** m may be made before the branch: its source is a constant or a local, which the branch's operand does not
     * compute, and neither that operand nor the way's other copies read its destination */
    const early = (m: Move, ms: Move[]) =>
      srcKey(m.src) !== null &&
      !(t.own as AnyValue[]).some((o, i) => reads(t, i, o, m.dst) || computes(t, i, o, m.src)) &&
      ms.every(o => o.dst === m.dst || local.get(o.src) !== m.dst);
    const common = all[0].filter(m => keys.every(k => k.has(key(m))) && all.every(ms => early(m, ms)));
    const dsts = ways.map(() => new Set(common.map(m => m.dst)));
    let hoist = common;
    if (t.kind === 'br')
      for (const i of [0, 1]) {
        if (ways[i].at !== hoistedJump) continue;
        const rest = all[i].filter(m => !dsts[i].has(m.dst));
        const dead = liveAt.get(ways[1 - i].y)!;
        if (!rest.length || !rest.every(m => !dead.has(m.dst) && early(m, all[i]))) continue;
        hoist = [...common, ...rest];
        for (const m of rest) dsts[i].add(m.dst);
        break;
      }
    if (!hoist.length) continue;
    hoistAt.set(x, hoist);
    ways.forEach((w, i) => w.at?.set(w.y, dsts[i]));
  }

  // a block that only jumps on, its copies all coalesced away (a critical edge's block, usually): a branch to it is a
  // branch to where it jumps, so it is never written. Not a loop header, and not the dominator of its target (whose
  // block it would have to open)
  const tramp = new Map<AnyBlock, AnyBlock>();
  for (const y of rpo) {
    const t = y.terminator!;
    if (!jumpsOn(y) || startCopies.has(y)) continue;
    const e = (t.edges as Edge[])[0];
    const z = e.block;
    if (moves(e, hoistedJump.get(y)).length) continue;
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
  // The operands have already been built. Scope the origin to just this instruction.
  const valueInstr = (v: AnyValue, ...args: Node[]): Node => {
    const i = instrOf(v);
    if (!keepOrigins) return ins(i, ...args);
    b.origin(v);
    const node = ins(i, ...args);
    b.origin();
    return node;
  };
  /** a's value as operand i of u: its tree where it is computed (a stack value, or a tee's first read), else its local */
  const use = (u: AnyValue, i: number, a: AnyValue): Node =>
    !inTree(u, i, a) ? operand(a) : stack.has(a) ? tree(a) : ins({ op: 'local.tee', x: local.get(a)! }, tree(a));
  /** a's value read where it is already computed: a constant, or its local */
  const operand = (a: AnyValue): Node => {
    if (REMAT.has(a.kind)) return valueInstr(a);
    const l = local.get(a);
    if (l === undefined) throw new Error(`internal: ${fn.name}: ${a.ref} (${a.kind}) has no local and is not a stack value`);
    return b['local.get']({ local: l });
  };
  const tree = (v: AnyValue): Node => valueInstr(v, ...(v.args as AnyValue[]).map((a, i) => use(v, i, a)));
  const not = (c: Node): Node => (c.kind === 'instr' && c.attrs.ins.op === 'i32.eqz' && c.args.length === 1 ? c.args[0] : ins({ op: 'i32.eqz' }, c));
  const parallel = (ms: Move[]): Node[] => {
    if (ms.length === 1) return [b['local.set'](operand(ms[0].src), { local: ms[0].dst })];
    return [...ms.map(m => operand(m.src)), ...[...ms].reverse().map(m => ins({ op: 'local.set', x: m.dst }))];
  };
  const copies = (e: Edge, h?: ReadonlySet<number>): Node[] => parallel(moves(e, h));
  const code = (x: AnyBlock): Node[] => {
    const out: Node[] = [];
    const e = startCopies.get(x);
    if (e) out.push(...copies(e, hoistedStart.get(x)));
    for (const v of x.values() as AnyValue[]) {
      const k = v.kind;
      if (k === 'arg' || k === 'proj' || v.op.terminator || stack.has(v) || tee.has(v) || REMAT.has(k)) continue;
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
  // `next`: the block whose code the code being written falls into at its end (null: none, or not a block's)
  const branch = (x: AnyBlock, y: AnyBlock, next: AnyBlock | null): Node[] => {
    const l = dest(x, y);
    if (l === null) return doTree(y, next);
    // a forward branch to the code that follows is a fall-through
    const [from, to] = tramp.has(y) ? [y, tramp.get(y)!] : [x, y];
    return to === next && !back(from, to) ? [] : [b.br({ label: l })];
  };
  const terminator = (x: AnyBlock, next: AnyBlock | null): Node[] => {
    const t = x.terminator!;
    const edges = (t.edges ?? []) as Edge[];
    switch (t.kind) {
      case 'ret':
        return [b.return(...(t.args as AnyValue[]).map((a, i) => use(t, i, a)))];
      case 'trap':
      case 'unreachable':
        return [b.unreachable()];
      case 'jump':
        return [...copies(edges[0], hoistedJump.get(x)), ...branch(x, edges[0].block, next)];
    }
    // one target (a switch with only its default): its operand is read, then the edge is a jump's
    if (t.targets!.length === 1) return [...(t.own as AnyValue[]).map((a, i) => b.drop(use(t, i, a))), ...copies(edges[0]), ...branch(x, edges[0].block, next)];
    const h = hoistAt.get(x);
    return h ? [...parallel(h), ...choice(x, next)] : choice(x, next);
  };
  const choice = (x: AnyBlock, next: AnyBlock | null): Node[] => {
    const t = x.terminator!;
    const edges = (t.edges ?? []) as Edge[];
    switch (t.kind) {
      case 'br': {
        const c = use(t, 0, t.own[0]);
        const [yt, yf] = [edges[0].block, edges[1].block];
        const lt = dest(x, yt);
        if (lt !== null) return [b.br_if(c, { label: lt }), ...branch(x, yf, next)];
        const lf = dest(x, yf);
        if (lf !== null) return [b.br_if(not(c), { label: lf }), ...doTree(yt, next)];
        return [b.if(c, b.seq(...doTree(yt, yf)), b.seq(), { label: nextLabel++, type: '' }), ...doTree(yf, next)];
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
          let idx = use(t, 0, t.own[0]);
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

  const doTree = (x: AnyBlock, next: AnyBlock | null): Node[] => {
    const ys = labeledChildren(x);
    if (!headers.has(x)) return nodeWithin(x, ys, next);
    const l = nextLabel++;
    loopLabel.set(x, l);
    return [b.loop(...nodeWithin(x, ys, next), { label: l, type: '' })];
  };
  const nodeWithin = (x: AnyBlock, ys: AnyBlock[], next: AnyBlock | null): Node[] => {
    if (!ys.length) return [...code(x), ...terminator(x, next)];
    const [y, ...rest] = ys;
    const l = nextLabel++;
    blockLabel.set(y, l);
    return [b.blk(...nodeWithin(x, rest, y), { label: l, type: '' }), ...doTree(y, next)];
  };

  const body = doTree(fn.entry, null);
  const last = body[body.length - 1];
  // a return last in the body is its end
  if (last?.kind === 'return') body.splice(-1, 1, ...last.args);
  else if (results && !(last && ['br', 'br_table', 'unreachable'].includes(last.kind))) body.push(b.unreachable());
  return b.seq(...body);
}
