// translate.ts — a program's bytecode to ign, one IR function per bytecode function.
//
// Control. A bytecode function is a sequence of instructions with jumps to offsets. Its basic blocks start at offset 0,
// at every jump target and after every instruction that ends one (a jump, Return, Throw). `successors` says where control
// goes after each instruction. Each reachable block becomes an IR block named after its offset (`b29`); a conditional
// jump becomes `br`, the others `jump`, Return `ret`.
//
// Registers. V8's interpreter keeps a function's state in an accumulator, the registers r0…, the parameters and the
// current context. Here each of them is a variable of an SSA builder (mid's VariableSsa, Braun et al.): a bytecode that
// writes one calls writeVar, one that reads calls readVar, and the builder makes the block parameters where two values
// meet. Ldar, Star and Mov therefore produce no IR at all. A block is sealed once all its predecessors are translated:
// blocks are translated in offset order, so a loop header is sealed at its JumpLoop.
//
// The bytecodes. TRANSLATIONS is a table from a bytecode's name to the function that translates one instruction of it,
// given a `Tx`: the instruction, its registers, the accumulator and the context as SSA variables, the builder, the
// function's constants, and the edges out of the current block. The names of the table are the bytecodes this
// translator supports (TRANSLATED); any other is an `UnsupportedError` naming it, and `translate` skips that function and
// reports it, so one unsupported function does not hide the rest of a program.
//
// Every value records where it came from with `b.loc`: the function, the bytecode offset and the instruction's text, so
// a trace of any later stage ends at a line of node's listing.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { VariableSsa } from '@go-go-golems/ctk-mid/variable-ssa';
import { printInstr, regAfter, regRef } from './decode.ts';
import type { Instr } from './decode.ts';
import { Ign, RUNTIME_FUNCTIONS, THROWING, regexpFlags } from './ir.ts';
import type { IgnIR } from './ir.ts';
import { ImportError } from './program.ts';
import type { BytecodeFunction, Constant, Program } from './program.ts';
import type { RawHandler as RawHandlerRow } from './program.ts';
import { jumpDestination, switchTable } from './verify.ts';
import { booleanBranchProblems } from './verify-ign.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type B = AnyBuilder & Record<string, any>;

export class UnsupportedError extends Error {
  declare fn: string;
  declare bytecode: string;
  constructor(fn: string, offset: number, bytecode: string, why: string) {
    super(`${fn} @${offset}: ${bytecode}: ${why}`);
    this.name = 'UnsupportedError';
    this.fn = fn;
    this.bytecode = bytecode;
  }
}

/** mid's SSA builder for an IR without value types: parameters are plain, and a variable read before any write is undefined */
class RegSsa extends VariableSsa {
  newBlock(name: string): Block {
    const blk = this.b.block(name) as Block;
    this.adopt(blk);
    return blk;
  }
  override newVarParam(blk: Block, x: number): V {
    const [p] = this.b.params(blk, 1) as V[];
    this.varParams.set(p, x);
    return p;
  }
  override initialValue(): V {
    return (this.b as B).oddball('undefined') as V;
  }
}

/** the SSA variables: the accumulator, the current context, then the receiver and the arguments, then the registers */
const ACC = 0;
const CTX = 1;
const FIRST_PARAM = 2;

// ---------------------------------------------------------------- control
/** the conditional jumps: [the test of the accumulator, whether the jump is taken when it holds] */
const JUMP_IF: Record<string, [string, boolean]> = {
  JumpIfTrue: ['', true],
  JumpIfFalse: ['', false],
  JumpIfToBooleanTrue: ['to_boolean', true],
  JumpIfToBooleanFalse: ['to_boolean', false],
  JumpIfNull: ['null', true],
  JumpIfNotNull: ['null', false],
  JumpIfUndefined: ['undefined', true],
  JumpIfNotUndefined: ['undefined', false],
  JumpIfUndefinedOrNull: ['nullish', true],
  JumpIfJSReceiver: ['receiver', true],
};

/** a jump's form without `Constant`: JumpIfNullConstant is JumpIfNull with its distance in the constant pool */
const immediate = (name: string): string => (name.startsWith('Jump') && name.endsWith('Constant') ? name.slice(0, -'Constant'.length) : name);

/** where a jump goes (importProgram verified that it is an instruction's offset, the one V8 printed) */
const target = (t: Tx): number => jumpDestination(t.i, t.f.constants)!;
/** a switch's cases: each value and where it goes */
const switchCases = (t: Tx): [number, number][] => switchTable(t.i, t.f.constants);

/**
 * Where control goes after an instruction: null when it continues with the next instruction like any other, else the
 * offsets it may continue at (none for Return and Throw; for a conditional jump, the target, then the next instruction;
 * for a switch, each case's target, then the next instruction).
 */
function successors(t: Tx): number[] | null {
  // A logical edge for discovery and sealing. The physical edge comes from entry.
  if (t.f.resumeKind && t.i.name === 'SuspendGenerator') return [t.next()];
  const n = immediate(t.i.name);
  if (n === 'Return' || n === 'Throw' || n === 'ReThrow') return [];
  if (n === 'Jump' || n === 'JumpLoop') return [target(t)];
  if (n in JUMP_IF) return [target(t), t.next()];
  if (n === 'SwitchOnSmiNoFeedback') return [...switchCases(t).map(([, o]) => o), t.next()];
  if (n.startsWith('Jump') || n.startsWith('Switch')) return t.unsupported('a jump the translator does not know');
  return null;
}

// ---------------------------------------------------------------- one instruction
/** what translating one instruction can use */
export interface Tx {
  readonly b: B;
  readonly i: Instr;
  readonly f: BytecodeFunction;
  readonly program: Program;
  /** the IR function's first parameter: the function object being run (V8's <closure>) */
  readonly closure: V;
  /** a register operand's current value, and an assignment to it */
  get(operand: number): V;
  set(operand: number, v: V): void;
  /** the registers of a list operand: `count` registers from `first` */
  list(first: number, count: number): V[];
  acc(): V;
  setAcc(v: V): void;
  /** the current context */
  ctx(): V;
  setCtx(v: V): void;
  /** constant pool entry `index`, and the same as a string (a property's or a variable's name) */
  constant(index: number): Constant;
  name(index: number): string;
  /** the call's actual arguments (the IR function's `argv` parameter, which only functions that read it have) */
  argv(): V;
  /** the offset of the next instruction */
  next(): number;
  /** end the block: to the block at `offset`; to one of two by a condition */
  jump(offset: number): void;
  branch(cond: V, ifTrue: number, ifFalse: number): void;
  /** to the block of the first case whose value is `value`'s, else to `dflt` */
  switchOn(value: V, cases: [number, number][], dflt: number): void;
  /** this instruction cannot be translated, because… */
  unsupported(why: string): never;
  /** throw `v`: to the instruction's handler when it is inside a try, else out of the function */
  throwValue(v: V): void;
}

type Translation1 = (t: Tx, o: number[]) => void;

// Match CreateFunctionContext's count of captured bindings. Only scopes
// imported without size information need the whole-program upper bound.
function scopeSlots(t: Tx, index: number): number {
  const c = t.constant(index);
  return c.kind === 'scope' ? c.slots ?? -1 : -1;
}

const BINARY: Record<string, string> = { Add: 'add', Sub: 'sub', Mul: 'mul', Div: 'div', Mod: 'mod', Exp: 'exp', BitwiseOr: 'bitor', BitwiseXor: 'bitxor', BitwiseAnd: 'bitand', ShiftLeft: 'shl', ShiftRight: 'sar', ShiftRightLogical: 'shr' };
const COMPARE: Record<string, string> = { TestEqual: 'eq', TestEqualStrict: 'strict_eq', TestLessThan: 'lt', TestGreaterThan: 'gt', TestLessThanOrEqual: 'le', TestGreaterThanOrEqual: 'ge' };
const UNARY: Record<string, string> = { Inc: 'inc', Dec: 'dec', Negate: 'neg', BitwiseNot: 'bitnot', ToNumeric: 'to_numeric' };
const ODDBALL: Record<string, string> = { LdaUndefined: 'undefined', LdaNull: 'null', LdaTheHole: 'hole', LdaTrue: 'true', LdaFalse: 'false' };
/** TestTypeOf's flag: the typeof literal compared with, in the order of V8's TYPEOF_LITERAL_LIST; `other` stands for a
 * literal no value's typeof is, so the test is false */
const TYPEOF_LITERALS = ['number', 'string', 'symbol', 'boolean', 'bigint', 'undefined', 'function', 'object', 'other'];
/** ObjectLiteral::kHasNullPrototype, among CreateObjectLiteral's and CloneObject's flags (src/ast/ast.h) */
const NULL_PROTOTYPE = 1 << 4;
/** the bytecodes that read the call's actual arguments: a function with one gets the `argv` parameter */
const READS_ARGV = new Set(['CreateRestParameter', 'CreateUnmappedArguments']);
export const readsArguments = (f: BytecodeFunction): boolean => f.instrs.some(i => READS_ARGV.has(i.name));

/** a call: the callee, the receiver, the arguments, the feedback slot */
const call = (t: Tx, callee: V, receiver: V, args: V[], slot: number): void => t.setAcc(t.b.call(callee, receiver, ...args, { slot }));
/** a table of translations, one per entry of `names`, made by `f` */
const each = <T>(names: Record<string, T>, f: (name: string, x: T) => [string, Translation1]): Record<string, Translation1> => Object.fromEntries(Object.entries(names).map(([n, x]) => f(n, x)));

/** the translation of each supported bytecode, by name */
export const TRANSLATIONS: Record<string, Translation1> = {
  // ---- moves: no IR, only a change of what a variable names
  Ldar: (t, o) => t.setAcc(t.get(o[0])),
  Star: (t, o) => t.set(o[0], t.acc()),
  ...Object.fromEntries(Array.from({ length: 16 }, (_, r) => [`Star${r}`, (t: Tx) => t.set(-7 - r, t.acc())])),
  Mov: (t, o) => t.set(o[1], t.get(o[0])),
  // ---- constants
  LdaZero: t => t.setAcc(t.b.smi(0)),
  LdaSmi: (t, o) => t.setAcc(t.b.smi(o[0])),
  ...each(ODDBALL, (n, which) => [n, t => t.setAcc(t.b.oddball(which))]),
  GetTemplateObject: (t, o) => {
    const c = t.constant(o[0]);
    if (c.kind !== 'template') return t.unsupported('a missing template record');
    t.setAcc(t.b.template_object({ site: t.f.id + '@' + t.i.offset, raw: c.raw, cooked: c.cooked }));
  },
  LdaConstant: (t, o) => {
    const c = t.constant(o[0]);
    if (c.kind === 'class-builder') t.setAcc(t.b.class_builder({ publicMethods: c.publicMethods }));
    else if (c.kind === 'number') t.setAcc(t.b.num(c.value));
    else if (c.kind === 'string') t.setAcc(t.b.str(c.value));
    else t.unsupported(c.kind === 'inexact' ? `the constant is ${c.what}` : `a ${c.kind} constant`);
  },
  // ---- operators: the register is the left operand, the accumulator the right one; a -Smi form's right operand is its
  // immediate
  ...each(BINARY, (n, op) => [n, (t, o) => t.setAcc(t.b[op](t.get(o[0]), t.acc(), { slot: o[1] }))]),
  ...each(BINARY, (n, op) => [`${n}Smi`, (t, o) => t.setAcc(t.b[op](t.acc(), t.b.smi(o[0]), { slot: o[1] }))]),
  ...each(COMPARE, (n, op) => [n, (t, o) => t.setAcc(t.b[op](t.get(o[0]), t.acc(), { slot: o[1] }))]),
  ...each(UNARY, (n, op) => [n, (t, o) => t.setAcc(t.b[op](t.acc(), { slot: o[0] }))]),
  ToBooleanLogicalNot: t => t.setAcc(t.b.not(t.b.to_boolean(t.acc()))),
  LogicalNot: t => t.setAcc(t.b.not(t.acc())),
  TypeOf: t => t.setAcc(t.b.typeof(t.acc())),
  TestReferenceEqual: (t, o) => t.setAcc(t.b.ref_eq(t.get(o[0]), t.acc())),
  TestNull: t => t.setAcc(t.b.is(t.acc(), 'null')),
  TestUndefined: t => t.setAcc(t.b.is(t.acc(), 'undefined')),
  TestUndetectable: t => t.setAcc(t.b.is(t.acc(), 'nullish')),
  TestTypeOf: (t, o) => t.setAcc(t.b.ref_eq(t.b.typeof(t.acc()), t.b.str(TYPEOF_LITERALS[o[0]] ?? t.unsupported(`typeof literal ${o[0]}`)))),
  // `register instanceof accumulator`, `register in accumulator`
  TestInstanceOf: (t, o) => t.setAcc(t.b.instance_of(t.get(o[0]), t.acc(), { slot: o[1] })),
  TestIn: (t, o) => t.setAcc(t.b.has(t.get(o[0]), t.acc(), { slot: o[1] })),
  // ---- conversions of the accumulator
  ToBoolean: t => t.setAcc(t.b.to_boolean(t.acc())),
  ToName: t => t.setAcc(t.b.to_name(t.acc())),
  ToNumber: (t, o) => t.setAcc(t.b.to_number(t.acc(), { slot: o[0] })),
  ToString: t => t.setAcc(t.b.to_string(t.acc())),
  ToObject: (t, o) => t.set(o[0], t.b.to_object(t.acc())),
  // ---- the global object
  LdaModuleVariable: (t, o) => {
    if (!t.f.file) return t.unsupported('a module without linkage');
    t.setAcc(t.b.module_get({ file: t.f.file, index: o[0] }));
  },
  LdaGlobal: (t, o) => t.setAcc(t.b.global_get({ key: t.name(o[0]), slot: o[1] })),
  LdaGlobalInsideTypeof: (t, o) => t.setAcc(t.b.global_get({ key: t.name(o[0]), slot: o[1], inside_typeof: true })),
  StaGlobal: (t, o) => t.b.global_set(t.acc(), { key: t.name(o[0]), slot: o[1], strict: !!t.f.strict }),
  // ---- contexts
  CreateFunctionContext: (t, o) => t.setAcc(t.b.ctx_new(t.ctx(), { slots: o[1], scope: 'function' })),
  CreateBlockContext: (t, o) => t.setAcc(t.b.ctx_new(t.ctx(), { slots: scopeSlots(t, o[0]), scope: 'block' })),
  PushContext: (t, o) => {
    t.set(o[0], t.ctx());
    t.setCtx(t.acc());
  },
  PopContext: (t, o) => t.setCtx(t.get(o[0])),
  LdaContextSlot: (t, o) => t.setAcc(t.b.ctx_get(t.get(o[0]), { slot: o[1], depth: o[2], immutable: false })),
  LdaImmutableContextSlot: (t, o) => t.setAcc(t.b.ctx_get(t.get(o[0]), { slot: o[1], depth: o[2], immutable: true })),
  LdaCurrentContextSlot: (t, o) => t.setAcc(t.b.ctx_get(t.ctx(), { slot: o[0], depth: 0, immutable: false })),
  LdaImmutableCurrentContextSlot: (t, o) => t.setAcc(t.b.ctx_get(t.ctx(), { slot: o[0], depth: 0, immutable: true })),
  StaContextSlot: (t, o) => t.b.ctx_set(t.get(o[0]), t.acc(), { slot: o[1], depth: o[2] }),
  StaCurrentContextSlot: (t, o) => t.b.ctx_set(t.ctx(), t.acc(), { slot: o[0], depth: 0 }),
  ThrowReferenceErrorIfHole: (t, o) => t.b.throw_if_hole(t.acc(), { key: t.name(o[0]) }),
  CreateClosure: (t, o) => {
    const c = t.constant(o[0]);
    if (c.kind !== 'function') t.unsupported('its constant is not a function');
    else {
      const refused = t.program.refused?.get(c.address);
      t.setAcc(t.b.closure(t.ctx(), { target: t.program.functions.get(c.address)?.id ?? `${c.name || 'anonymous'} (${refused ? `not compiled: ${refused}` : 'never compiled'})`, cell: o[1], flags: o[2] }));
    }
  },
  // ---- objects
  CreateEmptyObjectLiteral: t => t.setAcc(t.b.new_object()),
  // an object or array literal: a fresh copy of its boilerplate, which the listing prints only by its size; the
  // importer recovers it from the program's source (source.ts) or leaves it inexact
  CreateObjectLiteral: (t, o) => {
    const c = t.constant(o[0]);
    const at = `${t.f.id}@${t.i.offset}`;
    if (c.kind === 'empty-object') t.setAcc(t.b.object_literal({ properties: [], null_proto: (o[2] & NULL_PROTOTYPE) !== 0, slot: o[1], at }));
    else if (c.kind === 'object-literal') t.setAcc(t.b.object_literal({ properties: c.properties, null_proto: (o[2] & NULL_PROTOTYPE) !== 0, slot: o[1], at }));
    else t.unsupported(`the literal's boilerplate: ${c.kind === 'inexact' ? c.what : `a ${c.kind} constant`}`);
  },
  CreateArrayLiteral: (t, o) => {
    const c = t.constant(o[0]);
    if (c.kind !== 'array-literal') t.unsupported(`the literal's boilerplate: ${c.kind === 'inexact' ? c.what : `a ${c.kind} constant`}`);
    else t.setAcc(t.b.array_literal({ elements: c.elements, slot: o[1], at: `${t.f.id}@${t.i.offset}` }));
  },
  CloneObject: (t, o) => t.setAcc(t.b.clone_object(t.get(o[0]), { flags: o[1], slot: o[2] })),
  DefineNamedOwnProperty: (t, o) => t.b.define_own(t.get(o[0]), t.acc(), { key: t.name(o[1]), slot: o[2] }),
  // flag 1 of DefineKeyedOwnPropertyInLiteral is kSetFunctionName: an anonymous function defined under a computed key
  // takes the key as its name
  DefineKeyedOwnPropertyInLiteral: (t, o) => t.b.define_own_keyed(t.get(o[0]), t.get(o[1]), t.acc(), { set_name: (o[2] & 1) !== 0, slot: o[3] }),
  // a store to an own property of an object literal under an index key (`{5: v}`), and of a class field
  DefineKeyedOwnProperty: (t, o) => t.b.define_own_keyed(t.get(o[0]), t.get(o[1]), t.acc(), { set_name: (o[2] & 1) !== 0, slot: o[3] }),
  StaInArrayLiteral: (t, o) => t.b.define_own_keyed(t.get(o[0]), t.get(o[1]), t.acc(), { slot: o[2] }),
  DeletePropertyStrict: (t, o) => t.setAcc(t.b.delete(t.get(o[0]), t.acc(), { strict: true })),
  DeletePropertySloppy: (t, o) => t.setAcc(t.b.delete(t.get(o[0]), t.acc(), { strict: false })),
  CreateRegExpLiteral: (t, o) => {
    const c = t.constant(o[0]);
    if (c.kind !== 'string') t.unsupported(`its pattern is ${c.kind === 'inexact' ? c.what : 'not a string'}`);
    else t.setAcc(t.b.regexp({ pattern: c.value, flags: regexpFlags(o[2]) }));
  },
  CreateArrayFromIterable: t => t.setAcc(t.b.array_from(t.acc())),
  GetIterator: (t, o) => t.setAcc(t.i.symbols[0] === 'async'
    ? t.b.async_iterator(t.get(o[0])) : t.b.get_iterator(t.get(o[0]), { slot: o[1] })),
  // ---- for-in: the keys (ForInEnumerate), the loop's state in three registers (ForInPrepare: the keys twice, V8's cache
  // type and cache array, and their number), the test, the next key that is still there, the step
  ForInEnumerate: (t, o) => t.setAcc(t.b.for_in_keys(t.get(o[0]))),
  ForInPrepare: (t, o) => {
    const keys = t.acc();
    t.set(o[0], keys);
    t.set(regAfter(o[0], 1), keys);
    t.set(regAfter(o[0], 2), t.b.for_in_length(keys));
  },
  ForInContinue: (t, o) => t.setAcc(t.b.for_in_continue(t.get(o[0]), t.get(o[1]))),
  ForInNext: (t, o) => t.setAcc(t.b.for_in_next(t.get(o[0]), t.get(o[1]), t.get(regAfter(o[2], 1)))),
  ForInStep: (t, o) => t.setAcc(t.b.for_in_step(t.get(o[0]))),
  // (GetEnumeratedKeyedProperty, `o[k]` in a for-in over o, is emitted only with --enable-enumerated-keyed-access-bytecode,
  // which node 22 leaves off: inside for-in, `o[k]` is GetKeyedProperty)
  CreateEmptyArrayLiteral: (t, o) => t.setAcc(t.b.new_array({ slot: o[0] })),
  GetNamedProperty: (t, o) => t.setAcc(t.b.get_named(t.get(o[0]), { key: t.name(o[1]), slot: o[2] })),
  SetNamedProperty: (t, o) => t.b.set_named(t.get(o[0]), t.acc(), { key: t.name(o[1]), slot: o[2], strict: !!t.f.strict }),
  GetKeyedProperty: (t, o) => t.setAcc(t.b.get_keyed(t.get(o[0]), t.acc(), { slot: o[1] })),
  SetKeyedProperty: (t, o) => t.b.set_keyed(t.get(o[0]), t.get(o[1]), t.acc(), { slot: o[2], strict: !!t.f.strict }),
  // ---- calls: CallUndefinedReceiver<n> and CallProperty<n> name their registers, the others a list
  ...Object.fromEntries([0, 1, 2].map(n => [`CallUndefinedReceiver${n}`, (t: Tx, o: number[]) => call(t, t.get(o[0]), t.b.oddball('undefined'), o.slice(1, 1 + n).map(r => t.get(r)), o[1 + n])])),
  CallUndefinedReceiver: (t, o) => call(t, t.get(o[0]), t.b.oddball('undefined'), t.list(o[1], o[2]), o[3]),
  ...Object.fromEntries(
    [0, 1, 2].map(n => [`CallProperty${n}`, (t: Tx, o: number[]) => {
      const [receiver, ...args] = o.slice(1, 2 + n).map(r => t.get(r));
      call(t, t.get(o[0]), receiver, args, o[2 + n]);
    }]),
  ),
  // CallAnyReceiver has the same operands; V8 emits it only for calls through `with`, private methods and `super`,
  // which wait for later steps
  CallProperty: (t, o) => {
    const [receiver, ...args] = t.list(o[1], o[2]);
    call(t, t.get(o[0]), receiver, args, o[3]);
  },
  // the call with a spread last argument; `new` with new.target in the accumulator
  CallWithSpread: (t, o) => {
    const [receiver, ...args] = t.list(o[1], o[2]);
    t.setAcc(t.b.call_spread(t.get(o[0]), receiver, ...args, { slot: o[3] }));
  },
  Construct: (t, o) => t.setAcc(t.b.construct(t.get(o[0]), t.acc(), ...t.list(o[1], o[2]), { slot: o[3] })),
  ConstructWithSpread: (t, o) => t.setAcc(t.b.construct_spread(t.get(o[0]), t.acc(), ...t.list(o[1], o[2]), { slot: o[3] })),
  // V8's runtime functions that this runtime implements (ir.ts, RUNTIME_FUNCTIONS); the others are refused by name
  CallRuntime: (t, o) => {
    const fn = t.i.symbols[0] ?? '';
    if (!(fn in RUNTIME_FUNCTIONS)) t.unsupported(`the runtime function ${fn} is not implemented`);
    t.setAcc(t.b.runtime(...t.list(o[1], o[2]), { target: fn }));
  },
  // V8's intrinsics (InvokeIntrinsic), from the same table, by their names with the underscore V8 prints
  InvokeIntrinsic: (t, o) => {
    const fn = t.i.symbols[0] ?? '';
    if (!(fn in RUNTIME_FUNCTIONS)) t.unsupported(`the intrinsic ${fn} is not implemented`);
    t.setAcc(t.b.runtime(...t.list(o[1], o[2]), { target: fn }));
  },
  // ---- the arguments of the call
  CreateRestParameter: t => t.setAcc(t.b.rest_args(t.argv(), { from: t.f.parameterCount - 1 })),
  CreateUnmappedArguments: t => t.setAcc(t.b.arguments_object(t.argv())),
  // ---- no operation on the program's values: a debugger statement (no debugger is attached), and a block coverage
  // counter (no coverage is collected)
  Debugger: () => {},
  IncBlockCounter: () => {},
  // ---- control
  Return: t => t.b.ret(t.acc()),
  Throw: t => t.throwValue(t.acc()),
  ReThrow: t => t.throwValue(t.acc()),
  // a catch block's context: in the current one, its slot 2 (V8's THROWN_OBJECT_INDEX) the exception
  CreateCatchContext: (t, o) => {
    const c = t.b.ctx_new(t.ctx(), { slots: scopeSlots(t, o[1]), scope: 'catch' });
    t.b.ctx_set(c, t.get(o[0]), { slot: 2, depth: 0 });
    t.setAcc(c);
  },
  SetPendingMessage: t => t.setAcc(t.b.swap_message(t.acc())),
  Jump: t => t.jump(target(t)),
  JumpConstant: t => t.jump(target(t)),
  JumpLoop: t => t.jump(target(t)),
  ...Object.fromEntries(
    Object.entries(JUMP_IF).flatMap(([n, [test, when]]) => {
      const jumpIf: Translation1 = t => {
        const to = target(t);
        const a = t.acc();
        const cond = test === '' ? a : test === 'to_boolean' ? t.b.to_boolean(a) : t.b.is(a, test);
        t.branch(cond, when ? to : t.next(), when ? t.next() : to);
      };
      // JumpIfJSReceiverConstant would need a jump over 255 bytes after the iterator protocol's test, which V8 never makes
      return n === 'JumpIfJSReceiver' ? [[n, jumpIf]] : [[n, jumpIf], [`${n}Constant`, jumpIf]];
    }),
  ),
  // V8 emits it behind tests that make the accumulator an integer; a value outside the table falls through
  SwitchOnSmiNoFeedback: t => t.switchOn(t.acc(), switchCases(t), t.next()),
};

/** the bytecodes this translator supports */
export const TRANSLATED: ReadonlySet<string> = new Set(Object.keys(TRANSLATIONS));

// ---------------------------------------------------------------- programs and functions
export interface Translation {
  module: ModuleOf<IgnIR>;
  /** the functions that were not translated, and why */
  skipped: { fn: string; error: UnsupportedError }[];
}

/** Translate all bodies by default. A closed workload may select bodies by
 * function id. Keep every declaration so even uncalled closures expose
 * their names and lengths. An unexpected entry must stop the native run. */
export function translate(program: Program, bodies?: ReadonlySet<string>): Translation {
  const module = Ign.module();
  module.meta.strict = program.strict;
  const omitted = new Map<string, { name: string; length: number }>();
  if (bodies) {
    if (!bodies.has('main')) throw new Error('The body selection must include main');
    module.meta.omitted = omitted;
  }
  const skipped: Translation['skipped'] = [];
  for (const f of program.functions.values()) {
    if (bodies && !bodies.has(f.id)) {
      omitted.set(f.id, { name: f.name, length: f.parameterCount - 1 });
      continue;
    }
    try {
      translateFunction(module, f, program);
    } catch (e) {
      if (!(e instanceof UnsupportedError)) throw e;
      if (module.fns.some(g => g.name === f.id)) module.remove(f.id);
      skipped.push({ fn: f.id, error: e });
    }
  }
  return { module, skipped };
}

export function translateFunction(module: ModuleOf<IgnIR>, f: BytecodeFunction, program: Program): void {
  // the handler table (try, catch, finally): an exception inside a range continues at its handler (design §5). V8 lays a
  // range out before its handler, so every edge into a handler is translated before the handler's block
  for (const h of f.handlers) if (h.to > h.handler) throw new UnsupportedError(f.id, h.from, 'its handler table', `the range ${h.from}…${h.to} does not end before its handler ${h.handler}`);
  /** the handler of the innermost range an offset is in */
  const handlerOf = (offset: number): RawHandlerRow | null => {
    let best: RawHandlerRow | null = null;
    for (const h of f.handlers) if (h.from <= offset && offset < h.to && (!best || h.to - h.from < best.to - best.from)) best = h;
    return best;
  };
  const handlerAt = new Set(f.handlers.map(h => h.handler));
  const P = f.parameterCount;
  const readsArgv = readsArguments(f);
  const names = ['closure', 'this', ...Array.from({ length: P - 1 }, (_, i) => `a${i}`), ...(readsArgv ? ['argv'] : [])];
  if (f.resumeKind) names.push('frame');
  const fn = module.fn(f.id, names, (b0: unknown, closure: V, ...params: V[]) => {
    const raw = b0 as B;
    /** the current instruction's handler (null outside every try range) */
    let handler: RawHandlerRow | null = null;
    let splits = 0;
    /** inside a try range, an op that can throw catches into the pending exception, and the block ends after it with a
     * branch to the handler (design §5.2); the translations build ops through this */
    // The throwing ops are known when Ign is defined. Override only those
    // methods, so the native compiler does not require the host's Proxy API.
    // All cursor and location changes stay on raw.
    const b: B = f.handlers.length ? Object.create(raw) : raw;
    if (b !== raw) for (const p of THROWING) {
      b[p] = (...a: unknown[]): V => {
        if (!handler) return raw[p](...a);
        const last = a[a.length - 1];
        const plain = last !== null && typeof last === 'object' && Object.getPrototypeOf(last) === Object.prototype;
        if (!plain && last !== undefined && typeof last !== 'object') throw new Error(`${p}: give its attributes as an object inside a try`);
        const v = raw[p](...(plain ? [...a.slice(0, -1), { ...(last as object), eh: true }] : [...a, { eh: true }])) as V;
        const cont = ssa.newBlock(`b${handlerFrom}_${++splits}`);
        raw.branch('catch_branch', [], [blocks.get(handler.handler)!.to(), cont.to()]);
        ssa.edgesOut();
        ssa.seal(cont);
        cur = cont;
        raw.at(cont);
        return v;
      };
    }
    let handlerFrom = 0;
    const frame = f.resumeKind ? params.pop() : undefined;
    const argv = readsArgv ? params.pop() : undefined;
    const ssa = new RegSsa(raw as AnyBuilder);
    let cur = raw.current as Block;
    const at = new Map<number, number>(f.instrs.map((i, k) => [i.offset, k]));
    const blocks = new Map<number, Block>();
    /** edges into each block not translated yet */
    const left = new Map<number, number>();
    const varOf = (i: Instr, operand: number): number => {
      const r = regRef(operand);
      if (r.kind === 'local') return FIRST_PARAM + P + r.index;
      if (r.kind === 'param') return FIRST_PARAM + r.index;
      if (r.kind === 'context') return CTX;
      throw new UnsupportedError(f.id, i.offset, printInstr(i), 'a write to <closure>');
    };
    /** a terminator was built: tell the SSA builder its edges, and seal the blocks whose predecessors are all known */
    const ended = (to: number[]): void => {
      ssa.edgesOut();
      for (const t of to) {
        left.set(t, left.get(t)! - 1);
        // a handler is sealed when its block is reached: exceptional edges into it are made until then
        if (left.get(t) === 0 && !handlerAt.has(t)) ssa.seal(blocks.get(t)!);
      }
    };
    const edge = (offset: number) => blocks.get(offset)!.to();
    /** what translating instruction k can use */
    const tx = (k: number): Tx => {
      const i = f.instrs[k];
      const t: Tx = {
        b,
        i,
        f,
        program,
        closure,
        get: operand => (regRef(operand).kind === 'closure' ? closure : ssa.readVar(varOf(i, operand), cur)),
        set: (operand, v) => ssa.writeVar(varOf(i, operand), cur, v),
        list: (first, count) => Array.from({ length: count }, (_, n) => t.get(regAfter(first, n))),
        acc: () => ssa.readVar(ACC, cur),
        setAcc: v => ssa.writeVar(ACC, cur, v),
        ctx: () => ssa.readVar(CTX, cur),
        setCtx: v => ssa.writeVar(CTX, cur, v),
        constant: index => f.constants[index] ?? t.unsupported(`constant ${index} is not in the pool`),
        name: index => {
          const c = t.constant(index);
          return c.kind === 'string' ? c.value : t.unsupported(`its name is ${c.kind === 'inexact' ? c.what : 'not a string'}`);
        },
        argv: () => argv ?? t.unsupported('the function has no argv parameter'),
        next: () => f.instrs[k + 1]?.offset ?? t.unsupported('the function ends without a return'),
        jump: offset => {
          raw.jump(edge(offset));
          ended([offset]);
        },
        branch: (cond, ifTrue, ifFalse) => {
          raw.br(cond, edge(ifTrue), edge(ifFalse));
          ended([ifTrue, ifFalse]);
        },
        switchOn: (value, cases, dflt) => {
          raw.switch(value, cases.map(([k, o]) => [k, edge(o)]), edge(dflt));
          ended([...cases.map(([, o]) => o), dflt]);
        },
        unsupported: why => {
          throw new UnsupportedError(f.id, i.offset, printInstr(i), why);
        },
        throwValue: v => {
          const h = handlerOf(i.offset);
          if (!h) return void raw.branch('throw', [v], []);
          raw.raise(v);
          raw.jump(blocks.get(h.handler)!.to());
          ssa.edgesOut();
        },
      };
      return t;
    };

    // ---- the blocks: where they start, and how many edges enter each
    const exits = f.instrs.map((_, k) => successors(tx(k)));
    // Mid uses the block's catch_branch for every throwing call in it. Keep a call outside a
    // protected range out of the block whose handler may need values defined after that call.
    const leaders = new Set<number>([0, ...handlerAt]);
    for (const h of f.handlers) {
      leaders.add(h.from);
      leaders.add(h.to);
    }
    f.instrs.forEach((_, k) => {
      if (exits[k] === null) return;
      for (const t of exits[k]!) leaders.add(t);
      const next = f.instrs[k + 1];
      if (next) leaders.add(next.offset);
    });
    /** where control goes when instruction k ends a block: its successors, or the next block it falls into (null: it does not end one) */
    const blockExits = (k: number): number[] | null => {
      if (exits[k] !== null) return exits[k];
      const next = f.instrs[k + 1]?.offset;
      return next !== undefined && leaders.has(next) ? [next] : null;
    };
    left.set(0, 1); // the IR's entry block jumps to offset 0
    const reachable = new Set<number>();
    const work = [0];
    while (work.length) {
      const start = work.pop()!;
      if (reachable.has(start)) continue;
      reachable.add(start);
      for (let k = at.get(start)!; ; k++) {
        if (!f.instrs[k]) throw new UnsupportedError(f.id, start, 'its block', 'the bytecode runs off its end');
        // an instruction inside a try range may continue at its handler: an edge the SSA builder learns of when it is made
        const h = handlerOf(f.instrs[k].offset);
        if (h) work.push(h.handler);
        const out = blockExits(k);
        if (!out) continue;
        for (const t of out) {
          left.set(t, (left.get(t) ?? 0) + 1);
          work.push(t);
        }
        break;
      }
    }
    for (const o of [...reachable].sort((x, y) => x - y)) blocks.set(o, ssa.newBlock(`b${o}`));

    // ---- the entry: the parameters and the closure's context into their variables
    params.forEach((p, k) => ssa.writeVar(FIRST_PARAM + k, cur, p));
    ssa.writeVar(CTX, cur, raw.context(closure));
    const resumes: [number, number][] = [];
    if (frame) f.instrs.forEach((i, k) => {
      if (i.name === 'ResumeGenerator' && reachable.has(i.offset)) resumes.push([f.instrs[k - 1].operands[3], i.offset]);
    });
    if (resumes.length) tx(0).switchOn(raw.frame_site(frame), resumes, 0);
    else tx(0).jump(0);

    // ---- one block at a time, in offset order
    for (const [start, block] of blocks) {
      cur = block;
      raw.at(block);
      if (handlerAt.has(start)) {
        // every edge into a handler comes from before it; the exception is in the accumulator, and the context is the
        // one the range's row names
        if (left.get(start)) throw new UnsupportedError(f.id, start, 'its handler', 'control reaches it from after it');
        ssa.seal(block);
        raw.loc(`${f.id}@${start}`, 'the handler');
        ssa.writeVar(ACC, cur, raw.caught());
        const row = f.handlers.find(h => h.handler === start)!;
        ssa.writeVar(CTX, cur, ssa.readVar(FIRST_PARAM + P + row.data, cur));
      }
      for (let k = at.get(start)!; ; k++) {
        handler = handlerOf(f.instrs[k].offset);
        handlerFrom = f.instrs[k].offset;
        const t = tx(k);
        raw.loc(`${f.id}@${t.i.offset}`, printInstr(t.i));
        if (frame && t.i.name === 'SuspendGenerator') {
          const [, , count, site] = t.i.operands;
          const slots = Array.from({ length: 1 + P + count }, (_, j) => ssa.readVar(CTX + j, cur));
          raw.frame_save(frame, ...slots, { site, offset: t.i.offset, purpose: t.i.symbols[0] });
          raw.ret(t.acc());
        } else if (frame && t.i.name === 'ResumeGenerator') {
          for (let j = 0; j < 1 + P + t.i.operands[2]; j++) ssa.writeVar(CTX + j, cur, raw.frame_get(frame, { index: j }));
          t.setAcc(b.frame_resume(frame));
        } else {
          const translation = TRANSLATIONS[t.i.name] ?? t.unsupported('no translation yet');
          translation(t, t.i.operands);
        }
        if (exits[k] !== null) break;
        const out = blockExits(k);
        if (out) {
          // the block falls into the next one
          handler = null;
          raw.loc(null);
          t.jump(out[0]);
          break;
        }
      }
    }
    handler = null;
    raw.loc(null);
  });
  // a handler whose try range has nothing that can throw has no edge into it (`try { return x } finally {…}`): it is
  // unreachable, and the values it reads (the context register) do not dominate it; it goes (CTK-JS-003)
  const { rpo } = tk.std.depthFirst(fn);
  const reachable = new Set(rpo);
  fn.removeBlocks(fn.blocks.filter(blk => !reachable.has(blk)));
  if (f.strict) fn.meta.strict = true;
  fn.meta.name = f.name;
  fn.meta.address = f.address;
  fn.meta.key = f.key;
  // its bytecode's size: what tjs's inliner measures a callee by (V8's limits are in bytecode bytes, CTK-JS-017 D4)
  fn.meta.bytecodeSize = f.instrs.reduce((n, i) => n + i.size, 0);
  if (f.mapsIterable) fn.meta.mapsIterable = true;
  if (f.resumeKind) fn.meta.resumeKind = f.resumeKind;
  if (readsArgv) fn.meta.argv = true;
  // JumpIfTrue and JumpIfFalse branch on the accumulator as it is: V8 emits them only where it holds a boolean
  const problems = booleanBranchProblems(fn);
  if (problems.length) throw new ImportError(problems[0]);
}
