// whole.ts — a whole program compiled (CTK-JS-003 design-doc/01 §5.9): every function of the program through tjs to mid,
// the rtq runtime, the image (strings, the built-in objects, the shared function infos), the function table and a WASI
// entry, in one module that runs with no interpreter beside it, on mid's interpreter, WebAssembly or native code, and
// prints through WASI's fd_write.
//
// Every function has one version, the generic one, with the uniform signature (closure, receiver, newTarget, argc,
// argv) → tagged (`<name>#call`, design-doc/01 §5.6.4): every call goes through the function table, the arguments on
// the root stack. A function whose ops this ticket does not compile (arrays, classes, iterators…: CTK-JS-004 and later)
// is refused: its closures call a stub that aborts, and the report names the op.
//
// Exceptions (design-doc/01 §5.7): an op that may throw returns the `exception` root (or, with a machine result, leaves
// pending_exception set); after it, a test branches to the handler when the op is inside a try (ign ends such a block
// with `catch_branch handler, continuation`) and otherwise to the function's cold propagation block, which returns the
// `exception` root to the caller.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, Loc, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD, removeDeadFunctions, typedParams } from '@go-go-golems/ctk-mid';
import type { MidIR, MidType, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import './builtins.ts';
import './numtables.ts';
import { Image } from './image.ts';
import type { IgnIR } from './ir.ts';
import { declaredParams } from './ir.ts';
import { BINARY_BUILTIN, COMPARE_BUILTIN, MID, TYPEOF_CODES, UNARY_BUILTIN } from './lower.ts';
import type { LiteralValue } from './program.ts';
import { functionNameOf } from './program.ts';
import { checkedRuntime, fieldOffset } from './rtq/classes.ts';
import { HEAP_NUMBER_MAP, TAGGING, isSmiNumber } from './rtq/heap.ts';
import { ABORT, PAGE, RuntimeModule } from './rtq/lib.ts';
import type { Rt } from './rtq/lib.ts';
import { lower } from './rtq/lower.ts';
import { keepRoots, tagged } from './rtq/gc.ts';
import type { GcOptions } from './rtq/gc.ts';
import { matchProfile } from './profile.ts';
import type { Profile, ProfileMatch } from './profile.ts';
import { fusedTypeof } from './speculate.ts';
import { isNum, numberTypes, repOf } from './numbers.ts';
import type { NumberTypes } from './numbers.ts';
import { ARG_REP, GENERIC_BINARY, GENERIC_UNARY, Tjs } from './tjs.ts';
import type { Rep, TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** the mid name of a JavaScript function's code (its uniform entry) */
export const callName = (f: string): string => `${f}#call`;
/** the mid name of a function's direct entry (CTK-JS-013 design-doc/01 §3.4): (closure, receiver, its declared
 * parameters, each at its representation) → its result at its representation */
export const directName = (f: string): string => `${f}#direct`;

/** the root stack's size: 128 Ki arguments in flight */
export const ROOT_STACK_BYTES = 1 << 20;
/** the heap's first size beyond the image and the root stack; memory.grow adds to it up to MAX_PAGES */
const HEAP_BYTES = 4 << 20;
export const MAX_PAGES = 16384;

// ---------------------------------------------------------------- ign to tjs
const BINARY_OPS = new Set([...Object.keys(GENERIC_BINARY), 'exp']);
const UNARY_OPS = new Set(Object.keys(GENERIC_UNARY));
const COMPARE_OPS = new Set(['eq', 'strict_eq', 'lt', 'gt', 'le', 'ge']);
/** the operators on doubles (operands converted by ToNumber), the bitwise ones on int32s (ToInt32), the orderings */
const F64_BINARY: Record<string, string> = { sub: 'float64_sub', mul: 'float64_mul', div: 'float64_div', mod: 'float64_mod' };
const I32_BINARY: Record<string, string> = { bitand: 'int32_and', bitor: 'int32_or', bitxor: 'int32_xor', shl: 'int32_shl', sar: 'int32_sar' };
const ORDER: Record<string, string> = { lt: 'lt', gt: 'gt', le: 'le', ge: 'ge' };

/** why a function is not compiled, and the op it stopped at (its bytecode instruction), when there is one */
class Refusal extends Error {
  declare loc: Loc | null;
  constructor(message: string, loc: Loc | null = null) {
    super(message);
    this.loc = loc;
  }
}

export interface WholeSpeculation {
  tjs: ModuleOf<TjsIR>;
  /** the functions not compiled, and why (the first op each refuses) */
  rejected: Map<string, string>;
  /** the profile compiled with, matched with the program's functions (profile.ts): read, not acted on yet (CTK-JS-014 S1) */
  profile: ProfileMatch | null;
  /** where each refused function stopped: the refused op's source position (its bytecode instruction), when it has one */
  rejectedAt: Map<string, Loc | null>;
}

/** no types: every value tagged, no direct calls (the first pass, which finds the functions that refuse) */
const UNTYPED: NumberTypes = { of: () => 'any', callees: new Map(), direct: new Set(), closed: new Set(), params: new Map(), results: new Map() };

/** Translate every function of a program to tjs for a whole program. The functions that refuse an op are found first,
 * untyped; then the static number types (numbers.ts) of the others choose every value's representation, and the calls
 * of known callees become direct calls (CTK-JS-013 design-doc/01 §3). `types: false` translates untyped. `profile`: a
 * training run's (profile.ts), whose entries are found for the program's functions by key. */
export function speculateWhole(module: ModuleOf<IgnIR>, opts: { types?: boolean; profile?: Profile } = {}): WholeSpeculation {
  const profile = opts.profile ? matchProfile(module, opts.profile) : null;
  const first = translateAll(module, UNTYPED, profile);
  if (opts.types === false) return first;
  return translateAll(module, numberTypes(module, new Set(first.rejected.keys())), profile);
}

function translateAll(module: ModuleOf<IgnIR>, types: NumberTypes, profile: ProfileMatch | null): WholeSpeculation {
  const tjs = Tjs.module();
  const rejected = new Map<string, string>();
  const rejectedAt = new Map<string, Loc | null>();
  // block and catch contexts: ign does not know their size; the most slots any function uses
  let maxSlot = 2;
  for (const f of module.fns) for (const v of f.values() as V[]) if (v.kind === 'ctx_get' || v.kind === 'ctx_set') maxSlot = Math.max(maxSlot, v.attrs.slot as number);
  const strict = !!module.meta.strict;
  for (const f of module.fns) {
    try {
      wholeFunction(tjs, f, strict, maxSlot + 1, types);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      if (tjs.fns.some(g => g.name === f.name)) tjs.remove(f.name);
      rejected.set(f.name, e.message);
      rejectedAt.set(f.name, e.loc);
    }
  }
  return { tjs, rejected, rejectedAt, profile };
}

function wholeFunction(tjs: ModuleOf<TjsIR>, f: AnyFn, strict: boolean, blockContextLength: number, T: NumberTypes): void {
  const refuse = (v: V, why: string): Refusal => new Refusal(`${v.loc ? `${v.loc.where} ${v.loc.text}: ` : ''}${why}`, v.loc);
  // a function with a direct entry takes its declared parameters as values, at their types' representations; the
  // others the uniform (closure, receiver, newTarget, argc, argv) (CTK-JS-013 design-doc/01 §3.4)
  const isDirect = T.direct.has(f.name);
  const declared = declaredParams(f) as V[];
  const paramReps: Rep[] = isDirect ? T.params.get(f.name)!.map(repOf) : [];
  const resultRep: Rep = isDirect ? repOf(T.results.get(f.name)!) : 'tagged';
  const names = isDirect ? ['closure', 'receiver', ...declared.map((_, i) => `a${i}`)] : ['closure', 'receiver', 'new_target', 'argc', 'argv'];
  const fn = tjs.fn(f.name, names, (b0: unknown, closure: V, receiver0: V, ...rest: V[]) => {
    const b = b0 as B;
    const [, argc, argv] = isDirect ? [] : rest;
    const out = new Map<V, V>();
    const [igClosure, igReceiver] = f.params as V[];
    out.set(igClosure, closure);
    // a sloppy function that uses `this` sees the global object for undefined and null
    out.set(igReceiver, !strict && igReceiver.uses.length ? b.runtime_call(receiver0, { builtin: 'ConvertReceiver' }) : receiver0);
    if (isDirect) declared.forEach((p, i) => out.set(p, rest[i]));
    else declared.forEach((p, i) => out.set(p, b.argument(argc, argv, { index: i })));
    // ign's argv parameter: only rest_args and arguments_object read it, from the call's argc and argv
    if (f.meta.argv) out.set((f.params as V[])[f.params.length - 1], b.oddball_constant({ which: 'undefined' }));
    const { rpo } = tk.std.depthFirst(f);
    const start = new Map<Block, Block>();
    for (const blk of rpo as Block[]) {
      const t = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
      start.set(blk, t);
      const ps = b.params(t, blk.params.length) as V[];
      (blk.params as V[]).forEach((p, i) => {
        ARG_REP.set(ps[i], repOf(T.of(p)));
        out.set(p, ps[i]);
      });
    }
    const value = (v: V): V => {
      const r = out.get(v);
      if (!r) throw new Error(`${f.name}: ${v.kind} has no tjs value`);
      return r;
    };
    /** x (a tjs value) at representation `to`; `num`: the types prove it a Number (a tagged one then converts without
     * ToNumber). Conversions to a double from a tagged value that may be anything run ToNumber (valueOf: effects) */
    // the function's parameters: their representations (fn.meta.reps is set when the body is built)
    const paramRep = new Map<V, Rep>([closure, receiver0, ...rest].map((p, i) => [p, (isDirect ? ['tagged', 'tagged', ...paramReps] : ['tagged', 'tagged', 'tagged', 'int32', 'int32'])[i] as Rep]));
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
    const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map((x, j) => conv(x, repOf(T.of((e.block.params as V[])[j])))));
    /** a literal's value (CTK-JS-004 design-doc/01 §5.3): the object allocated with the root map of literals of its
     * size, then each property defined in order; an array of its length, then each element stored; nested literals
     * first; a computed value (stored by the code after the literal) undefined until then */
    const literal = (lv: LiteralValue, v: V): V => {
      if (lv.kind === 'computed' || lv.kind === 'hole') return undef();
      if (lv.kind === 'object') {
        const o = lv.nullProto ? call('JSNewObject', i32(1)) : call('JSAllocateObjectLiteral', i32(lv.properties.length));
        for (const [k, x] of lv.properties) call('JSDefineOwn', o, str(k), literal(x, v));
        return o;
      }
      if (lv.kind === 'array') {
        const holey = lv.elements.some(e => e.kind === 'hole');
        const a = call('JSAllocateArrayLiteral', i32(lv.elements.length), i32(holey ? 1 : 0));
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
    for (const blk of rpo as Block[]) {
      b.at(start.get(blk)!);
      for (const v of blk.values() as V[]) {
        const k = v.kind;
        if (k === 'arg') continue;
        b.origin(v);
        if (v.loc) b.loc(v.loc.where, v.loc.text);
        const a = (i: number): V => tagged(v.args[i] as V);
        const ty = T.of(v);
        // the value at its type's representation (a tagged result of a Number type, `**`'s, converts without a check)
        const set = (r: V) => out.set(v, convert(r, repOf(ty), isNum(ty)));
        const condition = (_v: V, c: V): void => void set(c);
        const [x, y] = v.args as V[];
        const tx = x ? T.of(x) : 'none';
        const ty2 = y ? T.of(y) : 'none';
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
        else if (k === 'neg') set(b.float64_neg(f64(x)));
        else if (k === 'bitnot') set(b.int32_xor(i32v(x), i32(-1)));
        else if (k === 'to_number' || k === 'to_numeric') set(tx === 'int32' ? value(x) : f64(x));
        else if (k in ORDER && tx === 'int32' && ty2 === 'int32') condition(v, b[`int32_${ORDER[k]}`](i32v(x), i32v(y)));
        else if (k in ORDER && (isNum(tx) || isNum(ty2))) condition(v, b[`float64_${ORDER[k]}`](f64(x), f64(y)));
        else if ((k === 'eq' || k === 'strict_eq') && tx === 'int32' && ty2 === 'int32') condition(v, b.int32_eq(i32v(x), i32v(y)));
        else if ((k === 'eq' || k === 'strict_eq') && isNum(tx) && isNum(ty2)) condition(v, b.float64_eq(f64(x), f64(y)));
        // ---- generic
        else if (BINARY_OPS.has(k)) set(b.generic_binary(a(0), a(1), { operator: k }));
        else if (UNARY_OPS.has(k)) set(b.generic_unary(a(0), { operator: k }));
        else if (COMPARE_OPS.has(k)) condition(v, b.generic_compare(a(0), a(1), { operator: k }));
        else if (k === 'ref_eq') {
          const t = fusedTypeof(v);
          condition(v, t ? b.generic_typeof_is(tagged(t.of), { literal: t.literal }) : b.generic_compare(a(0), a(1), { operator: 'strict_eq' }));
        } else if (k === 'typeof') {
          // only its fused uses (typeof x === 'literal') need no string
          if ((v.uses as V[]).every(u => u.kind === 'ref_eq' && fusedTypeof(u))) continue;
          set(call('Typeof', a(0)));
        } else if (k === 'is') condition(v, b.generic_is(a(0), { which: v.attrs.which }));
        else if (k === 'to_boolean') condition(v, bit(v.args[0] as V));
        else if (k === 'not') condition(v, b.bit_not(bit(v.args[0] as V)));
        else if (k === 'to_string') set(call('ToString', a(0)));
        else if (k === 'to_name') set(call('ToName', a(0)));
        else if (k === 'throw_if_hole') call('JSThrowIfHole', a(0), str(v.attrs.key));
        // ---- globals, contexts, closures
        else if (k === 'global_get') set(v.attrs.inside_typeof ? call('JSLoadGlobalInsideTypeof', str(v.attrs.key)) : call('LoadGlobal', str(v.attrs.key)));
        else if (k === 'global_set') call('JSStoreGlobal', str(v.attrs.key), a(0));
        else if (k === 'context') set(call('FunctionContext', a(0)));
        else if (k === 'ctx_new') set(call('AllocateContext', a(0), i32(v.attrs.slots < 0 ? blockContextLength : 2 + v.attrs.slots)));
        else if (k === 'ctx_get') set(b.load_context_slot(a(0), { depth: v.attrs.depth, slot: v.attrs.slot }));
        else if (k === 'ctx_set') call('StoreContextSlot', a(0), i32(v.attrs.depth), i32(v.attrs.slot), a(1));
        else if (k === 'closure') set(b.create_closure(a(0), { target: v.attrs.target }));
        // ---- objects (CTK-JS-004 design-doc/01 §5)
        else if (k === 'new_object') set(call('JSNewObject', i32(v.attrs.null_proto ? 1 : 0)));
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
        else if (k === 'get_named') set(call('GetProperty', a(0), str(v.attrs.key)));
        else if (k === 'set_named') call('JSSetNamed', a(0), str(v.attrs.key), a(1));
        else if (k === 'get_keyed') set(call('JSGetKeyed', a(0), a(1)));
        else if (k === 'set_keyed') call('JSSetKeyed', a(0), a(1), a(2));
        else if (k === 'define_own') call('JSDefineOwn', a(0), str(v.attrs.key), a(1));
        else if (k === 'define_own_keyed') call(v.attrs.set_name ? 'JSDefineOwnKeyedSetName' : 'JSDefineOwnKeyed', a(0), a(1), a(2));
        else if (k === 'delete') set(call('JSDelete', a(0), a(1), i32(v.attrs.strict ? 1 : 0)));
        else if (k === 'has') set(call('JSHas', a(0), a(1)));
        // ---- calls
        else if (k === 'call' && T.callees.has(v)) {
          // a known callee (CTK-JS-013 design-doc/01 §3.4): its direct entry, the arguments at its parameters'
          // representations (undefined for a missing one, an extra one dropped), or its uniform entry, called directly
          const target = T.callees.get(v)!;
          const args = v.args.slice(2) as V[];
          if (T.direct.has(target)) {
            const ps = T.params.get(target)!.map(repOf);
            const passed = ps.map((r, i) => (i < args.length ? conv(args[i], r) : r === 'tagged' ? undef() : (() => { throw new Error(`${f.name}: a missing argument of ${target} at ${r}`); })()));
            set(b.call_direct(tagged(x), tagged(y), ...passed, { target, rep: repOf(T.results.get(target)!) }));
          } else set(b.call_direct(tagged(x), tagged(y), ...args.map(tagged), { target, rep: 'tagged' }));
        } else if (k === 'call') set(b.call_js(...(v.args as V[]).map(tagged)));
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
        else if (k === 'catch_branch') b.branch('catch_branch', [], v.edges.map(edge));
        else if (k === 'throw') b.branch('throw', [a(0)], []);
        // ---- control
        else if (k === 'jump') b.jump(edge(v.edges[0]));
        else if (k === 'br') b.br(bit(v.own[0] as V), edge(v.edges[0]), edge(v.edges[1]));
        else if (k === 'switch') {
          const cases = v.attrs.cases as number[];
          b.switch(tagged(v.own[0] as V), cases.map((c, i) => [c, edge(v.edges[i])]), edge(v.edges[cases.length]));
        } else if (k === 'ret') b.ret(conv(v.own[0] as V, resultRep));
        else throw refuse(v, `${k}${v.kind === 'runtime' ? ` ${v.attrs.target}` : ''} is not compiled yet`);
      }
    }
    b.origin();
    b.loc(null);
  });
  fn.meta.reps = isDirect ? ['tagged', 'tagged', ...paramReps] : ['tagged', 'tagged', 'tagged', 'int32', 'int32'];
  fn.meta.result = resultRep;
  fn.meta.direct = isDirect;
  fn.meta.name = f.name;
}

// ---------------------------------------------------------------- the module
export interface WholeProgram {
  ir: ModuleOf<MidIR>;
  shell: WasmModule;
  names: string[];
  module: RuntimeModule;
  image: Image;
  tjs: ModuleOf<TjsIR>;
  /** the program's functions: compiled, refused (and why), and named by closures without IR */
  compiled: string[];
  rejected: Map<string, string>;
  rejectedAt: Map<string, Loc | null>;
  withoutIR: string[];
  /** the profile compiled with, matched with the program's functions (null: none) */
  profile: ProfileMatch | null;
}

/** the JavaScript name of a function a closure names: its listing's name, or the name of one never compiled. V8's
 * listing prints a function's debug name, which for an anonymous function is the name its parser inferred from the
 * context (`obj.method`, `console.log.f`: identifiers joined by dots); such a function's `name` is empty (CTK-JS-004
 * design-doc/01 §13.10) */
const jsName = (module: ModuleOf<IgnIR>, target: string): string => {
  const f = module.fns.find(g => g.name === target);
  return functionNameOf(f ? ((f.meta.name as string | undefined) ?? target) : target);
};

/** Compile a whole program: ign to one mid module with `_start` (WASI). `gc`: the collector's options (rtq/gc.ts: the
 * stress mode's interval, the heap verifier); `profile`: a training run's profile (speculateWhole). */
export function compileWhole(module: ModuleOf<IgnIR>, opts: { gc?: GcOptions; profile?: Profile } = {}): WholeProgram {
  const { tjs, rejected, rejectedAt, profile } = speculateWhole(module, { profile: opts.profile });
  const m = new RuntimeModule(TAGGING, { pages: 1, maxPages: MAX_PAGES, start: 0 });
  m.gc = { ...opts.gc };
  m.strict = !!module.meta.strict;
  m.importFunction('wasi_snapshot_preview1', 'fd_write', ['i32', 'i32', 'i32', 'i32'], ['i32']);
  m.importFunction('wasi_snapshot_preview1', 'clock_time_get', ['i32', 'i64', 'i32'], ['i32']);
  const image = new Image();
  m.image = image;
  image.tableIndex = n => m.tableIndex(n);
  const builtins = new Set(lower(checkedRuntime(), m));
  // the shared function infos: one per function a closure names, with its code (a stub when it has none)
  const sfis = new Map<string, number>();
  const withoutIR: string[] = [];
  const sfiOf = (target: string): number => {
    let s = sfis.get(target);
    if (s !== undefined) return s;
    const f = module.fns.find(g => g.name === target);
    const compiled = tjs.fns.some(g => g.name === target);
    if (!f) withoutIR.push(target);
    const code = compiled ? m.tableIndex(callName(target)) : m.tableIndex(f ? 'NotCompiledStub' : 'NoIRStub');
    const flags = (m.strict ? 1 : 0) | (f?.meta.argv ? 2 : 0) | (f ? 0 : 4);
    s = image.sharedFunctionInfo(jsName(module, target), f ? declaredParams(f).length : 0, flags, code, f ? expectedProperties(f) : 0);
    sfis.set(target, s);
    return s;
  };
  const T = m.tagged;
  const fns = new Map(tjs.fns.map(f => [f.name, f]));
  const sigOf = (f: AnyFn): [MidType[], MidType[]] => [(f.meta.reps as Rep[]).map(r => midOf(m, r)), [midOf(m, f.meta.result as Rep)]];
  for (const f of tjs.fns) {
    if (builtins.has(callName(f.name))) throw new Error(`the program's function ${f.name} has the name of a runtime builtin`);
    m.declare(callName(f.name), [T, T, T, 'i32', 'i32'], [T]);
    if (f.meta.direct) m.declare(directName(f.name), ...sigOf(f));
  }
  for (const f of tjs.fns) {
    const w = { sfiOf, image, fns };
    if (!f.meta.direct) {
      m.define(callName(f.name), [T, T, T, 'i32', 'i32'], [T], (rt, ...ps) => lowerWholeBody(rt, f, ps, w));
      continue;
    }
    m.define(directName(f.name), ...sigOf(f), (rt, ...ps) => lowerWholeBody(rt, f, ps, w));
    m.define(callName(f.name), [T, T, T, 'i32', 'i32'], [T], (rt, closure, receiver, _newTarget, argc, argv) => defineAdapter(rt, f, closure, receiver, argc, argv));
  }
  // _start: the program's function, called with an undefined receiver and no arguments
  const main = module.fns[0]?.name ?? 'main';
  m.define('_start', [], [], rt => {
    const closure = rt.call('CreateClosure', rt.taggedConst(sfiOf(main)), rt.imageObject('NativeContext'));
    rt.call('RunMain', closure);
    rt.ret();
  });
  m.exported = n => n === '_start';
  // the memory: the image, the root stack, then the heap
  const { datas, end } = image.finish();
  m.datas.push(...datas);
  const base = Math.ceil(end / 8) * 8;
  m.gc.image = { end, objects: image.objects };
  m.memory.rootStack = { base, size: ROOT_STACK_BYTES };
  m.memory.start = base + ROOT_STACK_BYTES;
  m.memory.pages = Math.ceil((m.memory.start + HEAP_BYTES) / PAGE);
  const { ir, shell, names } = m.finish();
  // a handler no throwing op reaches any more (a try whose ops the types made unboxed, CTK-JS-013) is not reached in
  // mid either: its block goes, so that it does not use values its missing predecessors would have defined
  const program = new Set(tjs.fns.flatMap(f => [callName(f.name), directName(f.name)]));
  for (const fn of ir.fns as AnyFn[]) {
    if (!program.has(fn.name)) continue;
    const rpo = tk.std.depthFirst(fn).rpo as Block[];
    if (rpo.length === fn.blocks.length) continue;
    const live = new Set(rpo);
    fn.removeBlocks((fn.blocks as Block[]).filter(x => !live.has(x)));
    fn.orderBlocks(rpo);
  }
  keepRoots(ir, m);
  removeDeadFunctions(shell, ir);
  return { ir, shell, names: [...(ir.meta as ModuleMeta).fnNames], module: m, image, tjs, compiled: tjs.fns.map(f => f.name), rejected, rejectedAt, withoutIR, profile };
}


/** the distinct `this.x = …` stores of a function: the in-object slots of the objects `new` makes with it (V8's
 * parser estimates the same, CTK-JS-004 design-doc/01 §5.3) */
function expectedProperties(f: AnyFn): number {
  const receiver = (f.params as V[])[1];
  const keys = new Set<string>();
  for (const v of f.values() as V[]) if (v.kind === 'set_named' && v.args[0] === receiver) keys.add(v.attrs.key as string);
  return keys.size;
}

interface WholeLowering {
  sfiOf: (target: string) => number;
  image: Image;
  /** the program's functions in tjs, by name (a direct call's callee: whether it has a direct entry) */
  fns: Map<string, AnyFn>;
}

const midOf = (m: RuntimeModule, rep: Rep | undefined): MidType => (rep === 'tagged' ? m.tagged : rep === 'float64' ? 'f64' : 'i32');

/** a function's uniform entry, when it has a direct one (CTK-JS-013 design-doc/01 §3.4): the arguments read (undefined
 * past argc), the direct entry called, its result boxed; an exception it signalled by the pending exception alone
 * (an untagged result) becomes the `exception` root. A closed function with an untagged parameter is called only
 * directly: its uniform entry aborts, so that a wrong analysis fails loudly */
function defineAdapter(rt: Rt, f: AnyFn, closure: V, receiver: V, argc: V, argv: V): void {
  const reps = (f.meta.reps as Rep[]).slice(2);
  if (reps.some(r => r !== 'tagged')) {
    rt.abort(ABORT.internal);
    return;
  }
  const args = reps.map((_, i) => tagged(rt.argument(argc, argv, rt.int32(i))));
  const r = rt.call(directName(f.name), tagged(closure), tagged(receiver), ...args);
  const result = f.meta.result as Rep;
  if (result === 'tagged') {
    rt.ret(r);
    return;
  }
  const threw = rt.label('threw');
  rt.markCold(threw);
  rt.branchOut(rt.hasPending(), threw);
  rt.ret(tagged(result === 'float64' ? rt.float64ToNumber(r) : result === 'int32' ? rt.numberFromInt32(r) : rt.booleanFrom(r)));
  rt.bind(threw);
  rt.ret(rt.root('exception'));
}

/** the unboxed tjs ops that are one mid op */
const F64_MID: Record<string, string> = {
  float64_add: 'f64.add',
  float64_sub: 'f64.sub',
  float64_mul: 'f64.mul',
  float64_div: 'f64.div',
  float64_neg: 'f64.neg',
  float64_eq: 'f64.eq',
  float64_lt: 'f64.lt',
  float64_le: 'f64.le',
  float64_gt: 'f64.gt',
  float64_ge: 'f64.ge',
  int32_to_float64: 'f64.convert_i32_s',
  uint32_to_float64: 'f64.convert_i32_u',
};

/** ToInt32 of a double: in (-2^31 - 1, 2^31) the truncation (NaN fails the test and takes the slow path, which gives 0);
 * elsewhere Rt.float64ToInt32's exact modulo, cold */
function float64ToInt32(rt: Rt, x: V): V {
  const b = rt.b as B;
  const done = rt.label('int32', ['i32']);
  const slow = rt.label('to_int32');
  rt.markCold(slow);
  rt.branchOut(b['i32.eqz'](b['f64.lt'](b['f64.abs'](x), rt.float64(2 ** 31))), slow);
  rt.goto(done, b['i32.trunc_sat_f64_s'](x));
  rt.bind(slow);
  rt.goto(done, rt.float64ToInt32(x));
  return rt.bind(done)[0];
}

/** JavaScript's % on doubles: two positive int32s inline (their remainder is positive, so never -0), anything else
 * Float64Mod (generic.rtq: musl's fmod), cold */
function float64Mod(rt: Rt, x: V, y: V): V {
  const b = rt.b as B;
  const done = rt.label('mod', ['f64']);
  const slow = rt.label('fmod');
  rt.markCold(slow);
  const xi = b['i32.trunc_sat_f64_s'](x);
  const yi = b['i32.trunc_sat_f64_s'](y);
  const exact = b['i32.and'](b['f64.eq'](b['f64.convert_i32_s'](xi), x), b['f64.eq'](b['f64.convert_i32_s'](yi), y));
  const positive = b['i32.and'](b['i32.gt_s'](xi, rt.int32(0)), b['i32.gt_s'](yi, rt.int32(0)));
  rt.branchOut(b['i32.eqz'](b['i32.and'](exact, positive)), slow);
  rt.goto(done, b['f64.convert_i32_s'](b['i32.rem_u'](xi, yi)));
  rt.bind(slow);
  rt.goto(done, rt.call('Float64Mod', x, y));
  return rt.bind(done)[0];
}

/** the double of a tagged value the types prove a Number: a Smi's value, or a HeapNumber's (its address derived and
 * loaded at once) */
function numberToFloat64(rt: Rt, x: V): V {
  const done = rt.label('f64', ['f64']);
  const smi = rt.label('smi');
  const heap = rt.label('heap_number');
  rt.branch(rt.isSmi(x), smi, heap);
  rt.bind(smi);
  rt.goto(done, rt.smiToFloat64(x));
  rt.bind(heap);
  rt.goto(done, rt.heapNumberValue(x));
  return rt.bind(done)[0];
}

function lowerWholeBody(rt: Rt, f: AnyFn, params: V[], w: WholeLowering): void {
  const b = rt.b as B;
  const m = rt.module;
  const throws = checkedRuntime().throws;
  const out = new Map<V, V>();
  // values of representation tagged are roots for the collector's root pass (rtq/gc.ts)
  (f.params as V[]).forEach((p, i) => out.set(p, p.rep === 'tagged' ? tagged(params[i]) : params[i]));
  const { rpo } = tk.std.depthFirst(f);
  const start = new Map<Block, Block>();
  for (const blk of rpo as Block[]) {
    const mb = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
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
  for (const blk of rpo as Block[]) {
    b.at(start.get(blk)!);
    const term = blk.terminator as V | undefined;
    handler = term && term.kind === 'catch_branch' ? () => edge(term.edges[0]) : null;
    for (const v of blk.values() as V[]) {
      const k = v.kind;
      if (k === 'arg') continue;
      b.origin(v);
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      let r: V | undefined;
      const a = (i: number): V => of(v.args[i] as V);
      if (k === 'int32_constant') r = rt.int32(v.attrs.value);
      else if (k === 'tagged_constant') r = constant(v.attrs.value);
      else if (k === 'oddball_constant') r = v.attrs.which === 'hole' ? rt.root('the_hole') : rt.oddball(v.attrs.which);
      else if (k === 'string_constant') r = rt.taggedConst(w.image.string(v.attrs.value));
      else if (k === 'argument') r = rt.argument(a(0), a(1), rt.int32(v.attrs.index));
      else if (k === 'generic_binary') r = builtin(BINARY_BUILTIN[v.attrs.operator], a(0), a(1));
      else if (k === 'generic_unary') r = builtin(UNARY_BUILTIN[v.attrs.operator], a(0));
      else if (k === 'generic_compare') r = builtin(COMPARE_BUILTIN[v.attrs.operator], a(0), a(1));
      else if (k === 'generic_to_boolean') r = builtin('ToBoolean', a(0));
      else if (k === 'generic_is') r = IS[v.attrs.which](a(0));
      else if (k === 'generic_typeof_is') {
        const kind = rt.call('TypeofKind', a(0));
        r = (TYPEOF_CODES[v.attrs.literal] ?? []).reduce((acc: V, code) => b['i32.or'](acc, b['i32.eq'](kind, rt.int32(code))), rt.int32(0));
      } else if (k === 'bit_to_tagged') r = rt.booleanFrom(a(0));
      else if (k === 'bit_not') r = b['i32.eqz'](a(0));
      else if (k === 'runtime_call') {
        const name = v.attrs.builtin as string;
        if (m.sig(name).results[0] !== m.tagged) throw new Error(`${f.name}: runtime_call ${name} does not give a tagged value`);
        r = builtin(name, ...(v.args as V[]).map(of));
      } else if (k === 'call_js') {
        const [callee, receiver, ...args] = (v.args as V[]).map(of);
        r = rt.callJS(callee, receiver, args);
        guard(threwTagged(r));
      } else if (k === 'construct_js') {
        const [callee, newTarget, ...args] = (v.args as V[]).map(of);
        r = rt.callWithArguments('Construct', [callee, newTarget], args);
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
      else if (k === 'jump') b.jump(edge(v.edges[0]));
      else if (k === 'br') b.br(of(v.own[0]), edge(v.edges[0]), edge(v.edges[1]));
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
