import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Dominators, Fn, Loc, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { declaredParams } from '../ir.ts';
import type { LiteralValue } from '../program.ts';
import { feedbackOf } from '../feedback.ts';
import { fusedTypeof } from '../speculate.ts';
import { isNum, repOf } from '../numbers.ts';
import type { NumType, NumberTypes } from '../numbers.ts';
import { ARG_REP, ARITH, GENERIC_BINARY, GENERIC_UNARY } from '../tjs.ts';
import type { CheckKind, Rep, TjsIR } from '../tjs.ts';
import type { Access, PathAccess } from './access-plan.ts';
import { accessPlan, isCharCodeAt, knownCallOf, planOf, stringAddSite } from './access-plan.ts';
import { CONSTANT_KINDS, ignLiveness, opsOf, reachedFrom } from './liveness.ts';
import { literalKind, packedInitializers, staticElement } from './literals.ts';
import { buildResumes } from './resumes.ts';
import { IC_KINDS } from '../ic/context.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

// ---------------------------------------------------------------- ign to tjs
const BINARY_OPS = new Set([...Object.keys(GENERIC_BINARY), 'exp']);
const UNARY_OPS = new Set(Object.keys(GENERIC_UNARY));
const COMPARE_OPS = new Set(['eq', 'strict_eq', 'lt', 'gt', 'le', 'ge']);
/** the operators on doubles (operands converted by ToNumber), the bitwise ones on int32s (ToInt32), the orderings */
const F64_BINARY: Record<string, string> = { sub: 'float64_sub', mul: 'float64_mul', div: 'float64_div', mod: 'float64_mod' };
const I32_BINARY: Record<string, string> = { bitand: 'int32_and', bitor: 'int32_or', bitxor: 'int32_xor', shl: 'int32_shl', sar: 'int32_sar' };
const ORDER: Record<string, string> = { lt: 'lt', gt: 'gt', le: 'le', ge: 'ge' };

/** why a function is not compiled, and the op it stopped at (its bytecode instruction), when there is one */
export class Refusal extends Error {
  declare loc: Loc | null;
  constructor(message: string, loc: Loc | null = null) {
    super(message);
    this.loc = loc;
  }
}

/** the checked int32 op of a narrowed arithmetic op whose operands are int32s (CTK-JS-012 design-doc/01 §5.3) */
const CHECKED: Record<string, string> = {
  add: 'checked_int32_add',
  sub: 'checked_int32_sub',
  mul: 'checked_int32_mul',
  div: 'checked_int32_div',
  mod: 'checked_int32_mod',
  inc: 'checked_int32_add',
  dec: 'checked_int32_sub',
  neg: 'checked_int32_neg',
};

/** the checks a checked int32 op for ign op k needs, those a constant operand decides left out: a positive factor never
 * makes -0; a constant divisor other than 0 never divides by zero, other than -1 never overflows, and a positive one
 * never makes -0 of a quotient */
function checksOf2(k: string, x: V, y: V | undefined): CheckKind[] {
  const all = ARITH[CHECKED[k]].kinds;
  const c = (v: V | undefined): number | null => (v && (v.kind === 'smi' || v.kind === 'num') ? (v.attrs.value as number) : null);
  const cx = c(x);
  const cy = k === 'inc' || k === 'dec' ? 1 : c(y);
  return all.filter(ch => {
    if (k === 'mul' && ch === 'minus_zero') return !((cx !== null && cx > 0) || (cy !== null && cy > 0));
    if ((k === 'div' || k === 'mod') && ch === 'zero') return cy === null || cy === 0;
    if (k === 'div' && ch === 'overflow') return cy === null || cy === -1;
    if (k === 'div' && ch === 'minus_zero') return cy === null || cy <= 0;
    return true;
  });
}

/** One function to tjs. T0: the static types; T1: the same with a profile's narrowing (numbers.ts `narrowed`), which
 * makes the speculative region: each narrowed value guarded where it is defined, its bailout a jump to a resume block
 * that goes on in the generic region, translated with T0 (CTK-JS-012 design-doc/01 §5.1, §5.9). Without narrowed
 * values (T1 = T0, or none in this function) the function is its one region.
 *
 * `version.header`: the function's OSR version entered at that loop header (CTK-JS-022 design-doc/01 §4.2), named
 * `version.name`, T1 its widened types; `version.osrOf`: the OSR versions of f's loops, which f's generic region calls
 * at their headers (§4.1). */
export function wholeFunction(tjs: ModuleOf<TjsIR>, f: AnyFn, strict: boolean, blockContextLength: number, T0: NumberTypes, T1: NumberTypes, access: Access, version: { header?: Block; name?: string; osrOf?: ReadonlyMap<Block, string> } = {}): void {
  if (f.meta.resumeKind && !f.meta.mapsIterable) throw new Refusal('a resumable function');
  const packed = packedInitializers(f);
  const header = version.header ?? null;
  const refuse = (v: V, why: string): Refusal => new Refusal(`${v.loc ? `${v.loc.where} ${v.loc.text}: ` : ''}${why}`, v.loc);
  // a function with a direct entry takes its declared parameters as values, at their types' representations; the
  // others the uniform (closure, receiver, newTarget, argc, argv) (CTK-JS-013 design-doc/01 §3.4). The signature is
  // the static types' (design-doc §5.9)
  const isDirect = T0.direct.has(f.name);
  const declared = declaredParams(f) as V[];
  const paramReps: Rep[] = isDirect ? T0.params.get(f.name)!.map(repOf) : [];
  const resultRep: Rep = isDirect ? repOf(T0.results.get(f.name)!) : 'tagged';
  // the values of this function a profile narrowed: each the type it has without the narrowing
  const narrowed = new Map<V, NumType>();
  if (T1 !== T0) for (const [v, t] of T1.narrowed) if (v.fn === f) narrowed.set(v, t);
  const guardsCalls = T1 !== T0 && ([...T1.guardedCallees.keys()].some(c => c.fn === f) || [...T1.hotCalls].some(c => c.fn === f));
  // with a profile, every function without an exception handler (a guard splits a block: narrow.ts) has a speculative
  // region: its constructions call their targets directly (D6) and its new objects' additions are guarded (D7)
  const speculated = T1 !== T0 && !(f.values() as V[]).some(v => v.kind === 'catch_branch');
  const live = narrowed.size || guardsCalls || speculated || header ? ignLiveness(f) : null;
  // an OSR version's parameters (§4.2): closure, receiver (converted), f's declared parameters at f's representations,
  // then the values the generic region's block for the header takes, at the static types' representations
  const entering = header ? [...(header.params as V[]), ...live!.liveIn(header)] : [];
  const sigReps: Rep[] = header ? ['tagged', 'tagged', ...(isDirect ? paramReps : declared.map((): Rep => 'tagged')), ...entering.map(x => repOf(T0.of(x)))]
    : isDirect ? ['tagged', 'tagged', ...paramReps] : ['tagged', 'tagged', 'tagged', 'int32', 'int32'];
  const names = header ? ['closure', 'receiver', ...declared.map((_, i) => `a${i}`), ...entering.map((_, i) => `v${i}`)]
    : isDirect ? ['closure', 'receiver', ...declared.map((_, i) => `a${i}`)] : ['closure', 'receiver', 'new_target', 'argc', 'argv'];
  const fn = tjs.fn(header ? version.name! : f.name, names, (b0: unknown, closure: V, receiver0: V, ...rest: V[]) => {
    const b = b0 as B;
    const [, argc, argv] = isDirect || header ? [] : rest;
    if (f.meta.mapsIterable) {
      b.ret(b.runtime_call(rest[0], argc, argv, { builtin: 'JSMapIterable' }));
      return;
    }
    // the function's parameters, which every block of both regions sees
    const fnOut = new Map<V, V>();
    const [igClosure, igReceiver] = f.params as V[];
    fnOut.set(igClosure, closure);
    // a sloppy function that uses `this` sees the global object for undefined and null (an OSR version's caller passes
    // it converted)
    fnOut.set(igReceiver, !header && !strict && !f.meta.strict && igReceiver.uses.length ? b.runtime_call(receiver0, { builtin: 'ConvertReceiver' }) : receiver0);
    if (isDirect || header) declared.forEach((p, i) => fnOut.set(p, rest[i]));
    else declared.forEach((p, i) => fnOut.set(p, b.argument(argc, argv, { index: i })));
    // ign's argv parameter: only rest_args and arguments_object read it, from the call's argc and argv
    if (f.meta.argv) fnOut.set((f.params as V[])[f.params.length - 1], b.oddball_constant({ which: 'undefined' }));
    // the region being built: its types, and the tjs value of each ign value (the speculative region's blocks share one
    // map, as dominance allows; each block of the generic region has its own, from its parameters)
    let T = T1;
    let generic = false;
    let out = new Map<V, V>();
    // an OSR version's blocks: those its header reaches; its entry block converts the values it is given (§4.2)
    const rpo = header ? reachedFrom(header) : (tk.std.depthFirst(f).rpo as Block[]);
    const entry = b.current as Block;
    const start = new Map<Block, Block>();
    for (const blk of rpo as Block[]) {
      const t = blk === f.entry && !header ? entry : (b.block(blk.name) as Block);
      start.set(blk, t);
      const ps = b.params(t, blk.params.length) as V[];
      (blk.params as V[]).forEach((p, i) => {
        ARG_REP.set(ps[i], repOf(T.of(p)));
        out.set(p, ps[i]);
      });
    }
    const value = (v: V): V => {
      const r = out.get(v) ?? fnOut.get(v);
      if (r) return r;
      if (generic && CONSTANT_KINDS.has(v.kind)) return remake(v);
      throw new Error(`${f.name}: ${v.kind} has no tjs value`);
    };
    /** x (a tjs value) at representation `to`; `num`: the types prove it a Number (a tagged one then converts without
     * ToNumber). Conversions to a double from a tagged value that may be anything run ToNumber (valueOf: effects) */
    // the function's parameters: their representations (fn.meta.reps is set when the body is built)
    const paramRep = new Map<V, Rep>([closure, receiver0, ...rest].map((p, i) => [p, sigReps[i]!]));
    const repIn = (x: V): Rep => paramRep.get(x) ?? (x.rep as Rep);
    const convert = (x: V, to: Rep, num: boolean): V => {
      const from = repIn(x);
      if (from === to) return x;
      if (to === 'tagged') return from === 'int32' ? b.int32_to_tagged(x) : from === 'float64' ? b.float64_to_tagged(x) : b.bit_to_tagged(x);
      if (to === 'float64') return from === 'int32' ? b.int32_to_float64(x) : from === 'tagged' ? (num ? b.number_to_float64(x) : b.to_float64(x)) : b.to_float64(b.bit_to_tagged(x));
      if (to === 'int32') return b.float64_to_int32(convert(x, 'float64', num));
      if (to === 'bit') return from === 'int32' ? b.int32_to_bit(x) : from === 'float64' ? b.float64_to_bit(x) : b.generic_to_boolean(x);
      throw new Error(`${f.name}: no conversion from ${from} to ${to}`);
    };
    // the conversions without effects, made once per block (a box is a new HeapNumber; a later use in the same block,
    // which it dominates, takes the same one)
    const made = new Map<Block, Map<V, Map<Rep, V>>>();
    const conv = (v: V, to: Rep): V => {
      const x = value(v);
      if (repIn(x) === to) return x;
      const num = isNum(T.of(v));
      if (to !== 'tagged' && repIn(x) === 'tagged' && !num) return convert(x, to, num);
      const here = made.get(b.current as Block) ?? new Map<V, Map<Rep, V>>();
      made.set(b.current as Block, here);
      const byRep = here.get(v) ?? new Map<Rep, V>();
      here.set(v, byRep);
      let r = byRep.get(to);
      if (!r) byRep.set(to, (r = convert(x, to, num)));
      return r;
    };
    const tagged = (v: V): V => conv(v, 'tagged');
    const f64 = (v: V): V => conv(v, 'float64');
    const i32v = (v: V): V => conv(v, 'int32');
    const bit = (v: V): V => conv(v, 'bit');
    const undef = (): V => b.oddball_constant({ which: 'undefined' });
    const str = (s: string): V => b.string_constant({ value: s });
    const i32 = (n: number): V => b.int32_constant({ value: n });
    const call = (builtin: string, ...args: V[]): V => b.runtime_call(...args, { builtin });
    /** a new object of the speculative region, which virtual.ts may make virtual (CTK-JS-017 D7): followed by its
     * addition guard, with no keys yet, whose bailout goes on before the op that allocates it */
    const speculativeObject = (o: V, callee: V | null = null): V => {
      if (!generic && live) b.addition_guard(...(callee ? [callee] : []), bailoutState(null), { keys: '' });
      return o;
    };
    /** a literal's value (CTK-JS-004 design-doc/01 §5.3): the object allocated with the root map of literals of its
     * size, then each property defined in order; an array of its length, then each element stored; nested literals
     * first; a computed value (stored by the code after the literal) undefined until then */
    const literal = (lv: LiteralValue, v: V): V => {
      if (lv.kind === 'computed' || lv.kind === 'hole') return undef();
      if (lv.kind === 'object') {
        const o = lv.nullProto ? call('JSNewObject', i32(1)) : access.ics && lv.properties.length <= 4 ? speculativeObject(b.empty_object()) : call('JSAllocateObjectLiteral', i32(lv.properties.length));
        // each property a definition site of its own (an addition from the literal's root map, cached when compiled
        // code may: CTK-JS-007)
        for (const [k, x] of lv.properties) {
          const value = literal(x, v);
          if (access.ics) b.named_store(o, value, { key: k, entries: 1, inline: 1, kinds: IC_KINDS.transition, define: 1 });
          else call('JSDefineOwn', o, str(k), value);
        }
        return o;
      }
      if (lv.kind === 'array') {
        // Avoid expanding constant tables into a graph of allocation and
        // store calls. The image holds only immutable recipes, never JS arrays.
        if (!access.ics && lv.elements.some(e => e.kind === 'array' && staticElement(e))) {
          // A dynamic row must not disqualify its constant neighbours. Leave
          // placeholders in this tagged array and fill them by the normal path.
          const elements: LiteralValue[] = lv.elements.map(e => staticElement(e) ? e : { kind: 'computed' });
          const a = call('JSCloneArrayLiteral', b.array_recipe({ elements }));
          lv.elements.forEach((e, i) => {
            if (elements[i].kind === 'computed' && e.kind !== 'computed')
              call('JSStoreLiteralElement', a, i32(i), literal(e, v));
          });
          return a;
        }
        const kind = literalKind(lv.elements);
        const a = call('JSAllocateArrayLiteral', i32(lv.elements.length), i32(kind));
        if (packed.allocations.has(v)) return a;
        lv.elements.forEach((e, i) => {
          if (e.kind !== 'hole') call('JSStoreLiteralElement', a, i32(i), literal(e, v));
        });
        return a;
      }
      const x = lv.value;
      if (typeof x === 'number') return b.tagged_constant({ value: x });
      if (typeof x === 'string') return str(x);
      if (typeof x === 'boolean') return b.oddball_constant({ which: String(x) });
      if (x === null) return b.oddball_constant({ which: 'null' });
      throw refuse(v, 'bigint is not compiled yet (a BigInt in a literal: CTK-JS-006)');
    };
    /** a constant's value in the generic region's block being built */
    const remake = (v: V): V => {
      const ty = T.of(v);
      const k = v.kind;
      const r =
        k === 'str' ? str(v.attrs.value)
        : k === 'oddball' ? (ty === 'bool' ? b.bit_constant({ value: v.attrs.which === 'true' ? 1 : 0 }) : b.oddball_constant({ which: v.attrs.which }))
        : ty === 'int32' ? i32(v.attrs.value)
        : ty === 'number' ? b.float64_constant({ value: v.attrs.value })
        : b.tagged_constant({ value: v.attrs.value });
      out.set(v, r);
      return r;
    };
    const at = { blk: f.entry as Block, i: 0 };
    const { genericBlock, osrCall, siteOf, bailoutState, resumeState, finish } = buildResumes({
      b, f, at, T0, live, osrOf: version.osrOf, resultRep, value, repIn, conv,
      callArgs: () => [closure, fnOut.get(igReceiver)!, ...declared.map(p => fnOut.get(p)!)],
      enter: values => { out = values; },
      translate: (blk, from, until) => translate(blk, from, until),
    });
    const edge = (e: { block: Block; args: V[] }) =>
      generic
        ? (osrCall(e.block) ?? genericBlock(e.block)).to(...e.args.map((x, j) => conv(x, repOf(T0.of((e.block.params as V[])[j])))), ...live!.liveIn(e.block).map(x => conv(x, repOf(T0.of(x)))))
        : start.get(e.block)!.to(...e.args.map((x, j) => conv(x, repOf(T.of((e.block.params as V[])[j])))));

    /** a narrowed value's guard: x converted from the representation of its type without the narrowing to its narrowed
     * one */
    const guard = (x: V, to: NumType, state: V): V => {
      const from = repIn(x);
      const rep = repOf(to);
      if (from === 'float64' && rep === 'int32') return b.checked_float64_to_int32(x, state);
      if (from === 'tagged' && rep === 'int32') return b.untag_int32(x, state);
      if (from === 'tagged' && rep === 'float64') return b.untag_float64(x, state);
      if (from === 'tagged' && rep === 'bit') return b.untag_bit(x, state);
      throw new Error(`${f.name}: no guard from ${from} to ${rep}`);
    };
    /** the direct call of a function of the program (CTK-JS-013 design-doc/01 §3.4): its direct entry, the arguments
     * at its parameters' representations (undefined for a missing one, an extra one dropped), or its uniform entry,
     * called directly; a call the profile saw run often, in the speculative region, is one tjs inlines (CTK-JS-017 D4) */
    // `receiver`: a construction's new object (CTK-JS-017 D6) instead of the call's receiver; `valueOf`: the op's value
    // made of the call's (a construction's object)
    const callDirect = (v: V, target: string, receiver: V | null = null, valueOf: (c: V) => V = c => c): V => {
      const [x, y] = v.args as V[];
      const args = v.args.slice(2) as V[];
      const r = receiver ?? tagged(y);
      if (!T.direct.has(target)) return valueOf(b.call_direct(tagged(x), r, ...args.map(tagged), { target, rep: 'tagged', hot: 0 }));
      const ps = T.params.get(target)!.map(repOf);
      const passed = ps.map((r, i) => (i < args.length ? conv(args[i], r) : r === 'tagged' ? undef() : (() => { throw new Error(`${f.name}: a missing argument of ${target} at ${r}`); })()));
      const hot = !generic && T.hotCalls.has(v);
      const c = b.call_direct(tagged(x), r, ...passed, { target, rep: repOf(T.results.get(target)!), hot: hot ? 1 : 0 });
      const value = valueOf(c);
      if (hot) {
        // where a copy of the callee inlined here goes on after a bailout in it (inline.ts): this function's generic
        // region after the call, with the op's value; a bailout state after the call, named by the call
        out.set(v, value);
        c.setAttr('resume', bailoutState(v).attrs.to);
      }
      return value;
    };
    /** whether the op being translated is in a speculative region whose slow paths bail out (CTK-JS-018 §4.6): a
     * function with a profile and no exception handler, outside its generic region */
    const speculative = (): boolean => !generic && speculated && live !== null;
    /** whether the op's slow path bails out (§4.6): in a speculative region, not at a failed site, not in an OSR
     * version (CTK-JS-022 §4.3: there the slow paths are generic arms) */
    const slowBails = (v: V): boolean => speculative() && !access.widened && !access.failed.has(siteOf(v));
    // A switch tests the same SSA value against successive literals. Keep the proof at its
    // first use (earlier effects must run), and never carry it across an unchecked join.
    const checkedStrings = new Map<V, { block: Block; checked: V }[]>();
    let stringDom: Dominators<Block> | undefined;
    const checkedString = (x: V): V => {
      const checks = checkedStrings.get(x) ?? [];
      for (const c of checks) {
        stringDom ??= tk.std.dominators(f);
        if (stringDom.dominates(c.block, at.blk)) return c.checked;
      }
      const checked = b.check_internalized_string(x, bailoutState(null));
      checks.push({ block: at.blk, checked });
      checkedStrings.set(x, checks);
      return checked;
    };
    const stringSite = (v: V): boolean => {
      if (!slowBails(v)) return false;
      const s = feedbackOf(access.fp, v);
      return s?.op === 'strict_eq' && s.operands?.length === 1 && s.operands[0] === 'string';
    };
    /** a slow path's bailout (§4.6): a state before the op, as the op's last argument, and its `bail` attribute */
    const bail = (): V[] => (slowBails(opsOf(at.blk)[at.i]!) ? [bailoutState(null)] : []);
    const bailAttr = (): { bail?: number } => (slowBails(opsOf(at.blk)[at.i]!) ? { bail: 1 } : {});
    /** a named access a profiled run never reached (its function ran, the site did not; not a failed site) */
    const unreached = (v: V): boolean => {
      if (!access.profiled || access.widened || access.failed.has(siteOf(v)) || v.attrs.key === 'length') return false;
      const s = feedbackOf(access.fp, v);
      return !s || s.count === 0;
    };
    /** R3's method loads (CTK-JS-018 §6.2): the plan of a load the call after it dispatches, and the state before the load */
    const methods = new Map<V, { plan: PathAccess[]; state: V }>();
    /** a method call o.k(…) R3 dispatches: the load's only use is the call right after it, with o as the receiver; its
     * profile gives each receiver map a function of the program as a prototype's constant */
    const methodCall = (v: V): PathAccess[] | null => {
      if (!speculative() || !access.ics || access.widened) return null;
      const [call] = v.uses as V[];
      if (v.uses.length !== 1 || call!.kind !== 'call' || call!.args[0] !== v || call!.args[1] !== v.args[0] || (call!.args as V[]).indexOf(v, 1) >= 0) return null;
      if (opsOf(at.blk)[at.i + 1] !== call || access.failed.has(siteOf(call!))) return null;
      const plan = planOf(access, v, siteOf(v));
      return plan && plan.every(p => p.kind === 'const') ? plan : null;
    };
    /** whether every receiver a load's profile saw had its key as an own data property of a known map */
    const ownData = (v: V): boolean => {
      const s = feedbackOf(access.fp, v);
      const rs = s?.receivers ?? [];
      if (!s || !rs.length || s.megamorphic) return false;
      return rs.every(r => {
        if (r.map === undefined || (r.holder ?? (s.holders?.length === 1 ? s.holders[0] : undefined)) !== 'own') return false;
        const t = access.maps[r.map]?.transitions.find(([k]) => k === v.attrs.key);
        return !!t && !((t[1] as number) & 8);
      });
    };
    const translateOp = (v: V): void => {
      const k = v.kind;
      b.origin(v);
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      const a = (i: number): V => tagged(v.args[i] as V);
      // a narrowed value is made at the type it has without the narrowing, then guarded
      const guarded = !generic && narrowed.has(v);
      const ty = guarded ? narrowed.get(v)! : T.of(v);
      // the value at its type's representation (a tagged result of a Number type, `**`'s, converts without a check)
      const set = (r: V) => out.set(v, convert(r, repOf(ty), isNum(ty)));
      const condition = (_v: V, c: V): void => void set(c);
      const [x, y] = v.args as V[];
      const tx = x ? T.of(x) : 'none';
      const ty2 = y ? T.of(y) : 'none';
      // a narrowed int32 arithmetic op on int32s: the checked op, which bails out before it (with its operands)
      if (guarded && T.of(v) === 'int32' && k in CHECKED && tx === 'int32' && (k === 'inc' || k === 'dec' || k === 'neg' || ty2 === 'int32')) {
        const op = CHECKED[k];
        const operands = k === 'inc' || k === 'dec' ? [i32v(x), i32(1)] : k === 'neg' ? [i32v(x)] : [i32v(x), i32v(y)];
        out.set(v, b[op](...operands, bailoutState(null), { checks: checksOf2(k, x, y).join(',') }));
        return;
      }
      if (k === 'smi' || k === 'num') set(ty === 'int32' ? i32(v.attrs.value) : ty === 'number' ? b.float64_constant({ value: v.attrs.value }) : b.tagged_constant({ value: v.attrs.value }));
      else if (k === 'str') set(str(v.attrs.value));
      else if (k === 'oddball') set(ty === 'bool' ? b.bit_constant({ value: v.attrs.which === 'true' ? 1 : 0 }) : b.oddball_constant({ which: v.attrs.which }));
      // ---- numbers (CTK-JS-013 design-doc/01 §3.2, §3.3): unboxed where the types say so; each operand that may be
      // anything is converted by ToNumber, in operand order
      else if ((k === 'add' || k === 'sub') && ty === 'int32') set(b[k === 'add' ? 'int32_add' : 'int32_sub'](i32v(x), i32v(y)));
      else if (k === 'add' && isNum(tx) && isNum(ty2)) set(b.float64_add(f64(x), f64(y)));
      else if (k in F64_BINARY) set(b[F64_BINARY[k]](f64(x), f64(y)));
      else if (k in I32_BINARY) set(b[I32_BINARY[k]](i32v(x), i32v(y)));
      else if (k === 'shr') set(b.uint32_to_float64(b.int32_shr_logical(i32v(x), i32v(y))));
      else if (k === 'inc' && ty === 'int32') set(b.int32_add(i32v(x), i32(1)));
      else if (k === 'inc' || k === 'dec') set(b[k === 'inc' ? 'float64_add' : 'float64_sub'](f64(x), b.float64_constant({ value: 1 })));
      else if (k === 'neg' && isNum(tx)) set(b.float64_neg(f64(x)));
      else if (k === 'bitnot') set(b.int32_xor(i32v(x), i32(-1)));
      else if (k === 'to_number' || k === 'to_numeric') set(tx === 'int32' ? value(x) : f64(x));
      else if (k in ORDER && tx === 'int32' && ty2 === 'int32') condition(v, b[`int32_${ORDER[k]}`](i32v(x), i32v(y)));
      else if (k in ORDER && (isNum(tx) || isNum(ty2))) condition(v, b[`float64_${ORDER[k]}`](f64(x), f64(y)));
      else if ((k === 'eq' || k === 'strict_eq') && tx === 'int32' && ty2 === 'int32') condition(v, b.int32_eq(i32v(x), i32v(y)));
      else if ((k === 'eq' || k === 'strict_eq') && isNum(tx) && isNum(ty2)) condition(v, b.float64_eq(f64(x), f64(y)));
      // ---- generic
      else if (k === 'add' && access.ics && stringAddSite(access, v)) set(b.string_add(a(0), a(1), ...bail(), bailAttr()));
      else if (BINARY_OPS.has(k)) set(b.generic_binary(a(0), a(1), { operator: k }));
      else if (UNARY_OPS.has(k)) set(b.generic_unary(a(0), { operator: k }));
      else if (k === 'strict_eq' && (x.kind === 'str' || y.kind === 'str') && stringSite(v)) {
        const literal = x.kind === 'str' ? 0 : 1;
        condition(v, b.string_identity(checkedString(a(1 - literal)), a(literal)));
      }
      else if (COMPARE_OPS.has(k)) condition(v, b.generic_compare(a(0), a(1), { operator: k }));
      else if (k === 'ref_eq') {
        const t = fusedTypeof(v);
        condition(v, t ? b.generic_typeof_is(tagged(t.of), { literal: t.literal }) : b.generic_compare(a(0), a(1), { operator: 'strict_eq' }));
      } else if (k === 'typeof') {
        // only its fused uses (typeof x === 'literal') need no string
        if ((v.uses as V[]).every(u => u.kind === 'ref_eq' && fusedTypeof(u))) return;
        set(call('Typeof', a(0)));
      } else if (k === 'is') condition(v, b.generic_is(a(0), { which: v.attrs.which }));
      else if (k === 'to_boolean') condition(v, bit(v.args[0] as V));
      else if (k === 'not') condition(v, b.bit_not(bit(v.args[0] as V)));
      else if (k === 'to_string') set(call('ToString', a(0)));
      else if (k === 'to_name') set(call('ToName', a(0)));
      else if (k === 'throw_if_hole') call('JSThrowIfHole', a(0), str(v.attrs.key));
      // ---- globals, contexts, closures
      else if (k === 'global_get' && accessPlan(access, v)) set(b.global_load(...bail(), { key: v.attrs.key, inside_typeof: v.attrs.inside_typeof ? 1 : 0, ...bailAttr() }));
      else if (k === 'global_get') set(v.attrs.inside_typeof ? call('JSLoadGlobalInsideTypeof', str(v.attrs.key)) : call('LoadGlobal', str(v.attrs.key)));
      else if (k === 'global_set') call('JSStoreGlobal', str(v.attrs.key), a(0));
      else if (k === 'context') set(call('FunctionContext', a(0)));
      else if (k === 'ctx_new') set(call('AllocateContext', a(0), i32(v.attrs.slots < 0 ? blockContextLength : 2 + v.attrs.slots)));
      else if (k === 'ctx_get') set(b.load_context_slot(a(0), { depth: v.attrs.depth, slot: v.attrs.slot }));
      else if (k === 'ctx_set') call('StoreContextSlot', a(0), i32(v.attrs.depth), i32(v.attrs.slot), a(1));
      else if (k === 'template_object') set(call('JSGetTemplateObject', b.template_site({ site: v.attrs.site, raw: v.attrs.raw, cooked: v.attrs.cooked })));
      else if (k === 'class_builder' && v.attrs.publicMethods) set(call('JSClassBuilder'));
      else if (k === 'closure') set(b.create_closure(a(0), { target: v.attrs.target }));
      // ---- objects (CTK-JS-004 design-doc/01 §5)
      else if (k === 'new_object') set(access.ics && !v.attrs.null_proto ? speculativeObject(b.empty_object()) : call('JSNewObject', i32(v.attrs.null_proto ? 1 : 0)));
      else if (k === 'new_array') set(call('JSNewArray'));
      else if (k === 'object_literal') set(literal({ kind: 'object', properties: v.attrs.properties, nullProto: !!v.attrs.null_proto }, v));
      else if (k === 'array_literal') set(literal({ kind: 'array', elements: v.attrs.elements }, v));
      else if (k === 'clone_object') set(call('CloneObject', a(0), i32(v.attrs.flags)));
      else if (k === 'instance_of') set(call('InstanceOf', a(0), a(1)));
      else if (k === 'to_object') set(call('ToObject', a(0)));
      else if (k === 'for_in_keys') set(call('ForInEnumerate', a(0)));
      else if (k === 'for_in_length') set(call('ForInLength', a(0)));
      else if (k === 'for_in_continue') condition(v, b.generic_compare(a(0), a(1), { operator: 'lt' }));
      else if (k === 'for_in_next') set(call('ForInNext', a(0), a(1), a(2)));
      else if (k === 'for_in_step') set(b.generic_unary(a(0), { operator: 'inc' }));
      else if ((k === 'rest_args' || k === 'arguments_object') && isDirect) throw new Error(`${f.name}: ${k} in a function with a direct entry`);
      else if (k === 'rest_args') set(call('CreateRestParameter', argc, argv, i32(v.attrs.from)));
      else if (k === 'arguments_object') set(call('CreateUnmappedArguments', argc, argv));
      else if (k === 'runtime' && v.attrs.target === 'DefineAccessorPropertyUnchecked') set(call('JSDefineAccessor', a(0), a(1), a(2), a(3), a(4)));
      else if (k === 'runtime' && v.attrs.target === '_CopyDataProperties') set(call('JSCopyDataProperties', a(0), a(1)));
      else if (k === 'runtime' && v.attrs.target === 'HaveSameMap') set(call('JSHaveSameMap', a(0), a(1)));
      else if (k === 'runtime' && v.attrs.target === 'ThrowIteratorResultNotAnObject') set(call('JSThrowIteratorResultNotAnObject', a(0)));
      else if (k === 'runtime' && v.attrs.target === 'ThrowPatternAssignmentNonCoercible') set(call('JSThrowPatternAssignmentNonCoercible', a(0)));
      else if (k === 'runtime' && v.attrs.target === '_CopyDataPropertiesWithExcludedPropertiesOnStack') {
        const keys = call('JSNewArray');
        for (let i = 1; i < v.args.length; i++) call('JSArrayPush', keys, a(i));
        set(call('JSCopyDataPropertiesExcluding', a(0), keys));
      }
      // R3 (CTK-JS-018 §6): a method load whose only use is the call that follows it is made by that call's dispatch
      else if (k === 'get_named' && methodCall(v)) methods.set(v, { plan: methodCall(v)!, state: bailoutState(null) });
      // a named access the training run never reached, in the speculative region: a bailout (CTK-JS-018 §4.6, V8's
      // soft deoptimization); the rest of the ign block is unreachable code, which simplify removes
      else if ((k === 'get_named' || k === 'set_named') && speculative() && access.ics && unreached(v)) {
        b.branch('deopt', [bailoutState(null)], []);
        b.at(b.block('unreached') as Block);
        if (k === 'get_named') set(undef());
      } else if ((k === 'get_named' || k === 'set_named' || k === 'define_own') && accessPlan(access, v)) {
        const p = accessPlan(access, v)!;
        // R1's plan (CTK-JS-018 §4.5): access.ts splits the op into a map check (with this state) and field accesses
        const plan = speculative() && k !== 'define_own' ? planOf(access, v, siteOf(v)) : null;
        const attrs = { key: v.attrs.key, entries: p.entries, inline: p.inline, kinds: p.kinds, ...(plan ? { plan: JSON.stringify(plan) } : {}) };
        // an access left to its inline cache whose every receiver had key as an own data property: a miss bails out
        // instead of running a getter, so that nothing it does is unknown to maps.ts (CTK-JS-018 §4.6)
        const dataOnly = !plan && k === 'get_named' && speculative() && !access.widened && ownData(v);
        const state = plan || dataOnly ? [bailoutState(null)] : [];
        if (k === 'get_named') set(b.named_load(a(0), ...state, { ...attrs, length: p.length, ...(dataOnly ? bailAttr() : {}) }));
        else b.named_store(a(0), a(1), ...state, { ...attrs, define: k === 'define_own' ? 1 : 0 });
      } else if ((k === 'get_keyed' || k === 'set_keyed') && accessPlan(access, v)) {
        // an int32 index stays one (the fast path takes it as it is)
        const key = T.of(y) === 'int32' ? i32v(y) : a(1);
        // R1e: an access whose profile saw no index out of bounds and no hole bails out on a miss (CTK-JS-018 §4.6)
        const s = speculative() && !access.widened ? feedbackOf(access.fp, v) : undefined;
        const inBounds = !!s?.count && !s.outOfBounds && !s.hole;
        const extra = inBounds ? bail() : [];
        const attrs = inBounds ? bailAttr() : {};
        // `doubles`: 0 at a load that bails out on a miss and whose profile saw no double (lowerKeyedLoad's `double`)
        if (k === 'get_keyed') set(b.keyed_load(a(0), key, ...extra, { doubles: inBounds && !s.results?.includes('heapnumber') ? 0 : 1, ...attrs }));
        else b.keyed_store(a(0), key, a(2), ...extra, attrs);
      }
      else if (k === 'get_named') set(call('GetProperty', a(0), str(v.attrs.key)));
      else if (k === 'set_named') call('JSSetNamed', a(0), str(v.attrs.key), a(1));
      else if (k === 'get_keyed') set(call('JSGetKeyed', a(0), a(1)));
      else if (k === 'set_keyed') call('JSSetKeyed', a(0), a(1), a(2));
      else if (k === 'define_own') call('JSDefineOwn', a(0), str(v.attrs.key), a(1));
      else if (k === 'define_own_keyed') {
        const index = packed.stores.get(v);
        if (index !== undefined) call('JSStoreLiteralElement', a(0), i32(index), a(2));
        else call(v.attrs.set_name ? 'JSDefineOwnKeyedSetName' : 'JSDefineOwnKeyed', a(0), a(1), a(2));
      }
      else if (k === 'delete') set(call('JSDelete', a(0), a(1), i32(v.attrs.strict ? 1 : 0)));
      else if (k === 'has') set(call('JSHas', a(0), a(1)));
      // ---- calls
      // `s.charCodeAt(i)`: the built-in's work inline when the callee is it (CTK-JS-007 design-doc/01 §5.7)
      else if (k === 'call' && !generic && methods.has(x)) {
        // R3: a map dispatch on the receiver, an edge per map; each edge's block reads the cell's constant (the method)
        // and goes to its function's arm, which calls it directly (inline.ts inlines it, knowing the receiver's maps);
        // no map of the profile: a bailout before the method's load, which the generic region makes again
        const { plan, state } = methods.get(x)!;
        const rep = repOf(ty);
        const join = b.block('dispatched') as Block;
        const [r] = b.params(join, 1) as V[];
        ARG_REP.set(r, rep);
        const o = tagged(y);
        const byFn = new Map<string, Block>();
        const edges: Block[] = [];
        for (const p of plan) {
          if (!byFn.has(p.fn!)) {
            const arm = b.block('method') as Block;
            ARG_REP.set((b.params(arm, 1) as V[])[0]!, 'tagged');
            byFn.set(p.fn!, arm);
          }
          edges.push(b.block('method_map') as Block);
        }
        const els = b.block('no_method') as Block;
        COLD.set(els, true);
        b.branch('map_dispatch', [o], [...edges.map(e => e.to()), els.to()], { paths: plan.map(p => p.map).join(';') });
        plan.forEach((p, i) => {
          b.at(edges[i]!);
          b.jump(byFn.get(p.fn!)!.to(b.cell_constant({ path: p.map, key: x.attrs.key, function: p.fn })));
        });
        b.at(els);
        b.branch('deopt', [state], []);
        for (const [fn, arm] of byFn) {
          b.at(arm);
          out.set(x, (arm.params as V[])[0]!);
          b.jump(join.to(convert(callDirect(v, fn), rep, isNum(ty))));
        }
        b.at(join);
        out.set(v, r);
      }
      else if (k === 'call' && access.ics && isCharCodeAt(v)) set(b.char_code_at(a(0), a(1), T.of(v.args[2] as V) === 'int32' ? i32v(v.args[2] as V) : a(2), ...bail(), bailAttr()));
      // a known built-in's call (CTK-JS-015 design-doc/01 §5): its work directly when the callee is it
      else if (k === 'call' && access.ics && knownCallOf(access, T, v)) {
        const known = knownCallOf(access, T, v)!;
        const args = (v.args as V[]).slice(2);
        const values = known.work === 'f64.sqrt' ? [f64(args[0]!)] : args.map((_, i) => a(i + 2));
        set(b.known_call(a(0), a(1), ...values, ...bail(), { work: known.work, ...bailAttr() }));
      }
      else if (k === 'call' && T.callees.has(v)) set(callDirect(v, T.callees.get(v)!));
      else if (k === 'call' && !generic && T.guardedCallees.has(v) && !access.failed.has(siteOf(v))) {
        // the functions a profile saw the call call (CTK-JS-017 D3): the callee compared with each one's closures and
        // that one called directly; none of them, the generic call, in a cold block. The results join at the
        // representation of their types' join; the fallback's tagged result is guarded to it (a bailout after the call,
        // which the call does not run again)
        const rep = repOf(ty);
        const join = b.block('called') as Block;
        const [r] = b.params(join, 1) as V[];
        ARG_REP.set(r, rep);
        const callee = tagged(x);
        for (const target of T.guardedCallees.get(v)!) {
          const arm = b.block('call_target') as Block;
          const next = b.block('not_target') as Block;
          b.br(b.closure_is(callee, { target }), arm.to(), next.to());
          b.at(arm);
          const c = callDirect(v, target);
          b.jump(join.to(convert(c, rep, isNum(ty))));
          b.at(next);
        }
        // none of them: a bailout before the call, which the generic region makes (CTK-JS-018 §5.3, Q3: the speculative
        // region is never rejoined after a generic call); outside a speculative region, the generic call
        COLD.set(b.current as Block, true);
        if (speculative() && !access.widened) b.branch('deopt', [bailoutState(null)], []);
        else {
          let c = b.call_js(...(v.args as V[]).map(tagged));
          if (rep !== 'tagged') {
            out.set(v, c);
            c = guard(c, ty, bailoutState(v));
          }
          b.jump(join.to(c));
        }
        b.at(join);
        out.set(v, r);
      } else if (k === 'call') set(b.call_js(...(v.args as V[]).map(tagged)));
      // `new F(…)` of a known F, or of the functions a profile saw constructed (CTK-JS-017 D6): per target, the callee
      // compared with its closures, the new object allocated inline from its initial map, F's direct entry called with
      // it, and the result an object F returned, or the new object; anything else Construct, in a cold block
      else if (k === 'construct' && !generic && live && access.ics && v.args[0] === v.args[1] && [...(T.callees.has(v) ? [T.callees.get(v)!] : (T.guardedCallees.get(v) ?? []))].some(t => T.direct.has(t))) {
        const targets = (T.callees.has(v) ? [T.callees.get(v)!] : T.guardedCallees.get(v)!).filter(t => T.direct.has(t));
        const callee = tagged(x);
        const arms: [Block, string][] = [];
        for (const target of targets) {
          const arm = b.block('construct_target') as Block;
          const next = b.block('not_construct_target') as Block;
          b.br(b.closure_is(callee, { target }), arm.to(), next.to());
          arms.push([arm, target]);
          b.at(next);
        }
        // none of them: Construct, and the function goes on in its generic region after the op (a bailout that S7
        // counts), so that one target's new object reaches the code after the op through no join (D7)
        COLD.set(b.current as Block, true);
        out.set(v, b.construct_js(...(v.args as V[]).map(tagged)));
        b.branch('deopt', [bailoutState(v)], []);
        const join = arms.length > 1 ? (b.block('constructed') as Block) : null;
        const [r] = join ? (b.params(join, 1) as V[]) : [];
        if (r) ARG_REP.set(r, 'tagged');
        for (const [arm, target] of arms) {
          b.at(arm);
          const o = speculativeObject(b.new_receiver(callee), callee);
          const value = callDirect(v, target, o, c => (c.rep === 'tagged' ? b.construct_result(c, o) : o));
          if (join) b.jump(join.to(value));
          else set(value);
        }
        if (join) {
          b.at(join);
          set(r!);
        }
      }
      // new: Construct (a built-in constructor makes its object; a function written in JavaScript gets one of its initial
      // map)
      else if (k === 'construct') set(b.construct_js(...(v.args as V[]).map(tagged)));
      // ---- spread and iteration (runtime/iterate.rtq): the arguments before the spread one in an array, then what
      // the spread one yields
      else if (k === 'call_spread' || k === 'construct_spread') {
        const list = call('JSNewArray');
        for (let i = 2; i < v.args.length - 1; i++) call('JSArrayPush', list, a(i));
        const args = call('JSSpreadArguments', list, a(v.args.length - 1));
        set(call(k === 'call_spread' ? 'JSCallSpread' : 'JSConstructSpread', a(0), a(1), args));
      } else if (k === 'array_from') set(call('CreateArrayFromIterable', a(0)));
      else if (k === 'get_iterator') set(call('GetIterator', a(0)));
      else if (k === 'regexp') set(call('JSCreateRegExpLiteral', str(v.attrs.pattern), str(v.attrs.flags)));
      // ---- exceptions
      else if (k === 'caught') set(b.take_exception());
      else if (k === 'raise') b.raise(a(0));
      else if (k === 'swap_message') set(undef());
      else if (k === 'throw') b.branch('throw', [a(0)], []);
      // ---- control
      else if (k === 'jump') b.jump(edge(v.edges[0]));
      else if (k === 'br') b.br(bit(v.own[0] as V), edge(v.edges[0]), edge(v.edges[1]));
      else if (k === 'switch') {
        const cases = v.attrs.cases as number[];
        b.switch(tagged(v.own[0] as V), cases.map((c, i) => [c, edge(v.edges[i])]), edge(v.edges[cases.length]));
      } else if (k === 'ret') b.ret(conv(v.own[0] as V, resultRep));
      else throw refuse(v, `${k}${v.kind === 'runtime' ? ` ${v.attrs.target}` : ''} is not compiled yet`);
      // any other narrowed value: guarded after its op, which a bailout does not run again
      if (guarded && out.has(v)) out.set(v, guard(out.get(v)!, T.of(v), bailoutState(v)));
    };
    /** the ops of an ign block from the i-th on (before the `until`-th), in the region being built */
    const translate = (blk: Block, from: number, until = Infinity): void => {
      const ops = opsOf(blk);
      for (let i = from; i < Math.min(ops.length, until); i++) {
        at.blk = blk;
        at.i = i;
        // translate.ts splits immediately after a protected operation. Mid branches to its handler
        // from inside the operation, so convert the pre-throw live values before emitting it.
        // The normal edge, unlike the handler, can depend on the result.
        const next = ops[i + 1];
        if (next?.kind === 'catch_branch') {
          const handler = edge(next.edges[0]);
          translateOp(ops[i]);
          b.origin(next);
          b.branch('catch_branch', [], [handler, edge(next.edges[1])]);
          i++;
          continue;
        }
        translateOp(ops[i]);
      }
    };
    const rpoIndex = new Map((rpo as Block[]).map((x, i) => [x, i]));
    // an OSR version's entry (CTK-JS-022 §4.2): the constants its blocks use from before the header made again; each
    // value it is given converted to the widened types' representation, a narrower one by a guard whose bailout goes on
    // in this version's generic region at the header with the values as given; then the header
    if (header) {
      b.at(entry);
      at.blk = header;
      at.i = 0;
      const reached = new Set(rpo);
      for (const blk of rpo)
        for (const v of opsOf(blk))
          for (const x of [...(v.args as V[]), ...((v.own ?? []) as V[]), ...((v.edges ?? []) as { args: V[] }[]).flatMap(e => e.args)])
            if (CONSTANT_KINDS.has(x.kind) && !reached.has(x.block as Block) && !out.has(x)) remake(x);
      const given = rest.slice(declared.length);
      const enter = (x: V, p: V, site: V | null): V => {
        const to = repOf(T.of(x));
        const from = repIn(p);
        if (from === to) return p;
        const narrows = to === 'int32' ? from !== 'int32' : (to === 'float64' || to === 'bit') && from === 'tagged';
        return narrows ? guard(p, T.of(x), resumeState(header, 0, entering, given, siteOf(site), null)) : convert(p, to, isNum(T.of(x)));
      };
      for (const p of declared) if (narrowed.has(p)) out.set(p, enter(p, fnOut.get(p)!, null));
      const entered = entering.map((x, j) => enter(x, given[j]!, x));
      const n = header.params.length;
      live!.liveIn(header).forEach((x, j) => out.set(x, entered[n + j]!));
      b.jump(start.get(header)!.to(...entered.slice(0, n)));
    }
    for (const blk of rpo as Block[]) {
      b.at(start.get(blk)!);
      // the narrowed parameters: guarded at the entry, which bails out to the generic region's entry
      if (blk === f.entry && declared.some(p => narrowed.has(p))) {
        at.blk = blk;
        at.i = 0;
        const state = bailoutState(null, true);
        for (const p of declared) if (narrowed.has(p)) out.set(p, guard(fnOut.get(p)!, T.of(p), state));
      }
      // R2c: a loop header's state at its entry, which resumes the generic region at the header (CTK-JS-018 §5.2)
      if (speculative() && opsOf(blk).length && (blk.preds as Block[]).some(p => rpoIndex.get(p)! >= rpoIndex.get(blk)!)) {
        at.blk = blk;
        at.i = 0;
        b.loop_entry(bailoutState(null));
      }
      translate(blk, 0);
    }
    generic = true;
    T = T0;
    finish();
    b.origin();
    b.loc(null);
  });
  fn.meta.reps = sigReps;
  fn.meta.result = resultRep;
  fn.meta.direct = isDirect || !!header;
  fn.meta.name = f.name;
  // an OSR version: the header it is entered at (CTK-JS-022)
  if (header) fn.meta.osr = header.name;
  fn.meta.key = f.meta.key;
  fn.meta.bytecodeSize = f.meta.bytecodeSize;
}
