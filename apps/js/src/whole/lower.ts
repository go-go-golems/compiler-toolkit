import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { COLD, typedParams } from '@go-go-golems/ctk-mid';
import { Image } from '../image.ts';
import { BINARY_BUILTIN, checkedArithmetic, COMPARE_BUILTIN, MID, TYPEOF_CODES, UNARY_BUILTIN } from '../lower-ops.ts';
import { fieldOffset, runtimeClass } from '../rtq/classes.ts';
import { HEAP_NUMBER_MAP, root } from '../rtq/representation.ts';
import { isSmiNumber } from '../rtq/heap.ts';
import type { Rt } from '../rtq/lib.ts';
import { tagged } from '../rtq/gc.ts';
import { emitDispatch } from '../ssr-dispatch.ts';
import { ARG_REP, ARITH } from '../tjs.ts';
import type { Rep } from '../tjs.ts';
import { midOf } from './abi.ts';
import { arrayRecipe } from './literals.ts';
import type { SsrSelections } from './program.ts';
import type { Cell } from './cells.ts';
import { F64_MID, float64Mod, float64ToInt32, numberToFloat64 } from './numbers.ts';
import type { IcContext } from '../ic/context.ts';
import { lowerAdditionGuard, lowerNewReceiver, receiverRange } from '../ic/construct.ts';
import { lowerExits } from './exits.ts';
import { lowerCall } from './calls.ts';
import { propertyLowering } from './properties.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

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
  const exits = lowerExits(rt, f, w, start, of);
  const { guard, threwTagged, thrown, builtin, edge, bailIf, next: nextId } = exits;
  const { emitProperty, storedDoubles, fusedUntags } = propertyLowering(rt, f, w, exits, of);
  /** 1 when the double d is not the int32 i (NaN, a fraction, out of range, or -0) */
  const notInt32 = (d: V, i: V): V =>
    b['i32.or'](b['f64.ne'](b['f64.convert_i32_s'](i), d), b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](d), b['i64.const'](0n))));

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

  const dispatched = w.selections.dispatch !== undefined ? new Set<V>() : undefined;

  for (const blk of rpo as Block[]) {
    b.at(start.get(blk)!);
    exits.enter(blk);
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
        const heap = b.block(`string${nextId()}`);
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
      else if (k === 'runtime_call' || k === 'call_js' || k === 'call_direct' || k === 'construct_js' ||
               k === 'iteration_guard' || k === 'guarded_own_call') r = lowerCall(rt, f, w, exits, of, v);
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
        const state = v.args[ARITH[k].arity] as V;
        r = checkedArithmetic(b, v, of, condition => bailIf(condition, state));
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
          const next = b.block(`case${nextId()}`) as Block;
          b.br(rt.compareTagged('eq', x, constant(c)), edge(v.edges[i]), next.to());
          b.at(next);
        });
        b.jump(edge(v.edges[cases.length]));
      }
      else if (k === 'ret') b.ret(of(v.own[0]));
      else r = emitProperty(v, a);
      if (r) out.set(v, v.rep === 'tagged' ? tagged(r) : r);
    }
  }
  b.origin();
  b.loc(null);
  exits.finish();
}
