// translate.ts — a program's bytecode to ign, one IR function per bytecode function.
//
// Control. A bytecode function is a sequence of instructions with jumps to offsets. Its basic blocks start at offset 0,
// at every jump target and after every instruction that ends one (a jump, Return, Throw). Each reachable block becomes
// an IR block named after its offset (`b29`); a conditional jump becomes `br`, the others `jump`, Return `ret`.
//
// Registers. V8's interpreter keeps a function's state in an accumulator, the registers r0…, the parameters and the
// current context. Here each of them is a variable of an SSA builder (mid's SsaBuilder, Braun et al.): a bytecode that
// writes one calls writeVar, one that reads calls readVar, and the builder makes the block parameters where two values
// meet. Ldar, Star and Mov therefore produce no IR at all. A block is sealed once all its predecessors are translated:
// blocks are translated in offset order, so a loop header is sealed at its JumpLoop.
//
// Every value records where it came from with `b.loc`: the function, the bytecode offset and the instruction's text, so
// a trace of any later stage ends at a line of node's listing.
//
// A bytecode this file has no case for is an `UnsupportedError` naming it; `translate` skips that function and reports
// it, so one unsupported function does not hide the rest of a program.

import type { AnyBuilder, AnyValue, Block as TkBlock, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { SsaBuilder } from '@go-go-golems/ctk-mid';
import { jumpTarget, printInstr, regAfter, regRef } from './decode.ts';
import type { Instr } from './decode.ts';
import { Ign } from './ir.ts';
import type { IgnIR } from './ir.ts';
import type { BytecodeFunction, Program } from './program.ts';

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

const ACC = 0;
const CTX = 1;
const FIRST_PARAM = 2;

const BINARY: Record<string, string> = { Add: 'add', Sub: 'sub', Mul: 'mul', Div: 'div', Mod: 'mod', Exp: 'exp', BitwiseOr: 'bitor', BitwiseXor: 'bitxor', BitwiseAnd: 'bitand', ShiftLeft: 'shl', ShiftRight: 'sar', ShiftRightLogical: 'shr' };
const COMPARE: Record<string, string> = { TestEqual: 'eq', TestEqualStrict: 'strict_eq', TestLessThan: 'lt', TestGreaterThan: 'gt', TestLessThanOrEqual: 'le', TestGreaterThanOrEqual: 'ge' };
const UNARY: Record<string, string> = { Inc: 'inc', Dec: 'dec', Negate: 'neg', BitwiseNot: 'bitnot', ToNumeric: 'to_numeric' };
const ODDBALL: Record<string, string> = { LdaUndefined: 'undefined', LdaNull: 'null', LdaTheHole: 'hole', LdaTrue: 'true', LdaFalse: 'false' };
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
const ENDS = new Set(['Return', 'Throw', 'ReThrow', 'Jump', 'JumpLoop']);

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
    const unsupported = (i: Instr, why: string): never => {
      throw new UnsupportedError(f.id, i.offset, printInstr(i), why);
    };

    // ---- the blocks: where they start, and how many edges enter each
    const at = new Map<number, number>(f.instrs.map((i, k) => [i.offset, k]));
    const targets = (i: Instr, k: number): number[] => {
      if (i.name === 'Return' || i.name === 'Throw' || i.name === 'ReThrow') return [];
      const t = jumpTarget(i);
      const next = f.instrs[k + 1]?.offset;
      if (i.name === 'Jump' || i.name === 'JumpLoop') return [t!];
      if (i.name in JUMP_IF) return [t!, next];
      if (i.name.startsWith('Jump') || i.name.startsWith('Switch')) return unsupported(i, 'a jump through the constant pool or a switch');
      return [next];
    };
    const leaders = new Set<number>([0]);
    f.instrs.forEach((i, k) => {
      if (!ENDS.has(i.name) && !(i.name in JUMP_IF) && i.name !== 'Return') return;
      for (const t of targets(i, k)) leaders.add(t);
      const next = f.instrs[k + 1];
      if (next) leaders.add(next.offset);
    });
    // reachable blocks, and the number of edges into each
    const edgesIn = new Map<number, number>([[0, 1]]); // the IR's entry block jumps to offset 0
    const reachable = new Set<number>();
    const work = [0];
    while (work.length) {
      const start = work.pop()!;
      if (reachable.has(start)) continue;
      reachable.add(start);
      for (let k = at.get(start)!; ; k++) {
        const i = f.instrs[k];
        if (!i) throw new Error(`${f.id}: bytecode runs off its end`);
        const ends = ENDS.has(i.name) || i.name in JUMP_IF || i.name === 'Return' || leaders.has(f.instrs[k + 1]?.offset);
        if (!ends) continue;
        for (const t of targets(i, k)) {
          edgesIn.set(t, (edgesIn.get(t) ?? 0) + 1);
          work.push(t);
        }
        break;
      }
    }
    const blocks = new Map<number, Block>();
    for (const o of [...reachable].sort((x, y) => x - y)) blocks.set(o, ssa.newBlock(`b${o}`));

    // ---- registers as SSA variables
    let cur = b.current as Block;
    const varOf = (i: Instr, operand: number): number => {
      const r = regRef(operand);
      if (r.kind === 'local') return FIRST_PARAM + P + r.index;
      if (r.kind === 'param') return FIRST_PARAM + r.index;
      if (r.kind === 'context') return CTX;
      return unsupported(i, 'a write to <closure>');
    };
    const get = (i: Instr, operand: number): V => (regRef(operand).kind === 'closure' ? closure : ssa.readVar(varOf(i, operand), cur));
    const set = (i: Instr, operand: number, v: V): void => ssa.writeVar(varOf(i, operand), cur, v);
    const acc = (): V => ssa.readVar(ACC, cur);
    const setAcc = (v: V): void => ssa.writeVar(ACC, cur, v);
    const ctx = (): V => ssa.readVar(CTX, cur);
    /** the registers of a list operand: `count` registers from `first` */
    const list = (i: Instr, first: number, count: number): V[] => Array.from({ length: count }, (_, n) => get(i, regAfter(first, n)));
    const constant = (i: Instr, index: number) => f.constants[index] ?? unsupported(i, `constant ${index} is not in the pool`);
    const name = (i: Instr, index: number): string => {
      const c = constant(i, index);
      return c.kind === 'string' ? c.value : unsupported(i, `its name is ${c.kind === 'inexact' ? c.what : 'not a string'}`);
    };
    /** a terminator was built: tell the SSA builder its edges, and seal the blocks whose predecessors are all known */
    const left = new Map(edgesIn);
    const ended = (to: number[]): void => {
      ssa.edgesOut();
      for (const t of to) {
        left.set(t, left.get(t)! - 1);
        if (left.get(t) === 0) ssa.seal(blocks.get(t)!);
      }
    };
    const edge = (offset: number) => blocks.get(offset)!.to();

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
        const i = f.instrs[k];
        const o = i.operands;
        const next = f.instrs[k + 1]?.offset;
        b.loc(`${f.id}@${i.offset}`, printInstr(i));
        const n = i.name;
        if (n === 'Ldar') setAcc(get(i, o[0]));
        else if (n === 'Star') set(i, o[0], acc());
        else if (/^Star\d+$/.test(n)) ssa.writeVar(FIRST_PARAM + P + Number(n.slice(4)), cur, acc());
        else if (n === 'Mov') set(i, o[1], get(i, o[0]));
        else if (n === 'LdaZero') setAcc(b.smi(0));
        else if (n === 'LdaSmi') setAcc(b.smi(o[0]));
        else if (n in ODDBALL) setAcc(b.oddball(ODDBALL[n]));
        else if (n === 'LdaConstant') {
          const c = constant(i, o[0]);
          if (c.kind === 'number') setAcc(b.num(c.value));
          else if (c.kind === 'string') setAcc(b.str(c.value));
          else unsupported(i, c.kind === 'inexact' ? `the constant is ${c.what}` : `a ${c.kind} constant`);
        } else if (n in BINARY) setAcc(b[BINARY[n]](get(i, o[0]), acc(), { slot: o[1] }));
        else if (n.endsWith('Smi') && n.slice(0, -3) in BINARY) setAcc(b[BINARY[n.slice(0, -3)]](acc(), b.smi(o[0]), { slot: o[1] }));
        else if (n in COMPARE) setAcc(b[COMPARE[n]](get(i, o[0]), acc(), { slot: o[1] }));
        else if (n in UNARY) setAcc(b[UNARY[n]](acc(), { slot: o[0] }));
        else if (n === 'ToBooleanLogicalNot') setAcc(b.not(b.to_boolean(acc())));
        else if (n === 'LogicalNot') setAcc(b.not(acc()));
        else if (n === 'TypeOf') setAcc(b.typeof(acc()));
        else if (n === 'TestReferenceEqual') setAcc(b.ref_eq(get(i, o[0]), acc()));
        else if (n === 'TestNull') setAcc(b.is(acc(), 'null'));
        else if (n === 'TestUndefined') setAcc(b.is(acc(), 'undefined'));
        else if (n === 'TestUndetectable') setAcc(b.is(acc(), 'nullish'));
        else if (n === 'LdaGlobal') setAcc(b.global_get({ key: name(i, o[0]), slot: o[1] }));
        else if (n === 'LdaGlobalInsideTypeof') setAcc(b.global_get({ key: name(i, o[0]), slot: o[1], inside_typeof: true }));
        else if (n === 'StaGlobal') b.global_set(acc(), { key: name(i, o[0]), slot: o[1] });
        else if (n === 'CreateFunctionContext') setAcc(b.ctx_new(ctx(), { slots: o[1], scope: 'function' }));
        else if (n === 'CreateBlockContext') setAcc(b.ctx_new(ctx(), { slots: -1, scope: 'block' }));
        else if (n === 'PushContext') {
          set(i, o[0], ctx());
          ssa.writeVar(CTX, cur, acc());
        } else if (n === 'PopContext') ssa.writeVar(CTX, cur, get(i, o[0]));
        else if (n === 'LdaContextSlot' || n === 'LdaImmutableContextSlot') setAcc(b.ctx_get(get(i, o[0]), { slot: o[1], depth: o[2], immutable: n.includes('Immutable') }));
        else if (n === 'LdaCurrentContextSlot' || n === 'LdaImmutableCurrentContextSlot') setAcc(b.ctx_get(ctx(), { slot: o[0], depth: 0, immutable: n.includes('Immutable') }));
        else if (n === 'StaContextSlot') b.ctx_set(get(i, o[0]), acc(), { slot: o[1], depth: o[2] });
        else if (n === 'StaCurrentContextSlot') b.ctx_set(ctx(), acc(), { slot: o[0], depth: 0 });
        else if (n === 'ThrowReferenceErrorIfHole') b.throw_if_hole(acc(), { key: name(i, o[0]) });
        else if (n === 'CreateClosure') {
          const c = constant(i, o[0]);
          if (c.kind !== 'function') unsupported(i, 'its constant is not a function');
          else setAcc(b.closure(ctx(), { target: program.functions.get(c.address)?.id ?? `${c.name || 'anonymous'} (never compiled)`, cell: o[1], flags: o[2] }));
        } else if (n === 'CreateEmptyObjectLiteral') setAcc(b.new_object());
        else if (n === 'CreateEmptyArrayLiteral') setAcc(b.new_array({ slot: o[0] }));
        else if (n === 'GetNamedProperty') setAcc(b.get_named(get(i, o[0]), { key: name(i, o[1]), slot: o[2] }));
        else if (n === 'SetNamedProperty') b.set_named(get(i, o[0]), acc(), { key: name(i, o[1]), slot: o[2] });
        else if (n === 'GetKeyedProperty') setAcc(b.get_keyed(get(i, o[0]), acc(), { slot: o[1] }));
        else if (n === 'SetKeyedProperty') b.set_keyed(get(i, o[0]), get(i, o[1]), acc(), { slot: o[2] });
        else if (/^CallUndefinedReceiver[012]$/.test(n)) {
          const argc = Number(n.slice(-1));
          setAcc(b.call(get(i, o[0]), b.oddball('undefined'), ...o.slice(1, 1 + argc).map(r => get(i, r)), { slot: o[1 + argc] }));
        } else if (n === 'CallUndefinedReceiver') setAcc(b.call(get(i, o[0]), b.oddball('undefined'), ...list(i, o[1], o[2]), { slot: o[3] }));
        else if (/^CallProperty[012]$/.test(n)) {
          const argc = Number(n.slice(-1));
          setAcc(b.call(get(i, o[0]), ...o.slice(1, 2 + argc).map(r => get(i, r)), { slot: o[2 + argc] }));
        } else if (n === 'CallProperty' || n === 'CallAnyReceiver') setAcc(b.call(get(i, o[0]), ...list(i, o[1], o[2]), { slot: o[3] }));
        else if (n === 'Return') {
          b.ret(acc());
          break;
        } else if (n === 'Throw') {
          b.branch('throw', [acc()], []);
          break;
        } else if (n === 'Jump' || n === 'JumpLoop') {
          const t = jumpTarget(i)!;
          b.jump(edge(t));
          ended([t]);
          break;
        } else if (n in JUMP_IF) {
          const [test, when] = JUMP_IF[n];
          const t = jumpTarget(i)!;
          const cond = test === '' ? acc() : test === 'to_boolean' ? b.to_boolean(acc()) : b.is(acc(), test);
          b.br(cond, edge(when ? t : next), edge(when ? next : t));
          ended([t, next]);
          break;
        } else unsupported(i, 'no translation yet');
        if (next !== undefined && leaders.has(next)) {
          // the block falls into the next one
          b.loc(null);
          b.jump(edge(next));
          ended([next]);
          break;
        }
      }
    }
    b.loc(null);
  });
  fn.meta.name = f.name;
  fn.meta.address = f.address;
}
