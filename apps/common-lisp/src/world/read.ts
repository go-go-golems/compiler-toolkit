import { entries, text, value, vector, type Read, type Ref } from './wire.ts';
import { stringLength } from './array-text.ts';
import { index, integerValue } from './bounds.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { list } from './list.ts';
import type { Machine } from './machine.ts';
import { Reader, type ReaderInput } from './reader.ts';
import { Readtable, type Handler } from './readtable.ts';
import type { Streams } from './streams.ts';
import type { World } from './world.ts';

/** Session-owned input protocol. Only recursive reads of the same stream
 * inherit an in-progress reader's graph labels, roots and syntax context. */
export class Reading {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly io: Streams;
  private readonly active = new Map<Word, Reader>();
  private authority = false;
  private readonly wrappers: { save(ref: Ref, include: (word: Word) => boolean): unknown; restore(data: unknown, read: Read): void }[] = [];

  save(ref: Ref, include: (word: Word) => boolean) {
    return this.wrappers.map(table => table.save(ref, include));
  }
  restore(data: unknown, read: Read) {
    const wrappers = vector(data, this.wrappers.length);
    this.wrappers.forEach((table, i) => table.restore(wrappers[i], read));
  }

  constructor(w: World, machine: Machine, io: Streams) {
    this.world = w;
    this.machine = machine;
    this.io = io;
    const { heap: h, nil, t } = w;
    function special(name: string, initial: Word) {
      const symbol = w.symbol(w.cl(name));
      symbol.special = true;
      if (!symbol.value.bound) symbol.value.set(initial);
    }
    special('*READ-BASE*', h.integer(10n));
    special('*READ-SUPPRESS*', nil);
    special('*READ-EVAL*', t);
    special('*FEATURES*', list(h, [w.keyword('COMMON-LISP'), w.keyword('CTK')]));
    this.syntax();

    for (const name of ['READ', 'READ-PRESERVING-WHITESPACE']) {
      machine.define(name, [0, 4], ([input, error = t, fallback = nil, recursive = nil]) => {
        const stream = io.input(input);
        return [this.read(stream, recursive !== nil, name !== 'READ', error, fallback)];
      });
    }
    machine.define('READ-DELIMITED-LIST', [1, 3], ([delimiter, input, recursive = nil]) => {
      const stream = io.input(input);
      return [this.read(stream, recursive !== nil, true, t, nil, this.character(delimiter))];
    });
    const start = w.keyword('START'), end = w.keyword('END'), preserve = w.keyword('PRESERVE-WHITESPACE');
    machine.define('READ-FROM-STRING', [1], args => h.scope(keep => {
      const [string, error = t, fallback = nil] = args;
      const length = stringLength(h, string);
      if (length === undefined) typeFault(w, string, 'STRING', 'expected a string');
      const options = parseKeywords(w, args, Math.min(3, args.length), [start, end, preserve]);
      const a = index(w, options.get(start) ?? 0n, length + 1);
      const last = options.get(end) ?? nil;
      const b = last === nil ? length : index(w, last, length + 1);
      if (a > b) fault('invalid READ-FROM-STRING bounds');
      const stream = keep(io.inputString(string, a, b));
      try {
        const result = keep(this.read(stream, false, (options.get(preserve) ?? nil) !== nil, error, fallback));
        return [result, h.integer(BigInt(io.position(stream)!))];
      } finally { io.close(stream); }
    }));
  }

  readEval(enabled: boolean) { this.authority = enabled; }

  /** Host source readers retain a stream between top-level forms. Release
   * on EOF, failure or explicit close, independently of each form's roots. */
  source(text: string, file: string): Reader {
    const { io, world: w } = this, { stream, cursor } = io.source(text);
    const release = w.heap.roots(() => [stream]);
    const input = this.input(stream);
    // The same cursor backs READ-CHAR on the Lisp stream. The parser can
    // use it directly, avoiding graph resolution per host character.
    input.peek = cursor.peek;
    input.take = cursor.take;
    input.offset = cursor.offset;
    input.close = () => {
      input.close = undefined;
      try { io.close(stream); } finally { release(); }
    };
    return this.frame(input, file);
  }

  /** LOAD borrows the caller's stream. Reader.close() releases only its form roots. */
  stream(stream: Word, file: string): Reader {
    this.io.require(stream, 'input');
    return this.frame(this.input(stream), file);
  }

  private frame(input: ReaderInput, file = '<stream>') {
    return new Reader(this.world, input, file).bindings(name => this.machine.value(name));
  }

  private input(stream: Word): ReaderInput {
    const { io, world: w, machine: m } = this;
    const invoke = (frame: Reader, fn: Word, args: Word[]) => {
      const previous = this.active.get(stream);
      this.active.set(stream, frame);
      const call = () => m.call(fn, args)[0];
      try {
        if (frame.suppressed) return m.withBinding(w.cl('*READ-SUPPRESS*'), w.t, call);
        if (frame.inFeature) return m.withBinding(w.cl('*PACKAGE*'), w.packageWord(w.package('KEYWORD')), call);
        return call();
      } finally {
        if (previous) this.active.set(stream, previous);
        else this.active.delete(stream);
      }
    };
    return {
      stream, peek: () => io.peek(stream), take: () => io.take(stream),
      allowed: () => this.authority,
      invoke,
    };
  }

  private read(stream: Word, recursive: boolean, preserve: boolean, error: Word, fallback: Word, delimiter?: string) {
    const { world: w, io } = this;
    return w.heap.scope(keep => {
      keep(stream);
      const parent = recursive ? this.active.get(stream) : undefined;
      const frame = parent ?? this.frame(this.input(stream));
      try {
        const form = parent ? frame.recursive(delimiter) : frame.read(delimiter);
        if (!form) {
          if (error === w.nil) return fallback;
          fault('end of input', 'END-OF-FILE', { STREAM: stream });
        }
        // A closing delimiter may have arrived at the end of the available
        // chunk. Optional trailing whitespace must never force another read.
        if (!preserve && !recursive) {
          const c = io.peekAvailable(stream);
          if (c && frame.table.kind(c) === 'space') io.take(stream);
        }
        return form.value;
      } finally { if (!parent) frame.close(); }
    });
  }

  private character(value: Word) {
    const w = this.world;
    if (w.heap.kind(value) !== 'character') typeFault(w, value, 'CHARACTER', 'expected a character');
    return w.heap.characterValue(value);
  }

  private syntax() {
    const { world: w, io, machine: m } = this, { heap: h, nil, t } = w;
    const standard = new Readtable();
    const table = (name?: Word) => name === undefined ? w.readtables.current(x => m.value(x)) :
      name === nil ? standard : w.readtables.table(name);
    const target = (name?: Word) => name === undefined ? table() : w.readtables.table(name);
    const fn = (value: Word) => {
      if (h.kind(value) === 'symbol') return m.fn(value);
      if (h.kind(value) !== 'closure') typeFault(w, value, 'FUNCTION', 'expected a reader function');
      return value;
    };

    // A Lisp program can save an original reader function and call it
    // after replacing that character's definition. Cache only live wrappers.
    const wrappers = (dispatch: boolean) => {
      const cache = new Map<Handler, Word>(), operations = new Map<Word, Handler>();
      let serial = 0n;
      const codec = entries(text, value);
      const register = (closure: Word, handler: Handler) => {
        const key = h.get(closure, 1), n = h.integerValue(key);
        if (operations.has(key)) throw Error('duplicate reader operation in image');
        if (n > serial) serial = n;
        operations.set(key, handler);
        cache.set(handler, closure);
        h.attach(closure, () => [], () => {
          operations.delete(key);
          cache.delete(handler);
        });
        return closure;
      };
      this.wrappers.push({
        save(ref, include) {
          const saved = new Map<string, Word>();
          for (const [handler, closure] of cache) {
            if (!include(closure)) continue;
            if (typeof handler !== 'string') throw Error('cannot save an unregistered reader callback');
            saved.set(handler, closure);
          }
          return codec.write(saved, ref);
        },
        restore(data, read) {
          for (const [handler, closure] of codec.read(data, read)) register(closure, handler);
        },
      });
      const wrap = m.binder((key, args) => {
        if (args.length !== (dispatch ? 3 : 2)) fault('wrong reader function argument count');
        const stream = io.input(args[0]), c = this.character(args[1]);
        const n = !dispatch || args[2] === nil ? undefined : integerValue(w, args[2]);
        const parent = this.active.get(stream), frame = parent ?? this.frame(this.input(stream));
        try {
          const form = frame.macro(operations.get(key)!, c, dispatch, n);
          return form ? [form.value] : [];
        } finally { if (!parent) frame.close(); }
      }, dispatch ? 'READ-DISPATCH' : 'READ-MACRO');
      return (handler?: Handler) => {
        if (handler === undefined) return nil;
        if (typeof handler === 'bigint') return handler;
        const old = cache.get(handler);
        if (old !== undefined) return old;
        return register(wrap(h.integer(++serial)), handler);
      };
    };
    const ordinary = wrappers(false), dispatch = wrappers(true);
    m.define('GET-MACRO-CHARACTER', [1, 2], ([x, from]) => {
      const entry = table(from).entry(this.character(x));
      return [ordinary(entry?.read), entry && !entry.terminating ? t : nil];
    });
    m.define('SET-MACRO-CHARACTER', [2, 4], ([x, value, nonterminating = nil, to]) => {
      target(to).macro(this.character(x), fn(value), nonterminating === nil);
      return [t];
    });
    m.define('SET-SYNTAX-FROM-CHAR', [2, 4], ([x, y, to, from = nil]) => {
      target(to).syntaxFrom(this.character(x), this.character(y), table(from));
      return [t];
    });
    m.define('MAKE-DISPATCH-MACRO-CHARACTER', [1, 3], ([x, nonterminating = nil, to]) => {
      target(to).dispatching(this.character(x), nonterminating === nil);
      return [t];
    });
    function requireDispatch(rt: Readtable, c: string) {
      if (!rt.entry(c)?.sub) fault('expected a dispatching macro character');
    }
    m.define('GET-DISPATCH-MACRO-CHARACTER', [2, 3], ([x, sub, from]) => {
      const rt = table(from), c = this.character(x);
      requireDispatch(rt, c);
      return [dispatch(rt.submacro(this.character(sub), c))];
    });
    m.define('SET-DISPATCH-MACRO-CHARACTER', [3, 4], ([x, sub, value, to]) => {
      const rt = target(to), c = this.character(x), key = this.character(sub);
      requireDispatch(rt, c);
      if (/^[0-9]$/.test(key)) fault('a digit cannot be a dispatch subcharacter');
      rt.setDispatch(c, key, fn(value));
      return [t];
    });
  }
}
