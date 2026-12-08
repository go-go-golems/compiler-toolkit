// translate.ts — a program's bytecode to ign, one IR function per bytecode function.
//
// Control. A bytecode function is a sequence of instructions with jumps to offsets. Its basic blocks start at offset 0,
// at every jump target and after every instruction that ends one (a jump, Return, Throw). `successors` says where control
// goes after each instruction. Each reachable block becomes an IR block named after its offset (`b29`); a conditional
// jump becomes `br`, the others `jump`, Return `ret`.
//
// Registers. V8's interpreter keeps a function's state in an accumulator, the registers r0…, the parameters and the
// current context. Here each of them is a variable of an SSA builder (mid's SsaBuilder, Braun et al.): a bytecode that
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

import type { AnyBuilder, AnyValue, Block as TkBlock, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { SsaBuilder } from '@go-go-golems/ctk-mid';
import { jumpTarget, printInstr, regAfter, regRef } from './decode.ts';
import type { Instr } from './decode.ts';
import { Ign } from './ir.ts';
import type { IgnIR } from './ir.ts';
import type { BytecodeFunction, Constant, Program } from './program.ts';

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
class RegSsa extends SsaBuilder {
  override newBlock(name: string): Block {
    const blk = this.b.block(name) as Block;
    this.incoming.set(blk, []);
    return blk;
  }
  override newVarParam(blk: Block, x: number): V {
    const [p] = this.b.params(blk, 1) as V[];
    this.varParams.set(p, x);
    return p;
  }
  override zeroOf(x: number): V {
    let z = this.zero.get(x);
    if (z) return z;
    const b = this.b as B;
    const here = b.current as Block;
    const term = this.entry.terminator;
    if (term) b.before(term);
    else b.at(this.entry);
    z = b.oddball('undefined') as V;
    b.at(here);
    this.zero.set(x, z);
    return z;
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

/**
 * Where control goes after an instruction: null when it continues with the next instruction like any other, else the
 * offsets it may continue at (none for Return and Throw; for a conditional jump, the target, then the next instruction).
 */
function successors(t: Tx): number[] | null {
  const n = t.i.name;
  if (n === 'Return' || n === 'Throw' || n === 'ReThrow') return [];
  if (n === 'Jump' || n === 'JumpLoop') return [jumpTarget(t.i)!];
  if (n in JUMP_IF) return [jumpTarget(t.i)!, t.next()];
  if (n.startsWith('Jump') || n.startsWith('Switch')) return t.unsupported('a jump through the constant pool or a switch');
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
  /** the offset of the next instruction */
  next(): number;
  /** end the block: to the block at `offset`; to one of two by a condition */
  jump(offset: number): void;
  branch(cond: V, ifTrue: number, ifFalse: number): void;
  /** this instruction cannot be translated, because… */
  unsupported(why: string): never;
}

type Translation1 = (t: Tx, o: number[]) => void;

const BINARY: Record<string, string> = { Add: 'add', Sub: 'sub', Mul: 'mul', Div: 'div', Mod: 'mod', Exp: 'exp', BitwiseOr: 'bitor', BitwiseXor: 'bitxor', BitwiseAnd: 'bitand', ShiftLeft: 'shl', ShiftRight: 'sar', ShiftRightLogical: 'shr' };
const COMPARE: Record<string, string> = { TestEqual: 'eq', TestEqualStrict: 'strict_eq', TestLessThan: 'lt', TestGreaterThan: 'gt', TestLessThanOrEqual: 'le', TestGreaterThanOrEqual: 'ge' };
const UNARY: Record<string, string> = { Inc: 'inc', Dec: 'dec', Negate: 'neg', BitwiseNot: 'bitnot', ToNumeric: 'to_numeric' };
const ODDBALL: Record<string, string> = { LdaUndefined: 'undefined', LdaNull: 'null', LdaTheHole: 'hole', LdaTrue: 'true', LdaFalse: 'false' };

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
  LdaConstant: (t, o) => {
    const c = t.constant(o[0]);
    if (c.kind === 'number') t.setAcc(t.b.num(c.value));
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
  // ---- the global object
  LdaGlobal: (t, o) => t.setAcc(t.b.global_get({ key: t.name(o[0]), slot: o[1] })),
  LdaGlobalInsideTypeof: (t, o) => t.setAcc(t.b.global_get({ key: t.name(o[0]), slot: o[1], inside_typeof: true })),
  StaGlobal: (t, o) => t.b.global_set(t.acc(), { key: t.name(o[0]), slot: o[1] }),
  // ---- contexts
  CreateFunctionContext: (t, o) => t.setAcc(t.b.ctx_new(t.ctx(), { slots: o[1], scope: 'function' })),
  CreateBlockContext: t => t.setAcc(t.b.ctx_new(t.ctx(), { slots: -1, scope: 'block' })),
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
    else t.setAcc(t.b.closure(t.ctx(), { target: t.program.functions.get(c.address)?.id ?? `${c.name || 'anonymous'} (never compiled)`, cell: o[1], flags: o[2] }));
  },
  // ---- objects
  CreateEmptyObjectLiteral: t => t.setAcc(t.b.new_object()),
  CreateEmptyArrayLiteral: (t, o) => t.setAcc(t.b.new_array({ slot: o[0] })),
  GetNamedProperty: (t, o) => t.setAcc(t.b.get_named(t.get(o[0]), { key: t.name(o[1]), slot: o[2] })),
  SetNamedProperty: (t, o) => t.b.set_named(t.get(o[0]), t.acc(), { key: t.name(o[1]), slot: o[2] }),
  GetKeyedProperty: (t, o) => t.setAcc(t.b.get_keyed(t.get(o[0]), t.acc(), { slot: o[1] })),
  SetKeyedProperty: (t, o) => t.b.set_keyed(t.get(o[0]), t.get(o[1]), t.acc(), { slot: o[2] }),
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
  // ---- control
  Return: t => t.b.ret(t.acc()),
  Throw: t => t.b.branch('throw', [t.acc()], []),
  Jump: t => t.jump(jumpTarget(t.i)!),
  JumpLoop: t => t.jump(jumpTarget(t.i)!),
  ...each(JUMP_IF, (n, [test, when]) => [n, t => {
    const target = jumpTarget(t.i)!;
    const a = t.acc();
    const cond = test === '' ? a : test === 'to_boolean' ? t.b.to_boolean(a) : t.b.is(a, test);
    t.branch(cond, when ? target : t.next(), when ? t.next() : target);
  }]),
};

/** the bytecodes this translator supports */
export const TRANSLATED: ReadonlySet<string> = new Set(Object.keys(TRANSLATIONS));

// ---------------------------------------------------------------- programs and functions
export interface Translation {
  module: ModuleOf<IgnIR>;
  /** the functions that were not translated, and why */
  skipped: { fn: string; error: UnsupportedError }[];
}

/** Translate every function of the program; one that uses an unsupported bytecode is left out and reported. */
export function translate(program: Program): Translation {
  const module = Ign.module();
  const skipped: Translation['skipped'] = [];
  for (const f of program.functions.values()) {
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
  // a handler table means try, catch or finally: an exception inside its range continues at a handler, which the IR has
  // no way to say yet
  if (f.handlers.length) throw new UnsupportedError(f.id, f.handlers[0].from, 'its handler table', 'try, catch and finally are not translated yet');
  const P = f.parameterCount;
  const names = ['closure', 'this', ...Array.from({ length: P - 1 }, (_, i) => `a${i}`)];
  const fn = module.fn(f.id, names, (b0: unknown, closure: V, ...params: V[]) => {
    const b = b0 as B;
    const ssa = new RegSsa(b as AnyBuilder, new Array(FIRST_PARAM + P + f.registerCount).fill('i32'));
    let cur = b.current as Block;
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
        if (left.get(t) === 0) ssa.seal(blocks.get(t)!);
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
        next: () => f.instrs[k + 1]?.offset ?? t.unsupported('the function ends without a return'),
        jump: offset => {
          b.jump(edge(offset));
          ended([offset]);
        },
        branch: (cond, ifTrue, ifFalse) => {
          b.br(cond, edge(ifTrue), edge(ifFalse));
          ended([ifTrue, ifFalse]);
        },
        unsupported: why => {
          throw new UnsupportedError(f.id, i.offset, printInstr(i), why);
        },
      };
      return t;
    };

    // ---- the blocks: where they start, and how many edges enter each
    const exits = f.instrs.map((_, k) => successors(tx(k)));
    const leaders = new Set<number>([0]);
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
    ssa.writeVar(CTX, cur, b.context(closure));
    b.jump(edge(0));
    ended([0]);

    // ---- one block at a time, in offset order
    for (const [start, block] of blocks) {
      cur = block;
      b.at(block);
      for (let k = at.get(start)!; ; k++) {
        const t = tx(k);
        b.loc(`${f.id}@${t.i.offset}`, printInstr(t.i));
        const translation = TRANSLATIONS[t.i.name] ?? t.unsupported('no translation yet');
        translation(t, t.i.operands);
        if (exits[k] !== null) break;
        const out = blockExits(k);
        if (out) {
          // the block falls into the next one
          b.loc(null);
          t.jump(out[0]);
          break;
        }
      }
    }
    b.loc(null);
  });
  fn.meta.name = f.name;
  fn.meta.address = f.address;
}
