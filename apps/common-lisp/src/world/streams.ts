import { GrayStreams } from './gray.ts';
import { loadStream, saveStream } from './stream-wire.ts';
import { vector, type Ref, type Read } from './wire.ts';
import { textCursor, type TextCursor } from './text-cursor.ts';
import { stringLength, text } from './array-text.ts';
import { arrayInfo, makeArray, rowMajorRef, vectorPush } from './arrays.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { list } from './list.ts';
import type { Machine } from './machine.ts';
import { FileCursor, fileLayout, octets, streamError, type OpenFile } from './stream-file.ts';
import type { World } from './world.ts';

export type { ByteFile, FileLayout, OpenFile } from './stream-file.ts';
export type Sink = (text: string, channel: 'output' | 'error') => void;
/** Return a nonempty chunk, undefined for EOF or null if a poll would block. */
export type Source = (wait: boolean) => string | null | undefined;

export type Port =
  | { kind: 'source'; cursor: TextCursor }
  | { kind: 'input'; string: Word; start: number; end: number; at: number }
  | { kind: 'output'; chars: string[]; at: number; element: 'NIL' | 'CHARACTER' }
  | { kind: 'append'; string: Word }
  | { kind: 'terminal'; chunk: TextCursor; replay?: string }
  | { kind: 'sink'; channel: 'output' | 'error' }
  | { kind: 'file'; cursor: FileCursor }
  | { kind: 'synonym'; symbol: Word }
  | { kind: 'broadcast'; streams: Word[] }
  | { kind: 'concatenated'; streams: Word[]; index: number }
  | { kind: 'two-way' | 'echo'; input: Word; output: Word; replay: boolean };
export type State = {
  port: Port; open: boolean; column: number; last?: string;
};
type Item = string | bigint;
export type Input = 'LISTEN' | 'PEEK-CHAR' | 'PEEK-AVAILABLE' | 'READ-CHAR' | 'READ-CHAR-NO-HANG' | 'READ-ELEMENT' | 'READ-BYTE';
// Gray instances own their state as Lisp slots. The walker visits one
// without registering another descriptor or retaining the instance.
type Endpoint = Port | { kind: 'gray'; word: Word };
type Visit<T> = (word: Word, port: Endpoint, state: Pick<State, 'last' | 'column'>, visit: (word: Word) => T) => T;

function edges(p: Port): Word[] {
  switch (p.kind) {
    case 'file': {
      const f = p.cursor.file;
      return [f.path, f.truename, f.element, f.external];
    }
    case 'input': case 'append': return [p.string];
    case 'synonym': return [p.symbol];
    case 'broadcast': return p.streams;
    case 'concatenated': return p.streams.slice(p.index);
    case 'two-way': case 'echo': return [p.input, p.output];
    default: return [];
  }
}

function advance(column: number, text: string) {
  for (const c of text) {
    if (c === '\n' || c === '\r') column = 0;
    else if (c === '\t') column += 8 - column % 8;
    else column++;
  }
  return column;
}

/** A stream is a traced Lisp object. Composition retains constituent streams
 * without owning their lifetimes. Synonyms resolve on every operation. */
export class Streams {
  readonly world: World;
  readonly machine: Machine;
  readonly gray: GrayStreams;
  private readonly captures = new Map<Word, { write: (text: string) => void; column: number }>();
  private readonly states = new Map<Word, State>();
  private pending: FileCursor[] = [];
  sink?: Sink;
  readInput?: Source;
  /** Observe the terminal leaves only. Unread replay and lookahead are silent. */
  record?: (text: string) => void;

  constructor(w: World, machine: Machine) {
    this.world = w;
    this.machine = machine;
    this.gray = new GrayStreams(w, machine);
    const bind = (name: string, word: Word) => {
      const sym = w.cl(name);
      w.symbol(sym).special = true;
      machine.assign(sym, word);
      return word;
    };
    const input = bind('*STANDARD-INPUT*', this.add('STREAM', { kind: 'terminal', chunk: textCursor('') }));
    const output = bind('*STANDARD-OUTPUT*', this.add('STREAM', { kind: 'sink', channel: 'output' }));
    bind('*TRACE-OUTPUT*', output);
    bind('*ERROR-OUTPUT*', this.add('STREAM', { kind: 'sink', channel: 'error' }));
    bind('*TERMINAL-IO*', this.pair('two-way', input, output));
    for (const name of ['*DEBUG-IO*', '*QUERY-IO*']) bind(name, this.synonym(w.cl('*TERMINAL-IO*')));
  }

  save(ref: Ref, include = (_: Word) => true) {
    if (this.captures.size) throw Error('cannot save an active output capture');
    this.reap();
    for (const state of this.states.values()) {
      if (state.open && state.port.kind === 'source') throw Error('cannot save an active source reader');
      if (state.open && state.port.kind === 'file') throw Error('cannot save an open file stream');
    }
    return [...this.states].filter(([key]) => include(key)).map(([key, state]) => saveStream(key, state, ref));
  }

  restore(data: unknown, read: Read) {
    this.states.clear();
    for (const item of vector(data)) {
      const { key, state } = loadStream(item, read);
      this.register(key, state.port, state);
    }
  }

  private register(word: Word, port: Port, state: State = { port, open: true, column: 0 }) {
    this.states.set(word, state);
    this.world.heap.attach(word, () => edges(port), () => {
      this.states.delete(word);
      if (state.open && port.kind === 'file') this.pending.push(port.cursor);
    });
    return word;
  }
  private add(name: string, port: Port) {
    const { world: w } = this;
    return w.heap.scope(keep => {
      edges(port).forEach(keep);
      return this.register(w.heap.allocate('record', [w.cl(name)]), port);
    });
  }
  layout(element?: Word, external?: Word) { return fileLayout(this.world, element, external); }
  open(file: OpenFile) {
    const w = this.world;
    try {
      return w.heap.scope(keep => {
        [file.path, file.truename, file.element, file.external].forEach(keep);
        this.reap();
        const word = keep(w.heap.allocate('record', [w.cl('FILE-STREAM')]));
        return this.register(word, { kind: 'file', cursor: new FileCursor(word, file) });
      });
    } catch (e) {
      file.handle.close(true);
      throw e;
    }
  }
  file(word: Word) {
    const port = this.states.get(word)?.port;
    if (port?.kind === 'file') return port.cursor.file;
    if (port?.kind === 'synonym') {
      return this.walk(word, (_, p) => p.kind === 'file' ? p.cursor.file : undefined);
    }
  }
  isStream(word: Word) { return this.states.has(word) || this.gray.accepts(word); }
  directGray(word: Word) {
    if (this.states.has(word) || this.captures.has(word) || !this.gray.accepts(word)) return false;
    this.gray.requireOpen(word);
    return true;
  }
  private state(word: Word, requireOpen = true) {
    const state = this.states.get(word);
    if (!state) typeFault(this.world, word, 'STREAM', 'expected a stream');
    if (requireOpen && !state.open) streamError(word, 'stream is closed');
    return state;
  }
  isOpen(word: Word) {
    const state = this.states.get(word);
    if (state) return state.open;
    if (this.gray.accepts(word)) return this.gray.property(word, 'OPEN-STREAM-P') !== this.world.nil;
    typeFault(this.world, word, 'STREAM', 'expected a stream');
  }
  close(word: Word, abort = false) {
    const state = this.state(word, false);
    if (!state.open) return;
    state.open = false;
    const p = state.port;
    if (p.kind === 'file') p.cursor.close(abort);
    if (p.kind === 'source') p.cursor.release();
    if (p.kind === 'terminal') p.chunk.release();
    if (p.kind === 'output') p.chars.length = 0;
  }

  /** The collector may retire many files together. Attempt every abort even
   * when one host descriptor can no longer be closed. */
  reap() {
    const closing = this.pending;
    this.pending = [];
    let error: unknown;
    for (const cursor of closing) {
      try { cursor.file.handle.close(true); }
      catch (e) { error ??= e; }
    }
    if (error) throw error;
  }
  dispose() {
    for (const state of this.states.values()) {
      if (state.open && state.port.kind === 'file') this.pending.push(state.port.cursor);
      state.open = false;
    }
    this.reap();
  }
  describe() {
    let openFiles = 0;
    for (const state of this.states.values()) if (state.open && state.port.kind === 'file') openFiles++;
    return { openFiles, pending: this.pending.length };
  }

  private resolve(word: Word | undefined, name: string) {
    const w = this.world;
    if (word === w.t) name = '*TERMINAL-IO*';
    else if (word !== undefined && word !== w.nil) return word;
    return this.machine.value(w.cl(name));
  }
  input(word?: Word) { return this.resolve(word, '*STANDARD-INPUT*'); }
  output(word?: Word) { return this.resolve(word, '*STANDARD-OUTPUT*'); }

  // Only active ancestors count as cycles. Two broadcast branches may
  // legitimately write to the same leaf, even through different synonyms.
  private walk<T>(word: Word, fn: Visit<T>): T {
    let active: Set<Word> | undefined;
    const visit = (x: Word): T => {
      if (!this.states.has(x) && this.gray.accepts(x)) {
        this.gray.requireOpen(x);
        return fn(x, { kind: 'gray', word: x }, { column: 0 }, visit);
      }
      const state = this.state(x), p = state.port;
      switch (p.kind) {
        case 'synonym': case 'broadcast': case 'concatenated': case 'two-way': case 'echo':
          active ??= new Set();
          if (active.has(x)) streamError(x, 'cycle in stream composition');
          active.add(x);
          try {
            return p.kind === 'synonym' ? visit(this.machine.value(p.symbol)) : fn(x, p, state, visit);
          } finally { active.delete(x); }
        default: return fn(x, p, state, visit);
      }
    };
    return visit(word);
  }
  direction(word: Word, kind: 'input' | 'output'): boolean {
    if (!this.isOpen(word)) return false;
    return this.walk(word, (_, p) => {
      switch (p.kind) {
        case 'gray': return this.gray.property(p.word, kind === 'input' ? 'INPUT-STREAM-P' : 'OUTPUT-STREAM-P') !== this.world.nil;
        case 'file': return p.cursor.file[kind];
        case 'two-way': case 'echo': return true;
        case 'terminal': case 'source': case 'input': case 'concatenated': return kind === 'input';
        default: return kind === 'output';
      }
    });
  }
  require(word: Word, direction: 'input' | 'output') {
    if (!this.direction(word, direction)) streamError(word, 'expected an ' + direction + ' stream');
  }
  interactive(word: Word): boolean {
    return this.walk<boolean>(word, (_, p, _s, visit) => {
      if (p.kind === 'two-way' || p.kind === 'echo') return visit(p.input);
      if (p.kind === 'gray') return this.gray.property(p.word, 'INTERACTIVE-STREAM-P') !== this.world.nil;
      return p.kind === 'terminal' || p.kind === 'sink';
    });
  }

  source(text: string) {
    const cursor = textCursor(text);
    const stream = this.add('STRING-STREAM', { kind: 'source', cursor });
    return { stream, cursor };
  }
  inputString(string: Word, start = 0, end?: number) {
    const length = stringLength(this.world.heap, string);
    if (length === undefined) typeFault(this.world, string, 'STRING', 'expected a string');
    end ??= length;
    if (start < 0 || start > end || end > length) fault('invalid string input bounds');
    return this.add('STRING-STREAM', { kind: 'input', string, start, end, at: start });
  }
  outputString(element: 'NIL' | 'CHARACTER' = 'CHARACTER') {
    return this.add('STRING-STREAM', { kind: 'output', element, chars: [], at: 0 });
  }
  appendString(string: Word) {
    const h = this.world.heap;
    if (stringLength(h, string) === undefined || arrayInfo(h, string)?.fillPointer === undefined)
      typeFault(this.world, string, 'STRING', 'expected a string with a fill pointer');
    const word = this.add('STRING-STREAM', { kind: 'append', string });
    this.state(word).column = advance(0, text(h, string));
    return word;
  }
  drain(word: Word) {
    const state = this.state(word), p = state.port;
    if (p.kind !== 'output') typeFault(this.world, word, 'STRING-STREAM', 'expected a string output stream');
    const result = p.chars.join('');
    p.chars.length = p.at = state.column = 0;
    return result;
  }
  drainString(word: Word) {
    const p = this.state(word).port, result = this.drain(word), w = this.world;
    return p.kind === 'output' && p.element === 'NIL' ? makeArray(w, [0], 'NIL') : w.heap.string(result);
  }
  synonym(symbol: Word) {
    if (this.world.heap.kind(symbol) !== 'symbol') typeFault(this.world, symbol, 'SYMBOL', 'expected a symbol');
    return this.add('SYNONYM-STREAM', { kind: 'synonym', symbol });
  }
  // Constructors reject a component of the wrong type. Later I/O on a
  // stream that changes direction still uses the operational stream check.
  private component(word: Word, direction: 'input' | 'output') {
    if (this.direction(word, direction)) return;
    const w = this.world, predicate = w.cl(direction === 'input' ? 'INPUT-STREAM-P' : 'OUTPUT-STREAM-P');
    const test = list(w.heap, [w.cl('SATISFIES'), predicate]);
    const expected = list(w.heap, [w.cl('AND'), w.cl('STREAM'), test]);
    typeFault(w, word, expected, 'expected an ' + direction + ' stream');
  }
  pair(kind: 'two-way' | 'echo', input: Word, output: Word) {
    this.component(input, 'input');
    this.component(output, 'output');
    return this.add(kind.toUpperCase() + '-STREAM', { kind, input, output, replay: false });
  }
  group(kind: 'broadcast' | 'concatenated', streams: Word[]) {
    for (const stream of streams) this.component(stream, kind === 'broadcast' ? 'output' : 'input');
    return this.add(kind.toUpperCase() + '-STREAM', kind === 'broadcast'
      ? { kind, streams: streams.slice() } : { kind, streams: streams.slice(), index: 0 });
  }
  parts(word: Word, kind: Port['kind']) {
    const p = this.state(word).port;
    if (p.kind !== kind) typeFault(this.world, word, kind.toUpperCase() + '-STREAM', 'expected ' + kind + ' stream');
    switch (p.kind) {
      case 'synonym': return [p.symbol];
      case 'two-way': case 'echo': return [p.input, p.output];
      case 'broadcast': return p.streams.slice();
      case 'concatenated': return p.streams.slice(p.index);
      default: return [];
    }
  }

  private terminal(word: Word, p: Extract<Port, {kind: 'terminal'}>, consume: boolean, wait: boolean) {
    if (p.replay !== undefined) {
      const c = p.replay;
      if (consume) p.replay = undefined;
      return c;
    }
    if (p.chunk.peek() === undefined) {
      const chunk = this.readInput?.(wait);
      if (chunk === undefined || (chunk === null && !wait)) return chunk;
      if (!chunk) streamError(word, 'expected a nonempty input chunk or end of input');
      p.chunk = textCursor(chunk);
    }
    if (!consume) return p.chunk.peek();
    const c = p.chunk.take();
    if (c !== undefined) this.record?.(c);
    return c;
  }

  private receive(word: Word, op: Input) {
    const h = this.world.heap;
    const consume = op !== 'PEEK-CHAR' && op !== 'PEEK-AVAILABLE' && op !== 'LISTEN';
    const wait = op !== 'READ-CHAR-NO-HANG' && op !== 'PEEK-AVAILABLE' && op !== 'LISTEN';
    const binary = op === 'READ-ELEMENT' || op === 'LISTEN' ? undefined : op === 'READ-BYTE';
    return this.walk<Item | true | null | undefined>(word, (x, p, state, visit) => {
      let value: Item | true | null | undefined;
      switch (p.kind) {
        case 'two-way': case 'echo':
          value = visit(p.input);
          if (p.kind === 'echo' && consume && value != null && value !== true) {
            if (!p.replay) this.send(p.output, value);
            p.replay = false;
          }
          return value;
        case 'concatenated':
          while (p.index < p.streams.length) {
            const item = visit(p.streams[p.index]);
            if (item !== undefined) return item;
            p.index++;
          }
          return;
      }
      if (p.kind === 'gray') {
        // A negative LISTEN does not establish EOF. Never drop a pending
        // constituent or inspect a later one until this one reaches EOF.
        if (op === 'LISTEN') return this.gray.test(x, op) ? true : null;
        return this.gray.read(x, op);
      }
      if (binary !== undefined && binary !== (p.kind === 'file' && !!p.cursor.file.bytes))
        streamError(x, binary ? 'expected a binary input stream' : 'expected a character input stream');
      switch (p.kind) {
        case 'terminal': value = this.terminal(x, p, consume, wait); break;
        case 'source': return consume ? p.cursor.take() : p.cursor.peek();
        case 'input':
          if (p.at < p.end) {
            value = h.characterValue(rowMajorRef(h, p.string, p.at));
            if (consume) p.at++;
          }
          break;
        case 'file':
          if (!p.cursor.file.input) streamError(x, 'file is not open for input');
          value = p.cursor.read(consume);
          break;
        default: streamError(x, 'expected an input stream');
      }
      if (consume && typeof value === 'string') state.last = value;
      return value;
    });
  }

  peek(word: Word) { return this.receive(word, 'PEEK-CHAR') as string | undefined; }
  peekAvailable(word: Word) { return this.receive(word, 'PEEK-AVAILABLE') as string | null | undefined; }
  take(word: Word) { return this.receive(word, 'READ-CHAR') as string | undefined; }
  poll(word: Word) { return this.receive(word, 'READ-CHAR-NO-HANG') as string | null | undefined; }
  available(word: Word) { return this.receive(word, 'LISTEN') != null; }
  readElement(word: Word, binary = false) {
    return this.receive(word, binary ? 'READ-BYTE' : 'READ-ELEMENT') as Item | undefined;
  }
  line(word: Word) {
    if (this.directGray(word)) return this.gray.line(word);
    let line = '';
    for (;;) {
      const c = this.take(word);
      if (c === undefined) return { line: line.length ? line : undefined, partial: true };
      if (c === '\n') return { line, partial: false };
      line += c;
    }
  }

  unread(word: Word, c: string) {
    this.walk<void>(word, (x, p, state, visit) => {
      switch (p.kind) {
        case 'two-way': case 'echo':
          visit(p.input);
          p.replay = true;
          return;
        case 'concatenated':
          if (p.index === p.streams.length) streamError(x, 'no input stream to unread');
          return visit(p.streams[p.index]);
      }
      if (p.kind === 'gray') {
        this.gray.call(x, 'UNREAD-CHAR', this.world.heap.character(c));
        return;
      }
      if (p.kind === 'source') {
        if (!p.cursor.unread(c)) streamError(x, 'expected the most recently read character');
        return;
      }
      if (state.last !== c) streamError(x, 'expected the most recently read character');
      switch (p.kind) {
        case 'input': p.at--; break;
        case 'terminal': p.replay = c; break;
        case 'file': p.cursor.unread(); break;
        default: streamError(x, 'expected a character input stream');
      }
      state.last = undefined;
    });
  }

  clearInput(word: Word) {
    this.require(word, 'input');
    this.walk<void>(word, (_, p, state, visit) => {
      switch (p.kind) {
        case 'gray': this.gray.call(p.word, 'CLEAR-INPUT'); break;
        case 'two-way': case 'echo': p.replay = false; return visit(p.input);
        case 'concatenated': if (p.index < p.streams.length) visit(p.streams[p.index]); break;
        case 'terminal':
          state.last = p.replay = undefined;
          p.chunk.release();
      }
    });
  }
  write(word: Word, value: string) { this.send(word, value); }
  send(word: Word, value: Item) {
    this.walk<void>(word, (x, p, state, visit) => {
      const capture = this.captures.get(x);
      if (capture && typeof value === 'string') {
        capture.write(value);
        capture.column = advance(capture.column, value);
        return;
      }
      switch (p.kind) {
        case 'gray': return this.gray.write(x, value);
        case 'two-way': case 'echo': return visit(p.output);
        case 'broadcast':
          for (const child of p.streams) visit(child);
          return;
      }
      if (p.kind === 'file') {
        if (!p.cursor.file.output) streamError(x, 'file is not open for output');
        if (!!p.cursor.file.bytes !== (typeof value === 'bigint')) streamError(x, 'incompatible file element');
        p.cursor.write(this.world, value);
        state.last = undefined;
      } else {
        if (typeof value !== 'string') streamError(x, 'expected a binary output stream');
        switch (p.kind) {
          case 'output':
            if (p.element === 'NIL' && value) streamError(x, 'empty element type cannot store characters');
            for (const c of value) p.chars[p.at++] = c;
            break;
          case 'append':
            for (const c of value) vectorPush(this.world, this.world.heap.character(c), p.string, true);
            break;
          case 'sink':
            if (value.length) {
              this.sink?.(value, p.channel);
              this.record?.(value);
            }
            break;
          default: streamError(x, 'expected an output stream');
        }
      }
      if (typeof value === 'string') state.column = advance(state.column, value);
    });
  }

  finish(word: Word, operation = 'FINISH-OUTPUT') {
    this.require(word, 'output');
    this.walk<void>(word, (_, p, _s, visit) => {
      if (p.kind === 'gray') this.gray.call(p.word, operation);
      if (p.kind === 'file' && operation !== 'CLEAR-OUTPUT') p.cursor.finish();
      if (p.kind === 'broadcast') for (const output of p.streams) visit(output);
      if (p.kind === 'two-way' || p.kind === 'echo') visit(p.output);
    });
  }
  column(word: Word) {
    return this.walk<number>(word, (x, p, state, visit) => {
      const capture = this.captures.get(x);
      if (capture) return capture.column;
      if (p.kind === 'gray') return this.gray.index(x, 'LINE-COLUMN') ?? 0;
      if (p.kind === 'two-way' || p.kind === 'echo') return visit(p.output);
      if (p.kind === 'broadcast' && p.streams.length) return visit(p.streams[p.streams.length - 1]);
      return state.column;
    });
  }
  fresh(word: Word) { return this.column(word) === 0; }
  capture(write: (word: Word) => void) {
    return this.world.heap.scope(keep => {
      const stream = keep(this.outputString());
      try { write(stream); return this.drain(stream); }
      finally { this.close(stream); }
    });
  }
  withOutput<T>(word: Word, intercept: (text: string) => void, body: () => T): T {
    return this.world.heap.scope(keep => {
      this.require(keep(word), 'output');
      const key = keep(this.walk<Word>(word, x => x));
      const saved = this.captures.get(key);
      this.captures.set(key, { write: intercept, column: this.column(word) });
      try { return body(); }
      finally {
        if (saved) this.captures.set(key, saved);
        else this.captures.delete(key);
      }
    });
  }

  /** Unlike writing a literal newline, FRESH-LINE makes its decision for
   * each output independently. The last broadcast branch determines the result. */
  freshLine(word: Word) {
    this.require(word, 'output');
    return this.walk<boolean>(word, (x, p, _state, visit) => {
      if (!this.captures.has(x)) {
        if (p.kind === 'gray') return this.gray.test(x, 'FRESH-LINE');
        if (p.kind === 'two-way' || p.kind === 'echo') return visit(p.output);
        if (p.kind === 'broadcast') {
          let result = false;
          for (const child of p.streams) result = visit(child);
          return result;
        }
      }
      if (this.fresh(x)) return false;
      this.write(x, '\n');
      return true;
    });
  }

  private property<T>(word: Word, empty: T, get: (port: Endpoint) => T) {
    return this.walk<T>(word, (_, p, _state, visit) => {
      if (p.kind === 'broadcast') return p.streams.length ? visit(p.streams[p.streams.length - 1]) : empty;
      if (p.kind === 'two-way' || p.kind === 'echo') return visit(p.input);
      if (p.kind === 'concatenated' && p.index < p.streams.length) return visit(p.streams[p.index]);
      return get(p);
    });
  }
  element(word: Word) {
    const w = this.world;
    return this.property(word, w.t, p => p.kind === 'gray' ? this.gray.property(p.word, 'STREAM-ELEMENT-TYPE') :
      p.kind === 'file' ? p.cursor.file.element :
      p.kind === 'concatenated' ? w.nil : w.cl(p.kind === 'output' ? p.element : 'CHARACTER'));
  }
  external(word: Word) {
    const w = this.world;
    return this.property(word, w.keyword('DEFAULT'), p => p.kind === 'gray' ? this.gray.property(p.word, 'STREAM-EXTERNAL-FORMAT') :
      p.kind === 'file' ? p.cursor.file.external : w.nil);
  }
  length(word: Word) {
    return this.walk<number>(word, (x, p, _state, visit) => {
      if (p.kind === 'broadcast') return p.streams.length ? visit(p.streams[p.streams.length - 1]) : 0;
      if (p.kind !== 'file') typeFault(this.world, x, 'FILE-STREAM', 'expected a file stream');
      return p.cursor.length();
    });
  }
  stringSize(word: Word, value: string) {
    return this.property<number | undefined>(word, 1, p => {
      if (p.kind === 'file') return !p.cursor.file.bytes ? octets(value) : undefined;
      if (p.kind === 'output' || p.kind === 'append') return Array.from(value).length;
    });
  }
  position(word: Word, relative = false) {
    return this.property<number | undefined>(word, 0, p => {
      if (p.kind === 'gray') return this.gray.index(p.word, 'FILE-POSITION');
      if (p.kind === 'file') return p.cursor.position();
      if (p.kind === 'input') return p.at - (relative ? p.start : 0);
      if (p.kind === 'output') return p.at;
      if (p.kind === 'source') return p.cursor.position();
      if (p.kind === 'append') return stringLength(this.world.heap, p.string);
    });
  }
  seek(word: Word, to: number | 'end') {
    return this.walk<boolean>(word, (_, p, state, visit) => {
      state.last = undefined;
      switch (p.kind) {
        case 'gray': return this.gray.seek(p.word, to);
        case 'file': return p.cursor.seek(to === 'end' ? p.cursor.length() : to);
        case 'broadcast': {
          let result = true;
          for (const child of p.streams) result = visit(child);
          return result;
        }
        case 'input': {
          const next = to === 'end' ? p.end : p.start + to;
          if (next < p.start || next > p.end) return false;
          p.at = next;
          return true;
        }
        case 'output': {
          const next = to === 'end' ? p.chars.length : to;
          if (next < 0 || next > p.chars.length) return false;
          p.at = next;
          state.column = advance(0, p.chars.slice(0, next).join(''));
          return true;
        }
        case 'source': return p.cursor.seek(to);
        default: return false;
      }
    });
  }
}
