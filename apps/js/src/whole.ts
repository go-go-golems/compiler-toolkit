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
import type { MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import './builtins.ts';
import './numtables.ts';
import { Image } from './image.ts';
import type { IgnIR } from './ir.ts';
import { declaredParams } from './ir.ts';
import { BINARY_BUILTIN, COMPARE_BUILTIN, TYPEOF_CODES, UNARY_BUILTIN } from './lower.ts';
import type { LiteralValue } from './program.ts';
import { functionNameOf } from './program.ts';
import { checkedRuntime } from './rtq/classes.ts';
import { TAGGING, isSmiNumber } from './rtq/heap.ts';
import { PAGE, RuntimeModule } from './rtq/lib.ts';
import type { Rt } from './rtq/lib.ts';
import { lower } from './rtq/lower.ts';
import { keepRoots, tagged } from './rtq/gc.ts';
import type { GcOptions } from './rtq/gc.ts';
import { matchProfile } from './profile.ts';
import type { Profile, ProfileMatch } from './profile.ts';
import { fusedTypeof } from './speculate.ts';
import { ARG_REP, GENERIC_BINARY, GENERIC_UNARY, Tjs } from './tjs.ts';
import type { Rep, TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** the mid name of a JavaScript function's code (its uniform entry) */
export const callName = (f: string): string => `${f}#call`;

/** the root stack's size: 128 Ki arguments in flight */
export const ROOT_STACK_BYTES = 1 << 20;
/** the heap's first size beyond the image and the root stack; memory.grow adds to it up to MAX_PAGES */
const HEAP_BYTES = 4 << 20;
export const MAX_PAGES = 16384;

// ---------------------------------------------------------------- ign to tjs
const BINARY_OPS = new Set([...Object.keys(GENERIC_BINARY), 'exp']);
const UNARY_OPS = new Set(Object.keys(GENERIC_UNARY));
const COMPARE_OPS = new Set(['eq', 'strict_eq', 'lt', 'gt', 'le', 'ge']);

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

/** Translate every function of a program to tjs for a whole program. `profile`: a training run's (profile.ts), whose
 * entries are found for the program's functions by key; nothing speculates on them yet. */
export function speculateWhole(module: ModuleOf<IgnIR>, opts: { profile?: Profile } = {}): WholeSpeculation {
  const profile = opts.profile ? matchProfile(module, opts.profile) : null;
  const tjs = Tjs.module();
  const rejected = new Map<string, string>();
  const rejectedAt = new Map<string, Loc | null>();
  // block and catch contexts: ign does not know their size; the most slots any function uses
  let maxSlot = 2;
  for (const f of module.fns) for (const v of f.values() as V[]) if (v.kind === 'ctx_get' || v.kind === 'ctx_set') maxSlot = Math.max(maxSlot, v.attrs.slot as number);
  const strict = !!module.meta.strict;
  for (const f of module.fns) {
    try {
      wholeFunction(tjs, f, strict, maxSlot + 1);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      if (tjs.fns.some(g => g.name === f.name)) tjs.remove(f.name);
      rejected.set(f.name, e.message);
      rejectedAt.set(f.name, e.loc);
    }
  }
  return { tjs, rejected, rejectedAt, profile };
}

function wholeFunction(tjs: ModuleOf<TjsIR>, f: AnyFn, strict: boolean, blockContextLength: number): void {
  const refuse = (v: V, why: string): Refusal => new Refusal(`${v.loc ? `${v.loc.where} ${v.loc.text}: ` : ''}${why}`, v.loc);
  const fn = tjs.fn(f.name, ['closure', 'receiver', 'new_target', 'argc', 'argv'], (b0: unknown, closure: V, receiver0: V, _newTarget: V, argc: V, argv: V) => {
    const b = b0 as B;
    const out = new Map<V, V>();
    const bits = new Map<V, V>();
    const [igClosure, igReceiver] = f.params as V[];
    out.set(igClosure, closure);
    // a sloppy function that uses `this` sees the global object for undefined and null
    out.set(igReceiver, !strict && igReceiver.uses.length ? b.runtime_call(receiver0, { builtin: 'ConvertReceiver' }) : receiver0);
    declaredParams(f).forEach((p: V, i: number) => out.set(p, b.argument(argc, argv, { index: i })));
    // ign's argv parameter: only rest_args and arguments_object read it, from the call's argc and argv
    if (f.meta.argv) out.set((f.params as V[])[f.params.length - 1], b.oddball_constant({ which: 'undefined' }));
    const { rpo } = tk.std.depthFirst(f);
    const start = new Map<Block, Block>();
    for (const blk of rpo as Block[]) {
      const t = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
      start.set(blk, t);
      const ps = b.params(t, blk.params.length) as V[];
      (blk.params as V[]).forEach((p, i) => {
        ARG_REP.set(ps[i], 'tagged');
        out.set(p, ps[i]);
      });
    }
    const tagged = (v: V): V => {
      const r = out.get(v);
      if (!r) throw new Error(`${f.name}: ${v.kind} has no tjs value`);
      return r;
    };
    const bit = (v: V): V => bits.get(v) ?? b.generic_to_boolean(tagged(v));
    const condition = (v: V, c: V): void => {
      bits.set(v, c);
      out.set(v, b.bit_to_tagged(c));
    };
    const undef = (): V => b.oddball_constant({ which: 'undefined' });
    const str = (s: string): V => b.string_constant({ value: s });
    const i32 = (n: number): V => b.int32_constant({ value: n });
    const call = (builtin: string, ...args: V[]): V => b.runtime_call(...args, { builtin });
    const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(tagged));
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
        const set = (r: V) => out.set(v, r);
        if (k === 'smi' || k === 'num') set(b.tagged_constant({ value: v.attrs.value }));
        else if (k === 'str') set(str(v.attrs.value));
        else if (k === 'oddball') set(b.oddball_constant({ which: v.attrs.which }));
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
        else if (k === 'ctx_get') set(call('LoadContextSlot', a(0), i32(v.attrs.depth), i32(v.attrs.slot)));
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
        else if (k === 'call') set(b.call_js(...(v.args as V[]).map(tagged)));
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
        } else if (k === 'ret') b.ret(tagged(v.own[0] as V));
        else throw refuse(v, `${k}${v.kind === 'runtime' ? ` ${v.attrs.target}` : ''} is not compiled yet`);
      }
    }
    b.origin();
    b.loc(null);
  });
  fn.meta.reps = ['tagged', 'tagged', 'tagged', 'int32', 'int32'];
  fn.meta.result = 'tagged';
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
  for (const f of tjs.fns) {
    if (builtins.has(callName(f.name))) throw new Error(`the program's function ${f.name} has the name of a runtime builtin`);
    m.declare(callName(f.name), [T, T, T, 'i32', 'i32'], [T]);
  }
  for (const f of tjs.fns) m.define(callName(f.name), [T, T, T, 'i32', 'i32'], [T], (rt, ...ps) => lowerWholeBody(rt, f, ps, { sfiOf, image }));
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
}

const midOf = (m: RuntimeModule, rep: Rep | undefined) => (rep === 'tagged' ? m.tagged : 'i32');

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
      } else if (k === 'create_closure') r = rt.call('CreateClosure', rt.taggedConst(w.sfiOf(v.attrs.target)), a(0));
      else if (k === 'raise') rt.setPending(a(0));
      else if (k === 'take_exception') r = rt.takePending();
      // ---- control
      else if (k === 'throw') {
        rt.setPending(a(0));
        b.ret(rt.root('exception'));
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
  if (propagate) b.at(propagate).ret(rt.root('exception'));
}
