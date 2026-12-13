import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { COLD, typedParams } from '@go-go-golems/ctk-mid';
import { Image } from '../image.ts';
import { BINARY_BUILTIN, CHECK_TESTS, COMPARE_BUILTIN, MID, TYPEOF_CODES, UNARY_BUILTIN } from '../lower.ts';
import { checkedRuntime, fieldOffset, runtimeClass } from '../rtq/classes.ts';
import { HEAP_NUMBER_MAP, TAGGING, isSmiNumber, root } from '../rtq/heap.ts';
import type { Rt } from '../rtq/lib.ts';
import { tagged } from '../rtq/gc.ts';
import { emitDispatch } from '../ssr-dispatch.ts';
import { keyedBailout } from '../maps.ts';
import { KNOWN_BY_WORK } from '../known.ts';
import { ARG_REP, ARITH, checksOf } from '../tjs.ts';
import type { Rep } from '../tjs.ts';
import { callName, directName, midOf } from './abi.ts';
import { ALL_LOAD_KINDS, onlyInt32 } from './access-plan.ts';
import { arrayRecipe } from './literals.ts';
import type { SsrSelections } from './program.ts';
import type { Cell } from './cells.ts';
import { F64_MID, float64Mod, float64ToInt32, numberToFloat64 } from './numbers.ts';
import type { IcContext, StoredValue } from '../ic/context.ts';
import { lowerNamedLoad, lowerNamedStore } from '../ic/named.ts';
import { lowerGlobalLoad } from '../ic/global.ts';
import { lowerKeyedLoad, lowerKeyedStore } from '../ic/indexed.ts';
import { lowerCharCodeAt, lowerStringAdd } from '../ic/strings.ts';
import { lowerAdditionGuard, lowerConstruct, lowerEmptyObject, lowerNewReceiver, receiverRange } from '../ic/construct.ts';
import type { CellRef } from '../ic/fields.ts';
import { cellHit, cellWord, lowerCheckMaps, lowerLoadField, lowerStoreField, lowerStoreTransition } from '../ic/fields.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

// Exceptions (design-doc/01 §5.7): an op that may throw returns the `exception` root (or, with a machine result, leaves
// pending_exception set); after it, a test branches to the handler when the op is inside a try (ign ends such a block
// with `catch_branch handler, continuation`) and otherwise to the function's cold propagation block, which returns the
// `exception` root to the caller.

/** tjs ops whose value is never a number: stored, it needs no Double field's or double element's path (CTK-JS-015: an
 * object literal's definitions of strings, functions and objects stay small) */
const NOT_NUMBERS = new Set(['string_constant', 'oddball_constant', 'bit_to_tagged', 'create_closure', 'empty_object']);
const NOT_NUMBER_BUILTINS = new Set(['JSAllocateObjectLiteral', 'JSAllocateArrayLiteral', 'JSNewObject', 'JSNewArray', 'JSCreateRegExpLiteral', 'CreateClosure', 'Typeof']);
/** the ign ops a block of the generic region makes again where it needs them, rather than take them as parameters */

export interface WholeLowering {
  selections: SsrSelections;
  sfiOf: (target: string) => number;
  image: Image;
  /** the program's functions in tjs, by name (a direct call's callee: whether it has a direct entry) */
  fns: Map<string, AnyFn>;
  /** forced bailouts: whether guard number n fails whatever its value */
  forced: ((n: number) => boolean) | null;
  /** the guards lowered so far (their numbers) */
  guards: { n: number };
  /** S7's counters (a ByteArray of the image: an int32 per bailout state), and each state's number */
  counters: number | null;
  stateIndex: Map<V, number>;
  /** the inline caches (CTK-JS-007): the feedback vector, and each site's first entry */
  ic: IcContext;
  icAt: Map<V, number>;
  /** inline caches and the fast paths that go with them (CTK-JS-007), off with --no-ics */
  ics: boolean;
  /** each function's map cells by profile map id (CTK-JS-018 §3.3), and each check's or dispatch's set of cells (an image
   * FixedArray of their indices, for FillMapCell) */
  cellsOf: Map<AnyFn, Map<string, Cell>>;
  sets: Map<V, number>;
}

export function lowerWholeBody(rt: Rt, f: AnyFn, params: V[], w: WholeLowering): void {
  const b = rt.b as B;
  const m = rt.module;
  const throws = checkedRuntime().throws;
  const out = new Map<V, V>();
  // values of representation tagged are roots for the collector's root pass (rtq/gc.ts)
  (f.params as V[]).forEach((p, i) => out.set(p, p.rep === 'tagged' ? tagged(params[i]) : params[i]));
  // the blocks in reverse postorder, then the resume blocks and the generic region (CTK-JS-014), which tjs reaches only
  // through the bailout_state of a guard; they use only their parameters and the entry block's values
  const { rpo: reached } = tk.std.depthFirst(f);
  const rpo = [...(reached as Block[]), ...(f.blocks as Block[]).filter(x => !(reached as Block[]).includes(x))];
  const start = new Map<Block, Block>();
  for (const blk of rpo as Block[]) {
    const mb = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
    if (COLD.has(blk)) COLD.set(mb, true);
    start.set(blk, mb);
    const ps = typedParams(b, mb, (blk.params as V[]).map(p => midOf(m, ARG_REP.get(p) as Rep)));
    (blk.params as V[]).forEach((p, i) => out.set(p, ps[i]));
  }
  const of = (v: V): V => {
    const r = out.get(v);
    if (!r) throw new Error(`${f.name}: ${v.kind} has no mid value`);
    return r;
  };
  const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(of));
  let propagate: Block | null = null;
  let conts = 0;
  // what the function returns when it throws: the `exception` root, or with an untagged result a zero (the pending
  // exception says it threw; CTK-JS-013 design-doc/01 §3.4)
  const result = f.meta.result as Rep;
  const thrown = (): V => (result === 'tagged' ? rt.root('exception') : result === 'float64' ? rt.float64(0) : rt.int32(0));
  /** the handler edge of the block being lowered, when it ends with catch_branch */
  let handler: (() => unknown) | null = null;
  /** after an op that may have thrown: to the handler, or out of the function */
  const guard = (threw: V): void => {
    const cont = b.block(`ok${++conts}`) as Block;
    if (handler) b.br(threw, handler(), cont.to());
    else {
      if (!propagate) {
        propagate = b.block('propagate') as Block;
        COLD.set(propagate, true);
      }
      b.br(threw, propagate.to(), cont.to());
    }
    b.at(cont);
  };
  const threwTagged = (r: V): V => rt.compareTagged('eq', r, rt.root('exception'));
  /** the map cells of a check's or dispatch's paths (CTK-JS-018 §3.3) */
  const cellsFor = (fn: AnyFn, v: V): Map<string, CellRef> => {
    const mine = w.cellsOf.get(fn)!;
    return new Map((v.attrs.paths as string).split(/[;,]/).map(p => [p, mine.get(p)!]));
  };
  const cellRefs = (v: V): CellRef[] => [...cellsFor(f, v).values()];
  /** a guard (CTK-JS-014): to the resume block its bailout_state names, with the state's values, when c is not zero */
  const bailIf = (c0: V, state: V, counted = true): void => {
    const c = counted && w.forced?.(w.guards.n++) ? rt.int32(1) : c0;
    const cont = b.block(`ok${++conts}`) as Block;
    if (COLD.has(b.current as Block)) COLD.set(cont, true);
    const resume = start.get(f.block(state.attrs.to as string))!.to(...(state.args as V[]).map(of));
    if (w.counters === null) b.br(c, resume, cont.to());
    else {
      // S7: the state's counter incremented on the way to its resume block
      const count = b.block(`count${conts}`) as Block;
      COLD.set(count, true);
      b.br(c, count.to(), cont.to());
      b.at(count);
      const at = rt.element(rt.taggedConst(w.counters), fieldOffset('ByteArray', 'bytes'), rt.int32(4 * w.stateIndex.get(state)!), 1);
      rt.store(at, 'i32', b['i32.add'](rt.load(at, 'i32'), rt.int32(1)));
      b.jump(resume);
    }
    b.at(cont);
  };
  /** a slow path's bailout (CTK-JS-018 §4.6): always to the state's resume block; `x` the value the code that follows
   * (unreached) takes */
  const bailOut = (state: V, x: V): V => {
    bailIf(rt.int32(1), state, false);
    return x;
  };
  /** whether forced bailouts make the next guard fail (a check whose every path must then bail out) */
  const forcedNext = (): boolean => !!w.forced?.(w.guards.n++);
  /** 1 when the double d is not the int32 i (NaN, a fraction, out of range, or -0) */
  const notInt32 = (d: V, i: V): V =>
    b['i32.or'](b['f64.ne'](b['f64.convert_i32_s'](i), d), b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](d), b['i64.const'](0n))));
  /** a call of a builtin; when it may throw, the test after it */
  const builtin = (name: string, ...args: V[]): V => {
    const r = rt.call(name, ...args);
    if (throws.has(name)) guard(m.sig(name).results[0] === m.tagged ? threwTagged(r) : rt.hasPending());
    return r;
  };
  const constant = (x: number): V => {
    if (isSmiNumber(x)) return rt.taggedConst(x * 2 ** 32);
    return rt.taggedConst(w.image.number(x));
  };
  const eq = (x: V, t: V): V => rt.compareTagged('eq', x, t);
  // Only use after ruling out a Smi. Both string encodings have canonical maps.
  const canonical = (x: V): V => {
    const map = rt.loadMap(x);
    return b['i32.or'](eq(map, rt.root('InternalizedOneByteString')), eq(map, rt.root('InternalizedTwoByteString')));
  };
  const IS: Record<string, (x: V) => V> = {
    null: x => eq(x, rt.oddball('null')),
    undefined: x => eq(x, rt.oddball('undefined')),
    nullish: x => b['i32.or'](eq(x, rt.oddball('null')), eq(x, rt.oddball('undefined'))),
    true: x => eq(x, rt.oddball('true')),
    false: x => eq(x, rt.oddball('false')),
    receiver: x => {
      const kind = rt.call('TypeofKind', x);
      return b['i32.or'](b['i32.eq'](kind, rt.int32(4)), b['i32.eq'](kind, rt.int32(5)));
    },
  };
  // ---- doubles (CTK-JS-015 design-doc/01 §3.4): a narrowed load (keyed_load or Math.sqrt's known_call, then its
  // untag_float64 guard with nothing but its bailout state between them) is lowered as one, so that a double element's
  // double needs no box (a Double field's is R1's load_field, CTK-JS-018); a
  // double boxed only to be stored (float64_to_tagged whose every use is a store's value: named_store, keyed_store, and
  // R1's store_field and store_transition, CTK-JS-021) is boxed by the store, on the paths that need a tagged value
  const fusedLoads = new Map<V, V>();
  const storedDoubles = new Set<V>();
  for (const blk of f.blocks as Block[]) {
    const vs = blk.values() as V[];
    vs.forEach((v, i) => {
      if ((v.kind === 'keyed_load' || (v.kind === 'known_call' && v.attrs.work === 'f64.sqrt')) && w.ics) {
        const u = (v.uses as V[]).find(x => x.kind === 'untag_float64');
        if (!u || !(v.uses as V[]).every(x => x === u || (x.kind === 'bailout_state' && x === u.args[1]))) return;
        const j = vs.indexOf(u);
        if (j > i && vs.slice(i + 1, j).every(x => x.kind === 'bailout_state')) fusedLoads.set(v, u);
      }
      const storedAt = (x: V): number => (x.kind === 'named_store' || x.kind === 'store_field' || x.kind === 'store_transition' ? 1 : x.kind === 'keyed_store' ? 2 : -1);
      if (v.kind === 'float64_to_tagged' && w.ics && v.uses.length && (v.uses as V[]).every(x => storedAt(x) >= 0 && x.args[storedAt(x)] === v && x.args.indexOf(v) === storedAt(x))) storedDoubles.add(v);
    });
  }
  const fusedUntags = new Map<V, ReturnType<Rt['label']>>();
  const dispatched = w.selections.dispatch !== undefined ? new Set<V>() : undefined;
  /** a stored value: a double boxed by the store, a value known to be a Smi (an int32 tagged: a Smi with the i64
   * tagging; a Smi constant), or a tagged value */
  const stored = (x: V): StoredValue =>
    storedDoubles.has(x) ? { f64: of(x.args[0] as V) }
    : (x.kind === 'int32_to_tagged' && TAGGING.type === 'i64') || (x.kind === 'tagged_constant' && isSmiNumber(x.attrs.value)) ? { smi: of(x) }
    : NOT_NUMBERS.has(x.kind) || (x.kind === 'runtime_call' && NOT_NUMBER_BUILTINS.has(x.attrs.builtin as string)) ? { other: of(x) }
    : { tagged: of(x) };
  for (const blk of rpo as Block[]) {
    b.at(start.get(blk)!);
    const term = blk.terminator as V | undefined;
    handler = term && term.kind === 'catch_branch' ? () => edge(term.edges[0]) : null;
    for (const v of blk.values() as V[]) {
      const k = v.kind;
      if (k === 'arg') continue;
      if (storedDoubles.has(v)) continue;
      b.origin(v);
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      let r: V | undefined;
      const a = (i: number): V => of(v.args[i] as V);
      if (k === 'int32_constant') r = rt.int32(v.attrs.value);
      else if (k === 'tagged_constant') r = constant(v.attrs.value);
      else if (k === 'oddball_constant') r = v.attrs.which === 'hole' ? rt.root('the_hole') : rt.oddball(v.attrs.which);
      else if (k === 'string_constant') r = rt.taggedConst(w.image.string(v.attrs.value));
      else if (k === 'array_recipe') r = rt.taggedConst(arrayRecipe(w.image, v.attrs.elements));
      else if (k === 'template_site') {
        const { site, raw, cooked } = v.attrs;
        r = rt.taggedConst(w.image.named_('template:' + site, () => w.image.fixedArray([
          root('undefined'), ...[...raw, ...cooked].map(s => s === null ? root('undefined') : w.image.string(s)),
        ])));
      }
      else if (k === 'argument') r = rt.argument(a(0), a(1), rt.int32(v.attrs.index));
      else if (k === 'generic_binary') r = builtin(BINARY_BUILTIN[v.attrs.operator], a(0), a(1));
      else if (k === 'generic_unary') r = builtin(UNARY_BUILTIN[v.attrs.operator], a(0));
      else if (k === 'check_internalized_string') {
        // Training sees JavaScript strings, including noncanonical strings. On a miss
        // resume before the comparison so that GenericStrictEqual can compare content.
        const x = a(0);
        const state = v.args[1] as V;
        bailIf(rt.isSmi(x), state);
        bailIf(b['i32.eqz'](canonical(x)), state, false);
        r = x;
      }
      else if (k === 'branch_internalized') {
        const heap = b.block(`string${++conts}`);
        b.br(rt.isSmi(a(0)), edge(v.edges[1]), heap.to());
        b.at(heap);
        b.br(canonical(a(0)), edge(v.edges[0]), edge(v.edges[1]));
      }
      else if (k === 'string_identity') r = rt.compareTagged('eq', a(0), a(1));
      else if (k === 'generic_compare') r = builtin(COMPARE_BUILTIN[v.attrs.operator], a(0), a(1));
      else if (k === 'generic_to_boolean') r = builtin('ToBoolean', a(0));
      else if (k === 'generic_is') r = IS[v.attrs.which](a(0));
      else if (k === 'generic_typeof_is') {
        const kind = rt.call('TypeofKind', a(0));
        r = (TYPEOF_CODES[v.attrs.literal] ?? []).reduce((acc: V, code) => b['i32.or'](acc, b['i32.eq'](kind, rt.int32(code))), rt.int32(0));
      } else if (k === 'bit_to_tagged') r = rt.booleanFrom(a(0));
      else if (k === 'bit_not') r = b['i32.eqz'](a(0));
      else if (k === 'runtime_call' && v.attrs.builtin === 'ConvertReceiver') {
        // a sloppy function's `this`: a JS receiver is its own, tested inline; the builtin (cold) for undefined, null
        // and primitives. Every inlined sloppy method starts with one (CTK-JS-017: sched's loop ran 14 of these calls)
        const x = a(0);
        const done = rt.label('receiver', [m.tagged]);
        const object = rt.label('receiver_object');
        const convert = rt.label('convert_receiver');
        rt.markCold(convert);
        rt.branch(rt.isSmi(x), convert, object);
        rt.bind(object);
        const [r0, r1] = receiverRange();
        const same = rt.label('receiver_same');
        rt.branch(rt.inRange(rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType')), r0, r1), same, convert);
        rt.bind(same);
        rt.goto(done, x);
        rt.bind(convert);
        rt.goto(done, builtin('ConvertReceiver', x));
        r = rt.bind(done)[0];
      } else if (k === 'runtime_call') {
        const name = v.attrs.builtin as string;
        if (m.sig(name).results[0] !== m.tagged) throw new Error(`${f.name}: runtime_call ${name} does not give a tagged value`);
        r = builtin(name, ...(v.args as V[]).map(of));
      } else if (k === 'iteration_guard') {
        // A slow call can return true and mutate the receiver. Keep the
        // descriptor proof separate from the observed JavaScript result.
        const slow = rt.label('no_field');
        const done = rt.label('descriptor', [m.tagged]);
        rt.markCold(slow);
        rt.branchOut(rt.compareTagged('ne', a(0), rt.taggedConst(w.ic.functionOf('FunctionPrototypeCall'))), slow);
        rt.branchOut(rt.compareTagged('ne', a(1), rt.taggedConst(w.ic.functionOf('ObjectPrototypeHasOwnProperty'))), slow);
        rt.goto(done, v.args.length === 6 ? builtin('IterationStableField', a(2), a(3), a(4), a(5))
          : builtin('IterationField', a(2), a(3), a(4)));
        rt.bind(slow);
        rt.goto(done, rt.root('the_hole'));
        r = rt.bind(done)[0];
      } else if (k === 'guarded_own_call') {
        const slow = rt.label('ordinary_call');
        const done = rt.label('own', [m.tagged]);
        rt.markCold(slow);
        rt.branchOut(eq(a(4), rt.root('the_hole')), slow);
        rt.goto(done, rt.oddball('true'));
        rt.bind(slow);
        const c = rt.callJS(a(0), a(1), [a(2), a(3)]);
        guard(threwTagged(c));
        rt.goto(done, c);
        r = rt.bind(done)[0];
      } else if (k === 'call_js') {
        const [callee, receiver, ...args] = (v.args as V[]).map(of);
        r = rt.callJS(callee, receiver, args);
        guard(threwTagged(r));
      } else if (k === 'construct_js') {
        const [callee, newTarget, ...args] = (v.args as V[]).map(of);
        // with the caches on, `new F` of an ordinary constructor allocates inline and calls F (CTK-JS-007 §5.8)
        r = w.ics ? lowerConstruct(rt, callee, newTarget, args, threwTagged, () => rt.callWithArguments('Construct', [callee, newTarget], args)) : rt.callWithArguments('Construct', [callee, newTarget], args);
        guard(threwTagged(r));
      } else if (k === 'call_direct') {
        const target = v.attrs.target as string;
        const args = (v.args as V[]).map(of);
        if (w.fns.get(target)!.meta.direct) {
          r = rt.call(directName(target), ...args);
          guard(v.rep === 'tagged' ? threwTagged(r) : rt.hasPending());
        } else {
          const [callee, receiver, ...rest] = args;
          r = rt.callWithArguments(callName(target), [callee, receiver, rt.oddball('undefined')], rest);
          guard(threwTagged(r));
        }
      }
      // ---- guards (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9)
      else if (k === 'bailout_state') continue;
      else if (k === 'closure_is') {
        // whether x is a closure of the target (CTK-JS-018 R4): not a Smi, a JSFunction, its `shared` the target's
        // SharedFunctionInfo; inline, whatever mid's inliner would do with a call
        const x = a(0);
        const done = rt.label('closure_is', ['i32']);
        const object = rt.label('closure_object');
        const fn = rt.label('closure_function');
        const no = rt.label('closure_not');
        rt.branch(rt.isSmi(x), no, object);
        rt.bind(object);
        const { first, last } = runtimeClass('JSFunction').types;
        const type = rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType'));
        rt.branch(first === last ? b['i32.eq'](type, rt.int32(first)) : rt.inRange(type, first, last), fn, no);
        rt.bind(fn);
        rt.goto(done, rt.compareTagged('eq', rt.loadTaggedField(x, fieldOffset('JSFunction', 'shared')), rt.taggedConst(w.sfiOf(v.attrs.target as string))));
        rt.bind(no);
        rt.goto(done, rt.int32(0));
        r = rt.bind(done)[0];
      }
      else if (k === 'new_receiver') r = lowerNewReceiver(rt, a(0));
      else if (k === 'addition_guard') {
        const keys = v.attrs.keys ? (v.attrs.keys as string).split(',') : [];
        const state = (v.args as V[])[v.args.length - 1]!;
        if (keys.length) lowerAdditionGuard(rt, w.ic, v.args.length === 2 ? a(0) : null, w.icAt.get(v)!, keys.map(key => w.image.string(key)), bad => bailIf(bad, state));
      }
      else if (k === 'construct_result') {
        // the call's result when it is an object (a JSReceiver), else the new object
        const x = a(0);
        const done = rt.label('construct_value', [m.tagged]);
        const object = rt.label('construct_object');
        const other = rt.label('construct_other');
        rt.branch(rt.isSmi(x), other, object);
        rt.bind(object);
        const [r0, r1] = receiverRange();
        const yes = rt.label('construct_is_object');
        rt.branch(rt.inRange(rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType')), r0, r1), yes, other);
        rt.bind(yes);
        rt.goto(done, x);
        rt.bind(other);
        rt.goto(done, a(1));
        r = rt.bind(done)[0];
      }
      else if (k === 'untag_bit') {
        // true or false, else a bailout
        const x = a(0);
        const t = rt.compareTagged('eq', x, rt.oddball('true'));
        bailIf(b['i32.eqz'](b['i32.or'](t, rt.compareTagged('eq', x, rt.oddball('false')))), v.args[1] as V);
        r = t;
      }
      else if (k in ARITH) {
        const [x, y] = (v.args as V[]).slice(0, ARITH[k].arity).map(of);
        const state = v.args[ARITH[k].arity] as V;
        const tests = CHECK_TESTS[k];
        const checks = checksOf(v);
        for (const c of checks) if (tests[c]!.when === 'before') bailIf(tests[c]!.test(b, x, y, x), state);
        r = k === 'checked_int32_neg' ? b['i32.sub'](rt.int32(0), x) : b[MID[ARITH[k].plain]](x, y);
        for (const c of checks) if (tests[c]!.when === 'after') bailIf(tests[c]!.test(b, x, y, r!), state);
      } else if (k === 'checked_float64_to_int32') {
        const d = a(0);
        const i = b['i32.trunc_sat_f64_s'](d);
        bailIf(notInt32(d, i), v.args[1] as V);
        r = i;
      } else if (k === 'untag_int32' || k === 'untag_float64') {
        // a Smi inline; a HeapNumber cold (for untag_int32, one that holds an int32: CTK-JS-012 §8.1); else a bailout
        const x = a(0);
        const state = v.args[1] as V;
        const ty = k === 'untag_int32' ? 'i32' : 'f64';
        const done = rt.label('untagged', [ty]);
        const smi = rt.label('smi');
        const heap = rt.label('not_smi');
        rt.markCold(heap);
        rt.branch(rt.isSmi(x), smi, heap);
        rt.bind(smi);
        rt.goto(done, ty === 'i32' ? rt.smiUntag(x) : rt.smiToFloat64(x));
        rt.bind(heap);
        bailIf(b['i32.eqz'](rt.hasMap(x, HEAP_NUMBER_MAP)), state);
        const d = rt.heapNumberValue(x);
        if (ty === 'i32') {
          const i = b['i32.trunc_sat_f64_s'](d);
          bailIf(notInt32(d, i), state);
          rt.goto(done, i);
        } else rt.goto(done, d);
        r = rt.bind(done)[0];
        // a fused load's double-field path joins here
        const joined = fusedUntags.get(v);
        if (joined) {
          rt.goto(joined, r);
          r = rt.bind(joined)[0];
        }
      }
      // ---- split property accesses (CTK-JS-018 §4.7; ic/)
      else if (k === 'check_maps') {
        const state = v.args[1] as V;
        if (forcedNext()) bailIf(rt.int32(1), state, false);
        else lowerCheckMaps(rt, w.ic, a(0), cellRefs(v), w.sets.get(v)!, bad => bailIf(bad, state, false));
      } else if (k === 'map_dispatch') {
        // one edge per group of paths, then `else`; the cold fill's index (into the flattened paths) picks the group
        const o = a(0);
        const groups = (v.attrs.paths as string).split(';').map(g => g.split(','));
        const els = v.edges[groups.length];
        if (forcedNext()) b.jump(edge(els));
        else {
          const fill = b.block(`fill${++conts}`) as Block;
          COLD.set(fill, true);
          const notSmi = b.block(`dispatch${++conts}`) as Block;
          b.br(rt.isSmi(o), fill.to(), notSmi.to());
          b.at(notSmi);
          const map = rt.loadMap(o);
          const cells = cellsFor(f, v);
          groups.forEach((g, gi) =>
            g.forEach(p => {
              const next = b.block(`dispatch${++conts}`) as Block;
              b.br(cellHit(rt, w.ic, map, cells.get(p)!), edge(v.edges[gi]), next.to());
              b.at(next);
            }),
          );
          b.jump(fill.to());
          b.at(fill);
          const ri = rt.call('FillMapCell', o, rt.taggedConst(w.sets.get(v)!));
          groups.flat().forEach((p, j) => {
            const next = b.block(`dispatch${++conts}`) as Block;
            COLD.set(next, true);
            b.br(b['i32.eq'](ri, rt.int32(j)), edge(v.edges[groups.findIndex(g => g.includes(p))]), next.to());
            b.at(next);
          });
          b.jump(edge(els));
        }
      } else if (k === 'load_field') r = lowerLoadField(rt, a(0), v.attrs.space as string, v.attrs.offset as number, !!v.attrs.double);
      else if (k === 'store_field') {
        const state = v.args[2] as V;
        lowerStoreField(rt, a(0), stored(v.args[1] as V), v.attrs.space as string, v.attrs.offset as number, !!v.attrs.double, bad => bailIf(bad, state, false));
      } else if (k === 'store_transition') {
        const state = v.args[2] as V;
        const cell = w.cellsOf.get(f)!.get(v.attrs.path as string)!;
        const j = cell.entries.findIndex(x => x.kind === 'add' && x.key === v.attrs.key);
        lowerStoreTransition(rt, a(0), stored(v.args[1] as V), () => cellWord(rt, w.ic, cell.index + 3 + j), v.attrs.offset as number, !!v.attrs.double, bad => bailIf(bad, state, false));
      } else if (k === 'loop_entry') {
        // R2c's loop-entry state (maps.ts erases it; with load elimination off it stays, and is nothing)
      } else if (k === 'cell_constant') {
        const cell = w.cellsOf.get(f)!.get(v.attrs.path as string)!;
        const j = cell.entries.findIndex(x => x.kind === 'const' && x.key === v.attrs.key);
        r = cellWord(rt, w.ic, cell.index + 3 + j);
      }
      // ---- property access through inline caches (CTK-JS-007 design-doc/01 §5; ic/)
      else if (k === 'named_load' || k === 'named_store' || k === 'global_load') {
        const at = w.icAt.get(v)!;
        const site = [rt.taggedConst(w.ic.vector), rt.int32(at)];
        const key = rt.taggedConst(w.image.string(v.attrs.key));
        // a site of no entries (a `length` a profile saw on strings alone) owns no words of the vector: its miss is the
        // generic lookup, never a miss handler, which would fill the next site's entry (CTK-JS-007, PR #59)
        const loadMiss = (): V => (v.attrs.entries ? builtin('LoadICMiss', a(0), key, ...site, rt.int32(v.attrs.entries), rt.int32(ALL_LOAD_KINDS)) : builtin('GetProperty', a(0), key));
        if (k === 'named_load' && v.attrs.bail) {
          // in the speculative region, a miss runs no JavaScript (CTK-JS-018 §4.6): a data miss handler, the hole a bailout
          r = lowerNamedLoad(rt, w.ic, a(0), at, v.attrs as never, () => {
            const x = builtin('LoadICDataMiss', a(0), key, ...site, rt.int32(v.attrs.entries), rt.int32(ALL_LOAD_KINDS));
            bailIf(rt.compareTagged('eq', x, rt.root('the_hole')), v.args[1] as V);
            return x;
          });
        } else if (k === 'named_load') r = lowerNamedLoad(rt, w.ic, a(0), at, v.attrs as never, loadMiss);
        else if (k === 'named_store') {
          if (!v.attrs.entries) throw new Error(`${f.name}: a store site without entries`);
          lowerNamedStore(rt, w.ic, a(0), stored(v.args[1] as V), at, v.attrs as never, value => void builtin(v.attrs.define ? 'DefineICMiss' : 'StoreICMiss', a(0), key, value, ...site, rt.int32(v.attrs.entries), rt.int32(v.attrs.kinds)));
        }
        else if (v.attrs.bail) {
          // a getter of the global object is never run here (CTK-JS-018 §4.6): the miss handler gives the hole, a bailout
          r = lowerGlobalLoad(rt, w.ic, at, () => {
            const x = builtin(v.attrs.inside_typeof ? 'LoadGlobalInsideTypeofDataICMiss' : 'LoadGlobalDataICMiss', key, ...site);
            bailIf(rt.compareTagged('eq', x, rt.root('the_hole')), v.args[0] as V);
            return x;
          });
        } else r = lowerGlobalLoad(rt, w.ic, at, () => builtin(v.attrs.inside_typeof ? 'LoadGlobalInsideTypeofICMiss' : 'LoadGlobalICMiss', key, ...site));
      } else if (k === 'empty_object') {
        r = lowerEmptyObject(rt, w.ic);
      } else if (k === 'string_add') {
        // in the speculative region, operands that are not two strings bail out (CTK-JS-018 §4.6)
        r = lowerStringAdd(rt, a(0), a(1), () => builtin('StringAdd', a(0), a(1)), () => (v.attrs.bail ? bailOut(v.args[2] as V, rt.oddball('undefined')) : builtin('GenericAdd', a(0), a(1))));
      } else if (k === 'known_call') {
        // a known built-in (known.ts): the callee compared with its JSFunction; equal, the work directly (Math.sqrt's
        // f64.sqrt: to the fused untag_float64 guard when there is one, else boxed); otherwise the call
        const [callee, receiver, ...args] = (v.attrs.bail ? (v.args as V[]).slice(0, -1) : (v.args as V[])).map(of);
        const work = v.attrs.work as string;
        const known = KNOWN_BY_WORK.get(work)!;
        const done = rt.label('known', [m.tagged]);
        const slow = rt.label('known_call');
        rt.markCold(slow);
        rt.branchOut(rt.compareTagged('ne', callee, rt.taggedConst(w.ic.functionOf(known.fn))), slow);
        const sqrt = work === 'f64.sqrt';
        const fused = sqrt && fusedLoads.has(v) ? rt.label('known_f64', ['f64']) : null;
        if (sqrt) {
          const d = b['f64.sqrt'](args[0]!);
          if (fused) rt.goto(fused, d);
          else rt.goto(done, rt.float64ToNumber(d));
        } else {
          // the work's arguments: the call's, undefined for a missing one, an extra one dropped
          const values = Array.from({ length: known.arity }, (_, i) => args[i] ?? rt.oddball('undefined'));
          rt.goto(done, builtin(work, ...(known.receiver ? [receiver] : []), ...values));
        }
        rt.bind(slow);
        // a callee that is not the built-in: in the speculative region a bailout (CTK-JS-018 §4.6), else the call
        if (v.attrs.bail) rt.goto(done, bailOut(v.args[v.args.length - 1] as V, rt.oddball('undefined')));
        else {
          const c = rt.callJS(callee, receiver, sqrt ? [rt.float64ToNumber(args[0]!)] : args);
          guard(threwTagged(c));
          rt.goto(done, c);
        }
        r = rt.bind(done)[0];
        if (fused) fusedUntags.set(fusedLoads.get(v)!, fused);
      } else if (k === 'char_code_at') {
        const int32 = (v.args[2] as V).rep === 'int32';
        const callBuiltin = (): V => {
          const c = rt.callJS(a(0), a(1), [int32 ? rt.numberFromInt32(a(2)) : a(2)]);
          guard(threwTagged(c));
          return c;
        };
        // in the speculative region another callee or receiver bails out (CTK-JS-018 §4.6); the built-in itself on a
        // string and an integer index (a cons string to flatten, an index out of bounds) runs no JavaScript: called
        r = v.attrs.bail ? lowerCharCodeAt(rt, w.ic, a(0), a(1), a(2), int32, () => bailOut(v.args[3] as V, rt.oddball('undefined')), callBuiltin) : lowerCharCodeAt(rt, w.ic, a(0), a(1), a(2), int32, callBuiltin);
      } else if (k === 'construction_store') {
        r = builtin('ConstructionStore', a(0), a(1), a(2), rt.taggedConst(w.ic.vector), rt.int32(w.icAt.get(v)!), rt.int32(v.attrs.entries));
      } else if (k === 'iteration_load') {
        const state = keyedBailout(v);
        const miss = eq(a(2), rt.root('the_hole'));
        const load = () => builtin('LoadField', a(0), rt.smiUntag(a(2)));
        if (state) {
          bailIf(miss, state);
          r = load();
        } else {
          const slow = rt.label('keyed');
          const done = rt.label('property', [m.tagged]);
          rt.markCold(slow);
          rt.branchOut(miss, slow);
          rt.goto(done, load());
          rt.bind(slow);
          rt.goto(done, builtin('JSGetKeyed', a(0), a(1)));
          r = rt.bind(done)[0];
        }
      } else if (k === 'keyed_load' || k === 'keyed_store') {
        const int32 = (v.args[1] as V).rep === 'int32';
        const tagKey = (): V => (int32 ? rt.numberFromInt32(a(1)) : a(1));
        // R1e: a miss bails out (CTK-JS-018 §4.6)
        const state = keyedBailout(v);
        const loadMiss = (): V => (state ? bailOut(state, rt.oddball('undefined')) : builtin('JSGetKeyed', a(0), tagKey()));
        if (k === 'keyed_load' && fusedLoads.has(v)) {
          const l = lowerKeyedLoad(rt, a(0), a(1), int32, loadMiss, 'inline', true);
          fusedUntags.set(fusedLoads.get(v)!, l.f64);
          r = l.tagged;
        } else if (k === 'keyed_load') r = lowerKeyedLoad(rt, a(0), a(1), int32, loadMiss, v.attrs.doubles ? 'inline' : onlyInt32(v) ? 'smi' : () => builtin('JSGetKeyed', a(0), tagKey()));
        else lowerKeyedStore(rt, a(0), a(1), stored(v.args[2] as V), int32, value => void (state ? bailOut(state, value) : builtin('JSSetKeyed', a(0), tagKey(), value)));
      }
      else if (k === 'load_context_slot') {
        // a Context is a FixedArray: the outer context in element 1, the slots after it (runtime/js.rtq OuterContext)
        const element = (i: number) => fieldOffset('FixedArray', 'objects') + 8 * i;
        let c = a(0);
        for (let d = 0; d < (v.attrs.depth as number); d++) c = rt.loadTaggedField(c, element(1));
        r = rt.loadTaggedField(c, element(v.attrs.slot as number));
      }
      // ---- unboxed numbers (CTK-JS-013 design-doc/01 §3.3)
      else if (k in MID) r = b[MID[k]](a(0), a(1));
      else if (k in F64_MID) r = b[F64_MID[k]](...(v.args as V[]).map(of));
      else if (k === 'float64_constant') r = rt.float64(v.attrs.value);
      else if (k === 'bit_constant') r = rt.int32(v.attrs.value);
      else if (k === 'float64_mod') r = float64Mod(rt, a(0), a(1));
      else if (k === 'float64_to_bit') r = b['i32.and'](b['f64.eq'](a(0), a(0)), b['f64.ne'](a(0), rt.float64(0)));
      else if (k === 'int32_to_bit') r = b['i32.ne'](a(0), rt.int32(0));
      else if (k === 'float64_to_int32') r = float64ToInt32(rt, a(0));
      else if (k === 'int32_to_tagged') r = rt.numberFromInt32(a(0));
      else if (k === 'float64_to_tagged') r = rt.float64ToNumber(a(0));
      else if (k === 'number_to_float64') r = numberToFloat64(rt, a(0));
      else if (k === 'to_float64') {
        // a Smi and a HeapNumber inline; anything else ToNumber (cold: it may run valueOf and throw)
        const x = a(0);
        const done = rt.label('f64', ['f64']);
        const smi = rt.label('smi');
        const heap = rt.label('heap');
        const other = rt.label('to_number');
        rt.markCold(other);
        rt.branch(rt.isSmi(x), smi, heap);
        rt.bind(smi);
        rt.goto(done, rt.smiToFloat64(x));
        rt.bind(heap);
        const heapNumber = rt.label('heap_number');
        rt.branch(rt.hasMap(x, HEAP_NUMBER_MAP), heapNumber, other);
        rt.bind(heapNumber);
        rt.goto(done, rt.heapNumberValue(x));
        rt.bind(other);
        const n = tagged(rt.call('ToNumber', x));
        guard(threwTagged(n));
        rt.goto(done, numberToFloat64(rt, n));
        r = rt.bind(done)[0];
      } else if (k === 'create_closure') r = rt.call('CreateClosure', rt.taggedConst(w.sfiOf(v.attrs.target)), a(0));
      else if (k === 'raise') rt.setPending(a(0));
      else if (k === 'take_exception') r = rt.takePending();
      // ---- control
      else if (k === 'throw') {
        rt.setPending(a(0));
        b.ret(thrown());
      } else if (k === 'catch_branch') b.jump(edge(v.edges[1]));
      else if (k === 'deopt') {
        // the generic region from the state on, always (a construction no target took: CTK-JS-017 D6)
        const state = v.args[0] as V;
        if (w.counters !== null) {
          const at = rt.element(rt.taggedConst(w.counters), fieldOffset('ByteArray', 'bytes'), rt.int32(4 * w.stateIndex.get(state)!), 1);
          rt.store(at, 'i32', b['i32.add'](rt.load(at, 'i32'), rt.int32(1)));
        }
        b.jump(start.get(f.block(state.attrs.to as string))!.to(...(state.args as V[]).map(of)));
      }
      else if (k === 'jump') b.jump(edge(v.edges[0]));
      else if (k === 'br') {
        if (dispatched && emitDispatch(v, rt, w.image, of, edge, dispatched)) w.selections.dispatch!++;
        else b.br(of(v.own[0]), edge(v.edges[0]), edge(v.edges[1]));
      }
      else if (k === 'switch') {
        // a Smi against each case (V8's SwitchOnSmiNoFeedback: finally's completion token)
        const x = of(v.own[0]);
        const cases = v.attrs.cases as number[];
        cases.forEach((c, i) => {
          const next = b.block(`case${++conts}`) as Block;
          b.br(rt.compareTagged('eq', x, constant(c)), edge(v.edges[i]), next.to());
          b.at(next);
        });
        b.jump(edge(v.edges[cases.length]));
      }
      else if (k === 'ret') b.ret(of(v.own[0]));
      else throw new Error(`${f.name}: no mid lowering for tjs op ${k} in a whole program`);
      if (r) out.set(v, v.rep === 'tagged' ? tagged(r) : r);
    }
  }
  b.origin();
  b.loc(null);
  if (propagate) b.at(propagate).ret(thrown());
}
