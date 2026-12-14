// runtime.ts — what ign's evals ask of a running program (the context of `module.run`), and the host runtime: the one
// that answers with the values, objects and library of the process running the toolkit. Every part of it is borrowed;
// the later steps replace it piece by piece with a runtime of our own, behind this same interface.

import { functionNameOf } from './program.ts';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { TkError } from '@go-go-golems/compiler-toolkit';
import { HOLE, InternalError, declaredParams } from './ir.ts';
import { UnsupportedError } from './translate.ts';
import type { FeedbackRecorder, Frame, IgnIR } from './ir.ts';

export interface IgnRuntime {
  templateObject(site: string, raw: string[], cooked: (string | null)[]): readonly unknown[];
  moduleBindings: Map<string, (() => unknown)[]>;
  /** read a global variable; a missing one is a ReferenceError unless the read is the operand of `typeof` */
  globalGet(name: string, insideTypeof: boolean): unknown;
  globalSet(name: string, value: unknown, strict?: boolean): void;
  /** the context a closure was made in */
  contextOf(closure: unknown): unknown;
  /** a new context with `slots` variable slots, inside `parent` */
  newContext(parent: unknown, slots: number): unknown;
  /** slot `slot` of the context `depth` levels out from `context` */
  contextGet(context: unknown, depth: number, slot: number): unknown;
  contextSet(context: unknown, depth: number, slot: number, value: unknown): void;
  /** a function object for the IR function `fn`, closed over `context` */
  newClosure(fn: string, context: unknown): unknown;
  /** assign a property; a failed assignment throws in strict code and is ignored in sloppy code */
  set(object: unknown, key: unknown, value: unknown, strict?: boolean): void;
  call(callee: unknown, receiver: unknown, args: unknown[]): unknown;
  /** `new callee(...args)`, with `newTarget` as new.target */
  construct(callee: unknown, args: unknown[], newTarget: unknown): unknown;
  /** exceptions inside a try (design §5): an exception an `eh` op caught becomes pending (the engine's own errors are
   * rethrown instead: a program never catches them); whether one is pending; take it (it is no longer pending);
   * make a value pending (a throw inside a try) */
  pend(e: unknown): void;
  hasPending(): boolean;
  takePending(): unknown;
  raise(v: unknown): void;
  /** V8's pending message (SetPendingMessage): set it to `v`, return what it was */
  swapMessage(v: unknown): unknown;
  /** the recorder of a training run's feedback (profile.ts), when one is recording */
  feedback?: FeedbackRecorder | null;
}

/** a context: the variables of one scope that closures share. V8's slot numbers are kept (its first two are its own). */
export interface HostContext {
  parent: HostContext | null;
  slots: unknown[];
}

/** compiled code for a function (tier.ts): given the declared arguments (undefined for a missing one), the call's
 * result, or DECLINE when it does not take these arguments; it throws a trap when it bails out */
export type CompiledCode = (args: unknown[]) => unknown;
/** what compiled code returns for arguments it does not take: the interpreter runs the call */
export const DECLINE: unique symbol = Symbol('decline');

const isObject = (a: unknown): boolean => (typeof a === 'object' && a !== null) || typeof a === 'function';
/** whether an exception is a trap of compiled code (WebAssembly's RuntimeError; mid's interpreter throws a Trap) */
const isTrap = (e: unknown): boolean => e instanceof Error && (e.name === 'RuntimeError' || e.name === 'Trap');

/** an error of the engine rather than of the program: never given to a program's catch. A host stack overflow is one:
 * the interpreter's frames are far larger than V8's, so it overflows where node did not. */
export const isInternal = (e: unknown): boolean => e instanceof InternalError || e instanceof TkError || e instanceof UnsupportedError || (e instanceof RangeError && /Maximum call stack size exceeded/.test(e.message));

const NONE: unique symbol = Symbol('no pending exception') as never;
/** the context each closure was made in: beside the function object, not on it, where a program could see it
 * (`Object.assign(f, g)` copies symbol-keyed properties too: picomatch does it) */
const CONTEXTS = new WeakMap<object, HostContext>();
/** the IR function each closure runs, beside it for the same reason */
const FUNCTIONS = new WeakMap<object, string>();
/** the IR function a closure of the host runtime runs (undefined for any other value) */
export const closureFunction = (closure: unknown): string | undefined => ((typeof closure === 'function' ? FUNCTIONS.get(closure) : undefined));
type Closure = (...args: unknown[]) => unknown;

export interface Activation {
  readonly id: number;
  readonly fn: string;
  readonly parent?: number;
}

export interface AsyncEvent extends Activation {
  phase: 'enter' | 'suspend' | 'resume' | 'leave';
  offset?: number;
  purpose?: string;
  outcome?: 'next' | 'throw' | 'return';
}

/** A compiled host can retain the closure ABI without retaining the compiler graph.
 * The per-runtime run method dispatches both ordinary calls and resumed frames. */
export interface HostCode {
  meta: { strict: boolean };
  lookup(name: string): {
    declared: number;
    meta: { name?: string; argv?: boolean; strict?: boolean; resumeKind?: string };
  } | undefined;
  run(name: string, args: unknown[], runtime: IgnRuntime): unknown;
}
export type HostModule = ModuleOf<IgnIR> | HostCode;

export class HostRuntime<M extends HostModule = ModuleOf<IgnIR>> implements IgnRuntime {
  readonly moduleBindings = new Map<string, (() => unknown)[]>();
  private templates = new Map<string, readonly unknown[]>();

  templateObject(site: string, raw: string[], cooked: (string | null)[]): readonly unknown[] {
    const cached = this.templates.get(site);
    if (cached) return cached;
    const parts = cooked.map(s => s === null ? undefined : s);
    Object.defineProperty(parts, 'raw', { value: Object.freeze(raw.slice()) });
    Object.freeze(parts);
    this.templates.set(site, parts);
    return parts;
  }

  private serial = 0;
  private active?: Activation;
  onAsync?: (event: AsyncEvent) => void;

  currentAsync(): Activation | undefined {
    return this.active;
  }

  /** Only synchronous slices own the runtime's current activation and message. */
  private activation(fn: string, args: unknown[]) {
    const activation = { id: ++this.serial, parent: this.active?.id, fn };
    const frame: Frame = { site: -1, offset: 0, purpose: '', slots: [], waiting: false, mode: 'next', value: undefined };
    args.push(frame);
    let message: unknown = HOLE;
    this.onAsync?.({ ...activation, phase: 'enter' });
    const step = (mode: Frame['mode'] = 'next', value?: unknown): unknown => {
      const previous = this.active;
      const saved = this.swapMessage(message);
      this.active = activation;
      try {
        if (frame.waiting) this.onAsync?.({ ...activation, phase: 'resume', offset: frame.offset, purpose: frame.purpose, outcome: mode });
        frame.waiting = false;
        frame.mode = mode;
        frame.value = value;
        const result = this.module.run(fn, args, this);
        if (frame.waiting) this.onAsync?.({ ...activation, phase: 'suspend', offset: frame.offset, purpose: frame.purpose });
        else this.onAsync?.({ ...activation, phase: 'leave', outcome: 'return' });
        return result;
      } catch (error) {
        this.onAsync?.({ ...activation, phase: 'leave', outcome: 'throw' });
        throw error;
      } finally {
        message = this.swapMessage(saved);
        this.active = previous;
      }
    };
    return { frame, step };
  }

  private async invokeAsync(fn: string, args: unknown[]): Promise<unknown> {
    const { frame, step } = this.activation(fn, args);
    let result = step();
    while (frame.waiting) {
      let value;
      try {
        value = await result;
      } catch (error) {
        if (isInternal(error)) throw error;
        result = step('throw', error);
        continue;
      }
      result = step('next', value);
    }
    return result;
  }

  private generator(fn: string, args: unknown[], async: boolean) {
    const { frame, step } = this.activation(fn, args);
    step(); // Initialize parameters now. The body starts on the first next().
    type Mode = Frame['mode'];
    type Item = IteratorResult<unknown>;
    let busy = false;
    let done = false;
    let delegate: Generator | AsyncGenerator | undefined;

    // One consumer request may encounter several internal waits. The only
    // values yielded by this driver are promises for the async queue to await.
    function* advance(mode: Mode, value: unknown): Generator<unknown, Item, unknown> {
      if (busy) throw new TypeError('Generator is already running');
      if (done) {
        if (mode === 'throw') throw value;
        return { value: mode === 'return' ? (async ? yield value : value) : undefined, done: true };
      }
      busy = true;
      try {
        if (async && mode === 'return') {
          try { value = yield value; }
          catch (error) { mode = 'throw'; value = error; }
        }
        for (;;) {
          if (delegate) {
            try {
              const request = delegate[mode](value);
              const item = (async ? yield request : request) as Item;
              if (!item.done) return item;
              value = item.value;
              if (mode !== 'return') mode = 'next';
            } catch (error) {
              if (isInternal(error)) throw error;
              mode = 'throw';
              value = error;
            }
            delegate = undefined;
          }
          const result = step(mode, value);
          done = !frame.waiting;
          if (done) return { value: result, done: true };
          if (frame.purpose === 'await') {
            try {
              value = yield result;
              mode = 'next';
            } catch (error) {
              if (isInternal(error)) throw error;
              value = error;
              mode = 'throw';
            }
            continue;
          }
          if (frame.purpose === 'yield') return { value: result, done: false };
          delegate = async
            ? (async function* () { return yield* (result as AsyncIterable<unknown>); })()
            : (function* () { return yield* (result as Iterable<unknown>); })();
          mode = 'next';
          value = undefined;
        }
      } catch (error) {
        done = true;
        throw error;
      } finally {
        busy = false;
      }
    }

    if (!async) {
      const send = (mode: Mode, v: unknown) => advance(mode, v).next().value as Item;
      return {
        [Symbol.iterator]() { return this; },
        next: (v?: unknown) => send('next', v),
        throw: (v?: unknown) => send('throw', v),
        return: (v?: unknown) => send('return', v),
      };
    }

    type Request = { mode: Mode; value: unknown; resolve: (item: Item) => void; reject: (e: unknown) => void };
    const queue: Request[] = [];
    async function drain() {
      while (queue.length) {
        const request = queue[0];
        const driver = advance(request.mode, request.value);
        try {
          let state = driver.next();
          while (!state.done) {
            let value;
            try { value = await state.value; }
            catch (error) { state = driver.throw(error); continue; }
            state = driver.next(value);
          }
          request.resolve(state.value);
        } catch (error) {
          request.reject(error);
        }
        queue.shift();
      }
    }
    const send = (mode: Mode, value: unknown) => new Promise<Item>((resolve, reject) => {
      queue.push({ mode, value, resolve, reject });
      if (queue.length === 1) void drain();
    });
    return {
      [Symbol.asyncIterator]() { return this; },
      next: (v?: unknown) => send('next', v),
      throw: (v?: unknown) => send('throw', v),
      return: (v?: unknown) => send('return', v),
    };
  }

  declare module: M;
  declare global: object;
  /** the context of the program's own function: V8's native context, which holds nothing a program's bytecode reads */
  declare top: HostContext;
  /** calls of IR functions made so far, by function (the tests and the tiering experiments read it) */
  declare calls: Map<string, number>;
  /** `module.run` stops after this many values (the toolkit's default is ten million, which a real program passes) */
  declare fuel: number;
  /** compiled code by function (tier.ts): tried first; DECLINE or a trap falls back to the IR */
  declare compiled: Map<string, CompiledCode>;
  /** calls that ran compiled code to the end, and calls whose compiled code bailed out, in all and by function (the
   * function whose compiled code was entered: a trap deeper in compiled code it called unwinds to it) */
  declare compiledCalls: number;
  declare bailouts: number;
  declare bailoutsOf: Map<string, number>;
  /** a function's compiled code is tried until it has bailed out this many times, then no more: each bailout repeats
   * the work done before it, and a function whose compiled code keeps failing would pay that on every call */
  declare maxBailouts: number;
  /** whether the program is strict code (translate.ts records it in the module's meta): a strict function sees its
   * receiver as it is passed, and a failed assignment throws; a sloppy one sees the global object for undefined or
   * null and an object for a primitive, and a failed assignment is ignored */
  declare strict: boolean;
  /** the exception an `eh` op caught, until its handler takes it */
  declare pending: unknown;
  declare message: unknown;
  /** the recorder of a training run's feedback (profile.ts), or null */
  declare feedback: (FeedbackRecorder & { invoke(fn: string): void }) | null;

  constructor(module: M, global: object = globalThis) {
    this.module = module;
    this.global = global;
    this.strict = !!module.meta.strict;
    this.fuel = Infinity;
    this.compiled = new Map();
    this.compiledCalls = 0;
    this.bailouts = 0;
    this.bailoutsOf = new Map();
    this.maxBailouts = 3;
    this.top = { parent: null, slots: [] };
    this.calls = new Map();
    this.pending = NONE;
    this.message = HOLE;
    this.feedback = null;
  }

  pend(e: unknown): void {
    if (isInternal(e)) throw e;
    this.pending = e;
  }
  hasPending(): boolean {
    return this.pending !== NONE;
  }
  takePending(): unknown {
    const e = this.pending;
    if (e === NONE) throw new InternalError('a handler was entered with no exception pending');
    this.pending = NONE;
    return e;
  }
  raise(v: unknown): void {
    this.pending = v;
  }
  swapMessage(v: unknown): unknown {
    const old = this.message;
    this.message = v;
    return old;
  }

  /** Run the program: call its root function with an undefined receiver. */
  main(): unknown {
    return (this.newClosure('main', this.top) as Closure).call(undefined);
  }

  /** Run the program as the capture's driver runs it (driver.cjs): an exception the program does not catch ends it and
   * is written to its output as `uncaught <value>`, through `write`, after everything the program printed. */
  runMain(write: (text: string) => void): void {
    try {
      this.main();
    } catch (e) {
      if (isInternal(e)) throw e;
      write(`uncaught ${String(e)}\n`);
    }
  }

  globalGet(name: string, insideTypeof: boolean): unknown {
    if (!(name in this.global)) {
      if (insideTypeof) return undefined;
      throw new ReferenceError(`${name} is not defined`);
    }
    return (this.global as Record<string, unknown>)[name];
  }
  globalSet(name: string, value: unknown, strict = false): void {
    if ((strict || this.strict) && !(name in this.global)) throw new ReferenceError(`${name} is not defined`);
    (this.global as Record<string, unknown>)[name] = value;
  }
  contextOf(closure: unknown): unknown {
    return CONTEXTS.get(closure as object);
  }
  newContext(parent: unknown, _slots: number): unknown {
    return { parent: parent as HostContext, slots: [] } satisfies HostContext;
  }
  contextGet(context: unknown, depth: number, slot: number): unknown {
    let c = context as HostContext;
    for (let d = 0; d < depth; d++) c = c.parent!;
    return c.slots[slot];
  }
  contextSet(context: unknown, depth: number, slot: number, value: unknown): void {
    let c = context as HostContext;
    for (let d = 0; d < depth; d++) c = c.parent!;
    c.slots[slot] = value;
  }
  newClosure(fn: string, context: unknown): unknown {
    const f = 'lookup' in this.module ? this.module.lookup(fn) : this.module.fns.find(g => g.name === fn);
    // a function node never called has no listing: making its closure is fine, and so is using it as an object (its
    // prototype, its name: `Component.prototype.isReactComponent = {}` in React); calling it is the error. Its `length`
    // is not in the listing (0 here)
    if (!f) {
      const never = function (): never {
        throw new InternalError(`function ${fn} has no IR: node never called it during the capture, or it uses a bytecode the translator does not support`);
      };
      Object.defineProperty(never, 'name', { value: functionNameOf(fn), configurable: true });
      return never;
    }
    const declared = 'declared' in f ? f.declared : declaredParams(f).length;
    const argv = !!f.meta.argv;
    const rt = this;
    const closure = function (this: unknown, ...args: unknown[]): unknown {
      // compiled code first, with the declared arguments (it decides which it takes); not for `new`, which ignores a
      // number the function returns, nor once the function has bailed out maxBailouts times
      const fast = new.target === undefined ? rt.compiled.get(fn) : undefined;
      if (fast && (rt.bailoutsOf.get(fn) ?? 0) < rt.maxBailouts) {
        try {
          const r = fast(Array.from({ length: declared }, (_, i) => args[i]));
          if (r !== DECLINE) {
            rt.compiledCalls++;
            return r;
          }
        } catch (e) {
          // a trap is a bailout: the call starts again on the interpreter (sound: compiled code has no effects)
          if (!isTrap(e)) throw e;
          rt.bailouts++;
          rt.bailoutsOf.set(fn, (rt.bailoutsOf.get(fn) ?? 0) + 1);
        }
      }
      rt.calls.set(fn, (rt.calls.get(fn) ?? 0) + 1);
      rt.feedback?.invoke(fn);
      // `new F` of a function of the program: the new object was made from F's initial map (profile.ts `made`)
      if (new.target !== undefined && isObject(this)) rt.feedback?.allocated?.(this as object, `new:${FUNCTIONS.get(new.target as never) ?? fn}`);
      const receiver = rt.strict || f.meta.strict || isObject(this) ? this : this === undefined || this === null ? rt.global : Object(this);
      const actual: unknown[] = [closure, receiver];
      for (let i = 0; i < declared; i++) actual.push(args[i]);
      if (argv) actual.push(args);
      if (f.meta.resumeKind) {
        if (new.target) throw new TypeError(fn + ' is not a constructor');
        if (f.meta.resumeKind === 'async') return rt.invokeAsync(fn, actual);
        return rt.generator(fn, actual, f.meta.resumeKind === 'async-generator');
      }
      return rt.module.run(fn, actual, rt);
    } as Closure;
    CONTEXTS.set(closure, context as HostContext);
    FUNCTIONS.set(closure, fn);
    Object.defineProperty(closure, 'name', { value: functionNameOf((f.meta.name as string | undefined) ?? ''), configurable: true });
    Object.defineProperty(closure, 'length', { value: declared, configurable: true });
    return closure;
  }
  set(object: unknown, key: unknown, value: unknown, strict = false): void {
    if (object === null || object === undefined) throw new TypeError(`Cannot set properties of ${object} (setting '${String(key)}')`);
    // strict code: the host's own strict assignment (this module is strict), whose refusals are V8's TypeErrors with
    // V8's texts; sloppy code: Reflect.set, whose refusals are silent
    if (strict || this.strict) (object as Record<PropertyKey, unknown>)[key as PropertyKey] = value;
    else Reflect.set(Object(object), key as PropertyKey, value, object);
  }
  call(callee: unknown, receiver: unknown, args: unknown[]): unknown {
    if (typeof callee !== 'function') throw new TypeError(`${typeof callee === 'object' ? 'object' : String(callee)} is not a function`);
    return Reflect.apply(callee, receiver, args);
  }
  construct(callee: unknown, args: unknown[], newTarget: unknown): unknown {
    if (typeof callee !== 'function') throw new TypeError(`${typeof callee === 'object' ? 'object' : String(callee)} is not a constructor`);
    return Reflect.construct(callee, args, newTarget as Function);
  }
}
