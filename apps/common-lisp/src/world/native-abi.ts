import type { Bytecode, Instruction } from './bytecode.ts';
import type { Word } from './heap.ts';
import type { Kernel } from './kernel.ts';

/** Native code runs without callbacks until it publishes a service request.
 * A point denotes the state immediately before its instruction executes. */
export interface NativePoint {
  readonly pc: number;
  readonly depth: number;
  readonly normal: readonly number[];
  readonly nonlocal: readonly number[];
  /** Active slots remain visible in debugger frames, even after their last use. */
  readonly active: readonly number[];
  /** Lexical demand across both ordinary and nonlocal successors. */
  readonly live: readonly number[];
  readonly effect: 'direct' | 'guarded' | 'service';
}

export interface NativeFunction {
  readonly id: number;
  readonly points: ReadonlyMap<number, NativePoint>;
  /** Entry zero, service continuations and nonlocal destinations. */
  readonly resumes: readonly number[];
}

export interface NativeFlow {
  readonly program: Bytecode;
  readonly functions: readonly NativeFunction[];
}

/** 'guarded' operations may request a machine service at the original PC.
 * A grouped bind with even one special or boxed location uses the existing
 * machine operation so its allocations and dynamic bindings stay ordered. */
export function effect(program: Bytecode, op: Instruction): NativePoint['effect'] {
  switch (op.op) {
    case 'literal': case 'argument': case 'supplied': case 'branch': case 'jump':
    case 'values': case 'one': case 'drop': return 'direct';
    case 'read': return program.bindings[op.id].indirect ? 'service' : 'direct';
    case 'set': return typeof op.target === 'number' && !program.bindings[op.target].indirect ? 'direct' : 'service';
    case 'bind': return op.ids.every(id => !program.bindings[id].indirect && program.bindings[id].kind !== 'special')
      ? 'direct' : 'service';
    case 'function': case 'call': return 'guarded';
    case 'global': case 'ifBound': case 'closure': case 'defun': case 'specialDef': case 'scope':
    case 'leave': case 'reserve': case 'mvCall': case 'mvBind': case 'progv': case 'catch':
    case 'block': case 'tagbody': case 'protect': case 'cleanup': case 'resume': case 'go':
    case 'return': case 'throw': case 'done': return 'service';
  }
}

// Every offset is in signed 64-bit lanes. Raw fields are never GC roots.
// 'steps' counts executed direct operations, excluding the requested service.
// kernel is 0 if not attempted, 1 on success, -1 on a rejected entry guard.
export const header = { pc: 0, exit: 1, steps: 2, fast: 3, misses: 4, kernel: 5, size: 6 } as const;

export interface FrameLayout {
  readonly words: number;
  /** At each offset: value, supplied (0 or 1). */
  readonly args: ReadonlyMap<number, number>;
  /** At each offset: word and modified flag (0 or 1). A word not present
   * on entry must be added to the frame's lexical restoration list. */
  readonly locals: ReadonlyMap<number, number>;
  /** Current callee (zero for missing) and permission to substitute (0 or 1).
   * The evaluated callee must still equal the current one. */
  readonly functions: ReadonlyMap<Word, number>;
  /** Guard these names against exact Lisp closures. Other lanes guard primitives. */
  readonly targets?: ReadonlyMap<Word, Word>;
  /** Selected indexed reads by call PC. Each uses a valid flag, actual
   * receiver, tagged index and one checked element in the ordinary frame. */
  readonly reads?: ReadonlyMap<number, number>;
  /** Each packet stores its count followed by capacity words. An incoming
   * untouched packet has count -1, with its primary or NIL in the first word.
   * The rest of that packet, if any, remains owned by the machine. */
  readonly packets: readonly { offset: number; capacity: number }[];
}

/** Detached statistics for a restartable scalar loop, before dynamic guards. */
export interface LoopSummary {
  readonly points: number;
  readonly calls: number;
  /** Number of distinct Lisp helper names, included in the call sites above. */
  readonly helpers: number;
  readonly backEdges: number;
}

export type Specialization =
  | { kind: 'stack'; id: number; members: number; capacity: number; words: number }
  | ({ kind: 'loop'; id: number } & LoopSummary)
  | { kind: 'kernel'; id: number; kernel: Kernel }
  | { kind: 'call'; id: number; pc: number; name: Word; operator: string; arity: number };

export type Specialize = (candidate: Specialization) => boolean;

export interface FunctionSites extends NativeFunction {
  readonly layout: FrameLayout;
  /** Approved inline operation names (CL symbol names) indexed by call PC. */
  readonly calls: ReadonlyMap<number, string>;
  readonly kernel?: Kernel;
  readonly loop?: LoopSummary;
}

export interface NativeSites {
  readonly program: Bytecode;
  readonly functions: readonly FunctionSites[];
}

/** Shared by Mid emission and host transfer planning, after specialization.
 * An unselected call always goes to the machine, even for a known binding. */
export function needsService(fn: FunctionSites, point: NativePoint, op: Instruction) {
  return point.effect === 'service' || (op.op === 'call' && !fn.calls.has(point.pc));
}
