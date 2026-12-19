// legalize.ts — IR-to-IR passes on mid that a target asks for before selection or emission. Each keeps the IR
// executable (every op it adds has an eval), so the reference interpreter runs the legalized module and the spec suite
// checks the pass (apps/wasm: `npm run spec -- --legalize bounds`).
//
//   mid      mid → the Wasm subset the backends select from and the Wasm emitter writes (design §6): `ptr` becomes
//            i32, `global.addr` and `func.addr` constants (a static object's address in the offset of an access at an
//            `inbounds` index into it), frames `__stack_pointer` arithmetic with each frame laid out from the slots
//            that remain, facts are dropped, and the overflow predicates (`i32.add_overflow`, …) become sign tests.
//            The high multiplies (`i64.mulh_u`, `i64.mulh_s`) become four 32 × 32 products. A translated module is in
//            the subset already. `legalizeMidWith({ overflow: 'branches' })` keeps the predicates used only as branch
//            conditions, for a backend that selects them (x86-64: add and jo); `{ mulh: 'keep' }` keeps the high
//            multiplies, for a backend that has one (x86-64's mul and imul, AArch64's umulh and smulh).
//   bounds   an explicit `mem.check` before every load and store, for targets without a guard region (RV32 always,
//            x86-64's `ours-checked` build). The access itself is unchanged: on x86-64 the guard region stays. The
//            module is marked `meta.boundsChecked`: the interpreter then runs its accesses in strict mode (an access
//            out of bounds that no check covered is an error, not a trap), which is how the suite checks the passes
//            that remove checks.
//   checks   the bounds-check optimization (opt/checks.ts): merge, remove dominated checks, version loops; after
//            `bounds`.
//   unroll   unrolling of counted loops of one block (opt/unroll.ts); the x86-64 pipeline runs it before `bounds`.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { ARG_TYPE, MULH_OPS, OVERFLOW_OPS, accessWidth } from './ir.ts';
import { requireStandardMid } from './verify.ts';
import type { MidIR, MidType } from './ir.ts';
import { NUMERIC_FACTS } from './facts.ts';
import { LOADS, STORES } from './opcodes.ts';
import { checkOpt } from './opt/checks.ts';
import { unrollLoops } from './opt/unroll.ts';
import { vectorizeLoops } from './opt/vectorize.ts';

/** a `mem.check` before every load and store (scalar or SIMD), with the access's offset and width */
export const boundsChecks = tk
  .pass('bounds-checks')
  .doc({ summary: 'an explicit mem.check before every load and store (no guard region)' })
  .run(fn => {
    if (fn.module) fn.module.meta.boundsChecked = true;
    for (const v of fn.values() as AnyValue[]) {
      const bytes = accessWidth(v);
      if (bytes === undefined) continue;
      const b = fn.builder(v) as unknown as AnyBuilder;
      b['mem.check'](v.args[0], { offset: v.attrs.offset, bytes });
    }
  });

/** Keep original wasm32 accesses inside a fixed prefix before a transform adds private memory. */
export const fixedBounds = (length: number) => tk
  .pass('fixed-bounds')
  .doc({ summary: `trap when an original access crosses byte ${length} of memory` })
  .run(fn => {
    for (const v of [...fn.values()] as AnyValue[]) {
      const width = accessWidth(v);
      const copy = v.kind === 'memory.copy';
      if (width === undefined && !copy && v.kind !== 'memory.fill') continue;

      // Split before the access, so a bad copy cannot modify even its in-range prefix.
      const block = v.block!;
      const rest = fn.addBlock(`bounds.ok.${v.id}`, { after: block });
      const bad = fn.addBlock(`bounds.trap.${v.id}`, { after: rest });
      const values = block.values() as AnyValue[];
      for (const op of values.slice(values.indexOf(v))) op.moveTo(rest);
      const b = fn.builder(block) as unknown as AnyBuilder;
      const widen = (arg: AnyValue) => b['i64.extend_i32_u'](arg);
      const size = width === undefined ? widen(v.args[2]) : b['i64.const'](BigInt(v.attrs.offset >>> 0) + BigInt(width));
      const limit = b['i64.const'](BigInt(length));
      const outside = (arg: AnyValue) => b['i64.gt_u'](b['i64.add'](widen(arg), size), limit);
      const dst = outside(v.args[0]);
      b.br(copy ? b['i32.or'](dst, outside(v.args[1])) : dst, bad.to(), rest.to());
      (fn.builder(bad) as unknown as AnyBuilder).unreachable();
    }
  });

/** the shadow stack keeps 16-byte alignment (the wasm32 C ABI) */
const STACK_ALIGN = 16;
const alignUp = (n: number, a: number): number => Math.ceil(n / a) * a;
const LOAD_KINDS: ReadonlySet<string> = new Set(LOADS);
const STORE_KINDS: ReadonlySet<string> = new Set(STORES);
const legalType = (t: MidType): MidType => (t === 'ptr' ? 'i32' : t);
const legalTy = (ty: string): string => ty.split(',').map(t => legalType(t as MidType)).join(',');

/**
 * Lay out the frame of `enter` (a frame.enter) and replace it by `__stack_pointer` arithmetic (global `sp`): the
 * slots that remain, by falling alignment, at offsets from the frame pointer fp = sp - size, the size rounded up to
 * the stack's alignment (fp realigned when a slot needs more); frame.leave restores sp. A frame without slots touches
 * nothing.
 */
function layoutFrame(fn: any, enter: AnyValue, sp: number): void {
  const slots: AnyValue[] = [];
  const leaves: AnyValue[] = [];
  for (const u of new Set<AnyValue>(enter.uses)) {
    if (u.kind === 'stack.slot') {
      if (u.uses.length) slots.push(u);
      else u.erase();
    } else if (u.kind === 'frame.leave') leaves.push(u);
    else throw new Error(`legalize-mid: ${fn.name}: ${u.ref} (${u.kind}) uses the frame ${enter.ref}`);
  }
  slots.sort((a, b) => b.attrs.align - a.attrs.align);
  const offsets = new Map<AnyValue, number>();
  let size = 0,
    align = STACK_ALIGN;
  for (const s of slots) {
    size = alignUp(size, s.attrs.align);
    offsets.set(s, size);
    size += s.attrs.size;
    align = Math.max(align, s.attrs.align);
  }
  size = alignUp(size, STACK_ALIGN);
  const b = fn.builder(enter) as AnyBuilder;
  if (!slots.length) {
    // no slots remain (the optimizer removed them): the frame touches nothing
    for (const l of leaves) l.erase();
    enter.erase();
    return;
  }
  const sp0 = b['global.get']({ global: sp, ty: 'i32' });
  let fp = sp0;
  if (size) {
    fp = b['i32.sub'](sp0, b['i32.const'](size));
    if (align > STACK_ALIGN) fp = b['i32.and'](fp, b['i32.const'](-align));
    b['global.set'](fp, sp);
  }
  // A slot's address is not a value of its own that lives through the function (in a large function with many slots,
  // after inlining, those were spilled and reloaded): an access at it reads fp with the slot's offset added to its own
  // (fp + off stays in the memory, so the sum does not wrap: Wasm's memarg form), and any other use computes fp + off
  // in its own block, once per block (rematerialized next to its uses).
  for (const s of slots) {
    const off = offsets.get(s)!;
    if (!off) {
      s.replaceWith(fp);
      continue;
    }
    const here = new Map<unknown, AnyValue>();
    for (const u of [...new Set<AnyValue>(s.uses)]) {
      const access = (LOAD_KINDS.has(u.kind) || STORE_KINDS.has(u.kind)) && u.args[0] === s && u.args[1] !== s;
      if (access && (u.attrs.offset as number) + off <= 0xffffffff) {
        u.setArg(0, fp);
        u.setAttr('offset', (u.attrs.offset as number) + off);
        continue;
      }
      let a = here.get(u.block);
      if (!a) {
        // at the start of the use's block (in the frame's own block, after fp)
        const first = u.block === enter.block ? null : (u.block!.values() as AnyValue[]).find(v => v.kind !== 'arg')!;
        const c = first ? (fn.builder(first) as AnyBuilder) : b;
        here.set(u.block, (a = c['i32.add'](fp, c['i32.const'](off))));
      }
      for (let k = 0; k < u.args.length; k++) if (u.args[k] === s) u.setArg(k, a!);
    }
    s.erase();
  }
  for (const l of leaves) {
    if (size) {
      const c = fn.builder(l) as AnyBuilder;
      c['global.set'](align > STACK_ALIGN ? sp0 : c['i32.add'](fp, c['i32.const'](size)), sp);
    }
    l.erase();
  }
  enter.erase();
}

/**
 * An overflow predicate as ops of the Wasm subset: the two's-complement sign test of the wrapped sum or difference
 * (overflow when both operands differ in sign from the sum; when the operands differ in sign and the difference's
 * sign is not the left one's), and for a product the i64 product against its wrapped value (i32.mul, or the i64
 * product wrapped). The wrapped op is the one the block computes before the predicate when there is one (a checked
 * op's result: the front end makes it beside the predicate, and no GVN runs after legalization), else a new one.
 */
function expandOverflow(v: AnyValue): void {
  const [x, y] = v.args as AnyValue[];
  const order = v.block!.values() as AnyValue[];
  const at = order.indexOf(v);
  const earlier = (kind: string, args: AnyValue[]): AnyValue | undefined =>
    (args[0].uses as AnyValue[]).find(
      u => u.kind === kind && u.block === v.block && !u.attrs.nsw && !u.attrs.nuw && u.args.length === args.length && u.args.every((a, i) => a === args[i]) && order.indexOf(u) < at,
    );
  v.replaceWith((b: AnyBuilder) => {
    const op = (kind: string, ...args: AnyValue[]): AnyValue => earlier(kind, args) ?? b[kind](...args);
    const zero = () => b['i32.const'](0);
    if (v.kind === 'i32.add_overflow') {
      const r = op('i32.add', x, y);
      return b['i32.lt_s'](b['i32.and'](b['i32.xor'](x, r), b['i32.xor'](y, r)), zero());
    }
    if (v.kind === 'i32.sub_overflow') {
      const r = op('i32.sub', x, y);
      return b['i32.lt_s'](b['i32.and'](b['i32.xor'](x, y), b['i32.xor'](x, r)), zero());
    }
    const p = op('i64.mul', op('i64.extend_i32_s', x), op('i64.extend_i32_s', y));
    const r = earlier('i32.mul', [x, y]) ?? op('i32.wrap_i64', p);
    return b['i64.ne'](b['i64.extend_i32_s'](r), p);
  });
}

/**
 * A high multiply as ops of the Wasm subset: the four 32 × 32 products of the operands' halves, each exact in 64 bits,
 * summed with their carries (the high half of x·y as unsigned); for the signed one, minus y where x is negative and
 * minus x where y is negative (x·y as signed differs from the unsigned product by 2^64 times those).
 */
function expandMulh(v: AnyValue): void {
  const [x, y] = v.args as AnyValue[];
  v.replaceWith((b: AnyBuilder) => {
    const k = (n: bigint) => b['i64.const'](n);
    const lo = (a: AnyValue) => b['i64.and'](a, k(0xffffffffn));
    const hi = (a: AnyValue) => b['i64.shr_u'](a, k(32n));
    const [xl, xh, yl, yh] = [lo(x), hi(x), lo(y), hi(y)];
    const ll = b['i64.mul'](xl, yl),
      lh = b['i64.mul'](xl, yh),
      hl = b['i64.mul'](xh, yl),
      hh = b['i64.mul'](xh, yh);
    // the middle column: below 3 · 2^32, so its sum does not wrap
    const mid = b['i64.add'](b['i64.add'](hi(ll), lo(lh)), lo(hl));
    const u = b['i64.add'](b['i64.add'](hh, hi(lh)), b['i64.add'](hi(hl), hi(mid)));
    if (v.kind === 'i64.mulh_u') return u;
    const neg = (a: AnyValue, c: AnyValue) => b['i64.and'](b['i64.shr_s'](a, k(63n)), c);
    return b['i64.sub'](b['i64.sub'](u, neg(x, y)), neg(y, x));
  });
}

/** an overflow predicate whose every use is the condition of a branch (and only that operand of it) */
const onlyBranches = (v: AnyValue): boolean =>
  (v.uses as AnyValue[]).every(u => u.kind === 'br' && u.args[0] === v && u.args.indexOf(v, 1) < 0);

export interface LegalizeMidOptions {
  /**
   * the overflow predicates: expand every one (`'expand'`, the default), or keep those used only as branch
   * conditions (`'branches'`), for a backend that selects an arithmetic instruction and a branch on its overflow flag
   */
  overflow?: 'expand' | 'branches';
  /** the high multiplies: expand them (`'expand'`, the default), or keep them, for a backend that selects them */
  mulh?: 'expand' | 'keep';
}

/** mid → the Wasm subset (the header), with options: `legalizeMid` is `legalizeMidWith({})` */
export const legalizeMidWith = (opts: LegalizeMidOptions = {}) =>
  tk
    .pass('legalize-mid')
    .doc({ summary: 'mid to the Wasm subset: ptr to i32, symbols to constants, frames to __stack_pointer arithmetic, facts dropped, overflow predicates and high multiplies expanded' })
    .run(fn => legalizeFunction(fn, opts));

/** mid → the Wasm subset (the header): pointers, symbols, frames, facts, overflow predicates and high multiplies */
export const legalizeMid = legalizeMidWith();

function legalizeFunction(fn: unknown, opts: LegalizeMidOptions): void {
  const f = fn as any;
  requireStandardMid(f);
  const enters = (f.values() as AnyValue[]).filter(v => v.is('frame.enter'));
  if (enters.length) {
    const sp = f.module?.meta.stackPointer;
    if (sp === undefined) throw new Error(`legalize-mid: ${f.name} has a frame, but the module no meta.stackPointer`);
    for (const e of enters) layoutFrame(f, e, sp);
  }
  // an access to a static object at an index, `ptr.add(global.addr, x) {inbounds}` (or a chain of such sums, a row
  // and a column): every sum stays in the object, so x (the indices' sum) is in 0..size and does not wrap, and the
  // object's address joins the access's offset with x the address (Wasm's memarg, which the backends fold into the
  // instruction)
  // An access at the object's address itself reads address 0 with the object's address in its offset, a zero
  // shared by the block's accesses (main's form, and clang's: one register cleared instead of one address loaded
  // per access, statemate's flags).
  const chains: AnyValue[] = [];
  const zeros = new Map<unknown, AnyValue>();
  const sums = new Map<unknown, Map<string, AnyValue>>();
  for (const u of f.values() as AnyValue[]) {
    if (!LOAD_KINDS.has(u.kind) && !STORE_KINDS.has(u.kind)) continue;
    let p = u.args[0] as AnyValue;
    if (p.kind === 'global.addr') {
      const off = (u.attrs.offset as number) + (p.attrs.addr >>> 0);
      if (off > 0xffffffff) continue;
      let z = zeros.get(u.block);
      if (!z) zeros.set(u.block, (z = (f.builder(u) as AnyBuilder)['i32.const'](0)));
      u.setArg(0, z!);
      u.setAttr('offset', off);
      continue;
    }
    const idx: AnyValue[] = [];
    while (p.kind === 'ptr.add' && p.attrs.inbounds) {
      chains.push(p);
      idx.push(p.args[1] as AnyValue);
      p = p.args[0] as AnyValue;
    }
    if (p.kind !== 'global.addr' || !idx.length) continue;
    const off = (u.attrs.offset as number) + (p.attrs.addr >>> 0);
    if (off > 0xffffffff) continue;
    // one sum per block and indices: a load and the store back to it share their address (matmul's C[i][j] += …)
    const key = idx.map(x => x.id).join(',');
    let sum = sums.get(u.block)?.get(key);
    if (!sum) {
      const b = f.builder(u) as AnyBuilder;
      sum = idx.reduceRight((s: AnyValue | null, x) => (s ? b['i32.add'](s, x) : x), null)!;
      if (!sums.has(u.block)) sums.set(u.block, new Map());
      sums.get(u.block)!.set(key, sum);
    }
    u.setArg(0, sum);
    u.setAttr('offset', off);
  }
  // the address chains nothing reads any more, erased from their ends back (M3: a worklist, not a sweep per level)
  const inChain = new Set(chains);
  const dead = chains.filter(p => !p.erased && !p.uses.length);
  while (dead.length) {
    const p = dead.pop()!;
    if (p.erased || p.uses.length) continue;
    const args = p.args as AnyValue[];
    p.erase();
    for (const a of args) if (inChain.has(a) && !a.erased && !a.uses.length) dead.push(a);
  }
  for (const v of f.values() as AnyValue[]) {
    const k = v.kind,
      a = v.attrs;
    if (k === 'ptr.add') v.replaceWith((b: AnyBuilder) => b['i32.add'](v.args[0], v.args[1]));
    else if (k === 'ptr.fromint' || k === 'ptr.toint' || k === 'refine') v.replaceWith(v.args[0]);
    else if (k === 'spec.key' || k === 'spec.const' || k === 'spec.private') v.erase();
    else if (k === 'global.addr') v.replaceWith((b: AnyBuilder) => b['i32.const'](a.addr | 0));
    else if (k === 'func.addr') v.replaceWith((b: AnyBuilder) => b['i32.const'](a.index));
    else if (NUMERIC_FACTS.has(k) && (a.nsw || a.nuw || a.exact)) v.replaceWith((b: AnyBuilder) => b[k](...v.args));
    else if (LOAD_KINDS.has(k) && (a.volatile || a.nontrap))
      v.replaceWith((b: AnyBuilder) => b[k](v.args[0], { offset: a.offset, align: a.align }));
    else if (STORE_KINDS.has(k) && a.volatile) {
      (f.builder(v) as AnyBuilder)[k](v.args[0], v.args[1], { offset: a.offset, align: a.align });
      v.erase();
    } else if ((k === 'call' || k === 'call_indirect' || k === 'proj') && a.ty.split(',').includes('ptr'))
      v.replaceWith((b: AnyBuilder) => b[k](...v.args, { ...a, ty: legalTy(a.ty) }));
    else if (k === 'arg' && ARG_TYPE.get(v) === 'ptr') ARG_TYPE.set(v, 'i32');
  }
  // after the facts are dropped: an expansion reuses a plain op of its block, which must not be poison when it wraps
  for (const v of f.values() as AnyValue[])
    if (OVERFLOW_OPS.has(v.kind) && !(opts.overflow === 'branches' && onlyBranches(v))) expandOverflow(v);
    else if (MULH_OPS.has(v.kind) && opts.mulh !== 'keep') expandMulh(v);
  if (f.meta.params) f.meta.params = f.meta.params.map(legalType);
  if (f.meta.results) f.meta.results = f.meta.results.map(legalType);
  delete f.meta.paramFacts;
}

/** the legalizations, by the name the command lines use */
export const LEGALIZATIONS: Record<string, (ir: ModuleOf<MidIR>) => void> = {
  mid: ir => void ir.apply(legalizeMid),
  bounds: ir => void ir.apply(boundsChecks),
  checks: ir => void ir.apply(checkOpt),
  unroll: ir => void ir.apply(unrollLoops),
  vectorize: ir => void ir.apply(vectorizeLoops),
};
