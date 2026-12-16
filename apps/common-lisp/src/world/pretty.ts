import { entries, list, row, value, type Read, type Ref } from './wire.ts';
import { compareReal, real, realValue } from './arithmetic.ts';
import { isString, text } from './array-text.ts';
import { integerValue } from './bounds.ts';
import { equal } from './equality.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { list as lispList, spine } from './list.ts';
import type { Machine } from './machine.ts';
import { LayoutTape, type BreakKind, type TabKind } from './pretty-layout.ts';
import { width } from './format-numbers.ts';
import { isFloat, roundTo } from './real.ts';
import type { Streams } from './streams.ts';
import type { World } from './world.ts';

type Entry = { type: Word, fn: Word, priority: Word };
const tableState = entries(value, list(row<Entry>({ type: value, fn: value, priority: value })));
type Print = (object: Word, stream: Word, skipDispatch?: boolean) => void;
type Graph = (stream: Word, object: Word, body: (shared: Set<Word>) => void) => void;
export type BlockItems = { items: Word[], tail: Word, before(index: number): void };

export class Pretty {
  readonly world: World;
  readonly machine: Machine;
  readonly streams: Streams;
  readonly print: Print;
  private readonly graph: Graph;
  private readonly tables = new Map<Word, Entry[]>();
  private readonly tapes = new Map<Word, LayoutTape>();
  private readonly levels = new Map<Word, number>();

  constructor(w: World, m: Machine, macros: MacroRuntime, streams: Streams, print: Print, graph: Graph) {
    this.world = w;
    this.machine = m;
    this.streams = streams;
    this.print = print;
    this.graph = graph;
    const { heap: h, nil, t } = w;
    const dispatch = w.cl('*PRINT-PPRINT-DISPATCH*');
    w.symbol(dispatch).special = true;
    if (!m.bound(dispatch)) m.assign(dispatch, this.copy(nil));
    m.define('COPY-PPRINT-DISPATCH', [0, 1], ([table = m.value(dispatch)]) => [this.copy(table)]);
    m.define('SET-PPRINT-DISPATCH', [2, 4], ([type, fn, priority = 0n, table = m.value(dispatch)]) => {
      // A replacement can leave no other priorities to compare against.
      if (!real(h.kind(priority))) typeFault(w, priority, 'REAL', 'expected a real pprint priority');
      const entries = this.entries(table);
      const i = entries.findIndex(e => equal(w, 'EQUAL', e.type, type));
      if (i !== -1) entries.splice(i, 1);
      if (fn !== nil) {
        const j = entries.findIndex(e => compareReal(h, priority, e.priority) >= 0n);
        entries.splice(j < 0 ? entries.length : j, 0, { type, fn, priority });
      }
      return [nil];
    });
    const fallback = m.define('CTK:PRINT-DEFAULT', 2, ([stream, value]) => { print(value, stream, true); return [value]; });
    m.define('PPRINT-DISPATCH', [1, 2], ([value, table]) => {
      const fn = this.select(value, table);
      return fn === undefined ? [fallback, nil] : [fn, t];
    });
    m.define('PPRINT-NEWLINE', [1, 2], ([mode, s]) => {
      this.line(streams.output(s), this.mode(mode, ['MANDATORY', 'LINEAR', 'MISER', 'FILL']));
      return [nil];
    });
    m.define('PPRINT-INDENT', [2, 3], ([relative, amount, s]) => {
      if (!real(h.kind(amount))) typeFault(w, amount, 'REAL', 'expected a real indentation');
      const number = realValue(h, amount);
      this.indent(streams.output(s), this.mode(relative, ['BLOCK', 'CURRENT']) === 'CURRENT',
        Math.round(isFloat(number) ? number.value : roundTo(...number, 'double').value));
      return [nil];
    });
    m.define('PPRINT-TAB', [3, 4], ([mode, target, step, s]) => {
      this.tab(streams.output(s), this.mode(mode, ['LINE', 'SECTION', 'LINE-RELATIVE', 'SECTION-RELATIVE']),
        Number(integerValue(w, target)), Number(integerValue(w, step)));
      return [nil];
    });
    for (const op of ['PPRINT-LINEAR', 'PPRINT-FILL', 'PPRINT-TABULAR']) {
      m.define(op, [2, op === 'PPRINT-TABULAR' ? 5 : 4], ([s, object, colon = t, , step]) => {
        const stream = streams.output(s);
        this.logical(stream, object, colon === nil ? '' : '(', colon === nil ? '' : ')', false, cursor => {
          const { items } = cursor;
          for (let i = 0; i < items.length; i++) {
            cursor.before(i);
            print(items[i], stream);
            if (i + 1 === items.length && cursor.tail === nil) break;
            streams.write(stream, ' ');
            if (op === 'PPRINT-TABULAR') this.tab(stream, 'SECTION-RELATIVE', 0, step === undefined || step === nil ? 16 : Number(integerValue(w, step)));
            this.line(stream, op === 'PPRINT-LINEAR' ? 'LINEAR' : 'FILL');
          }
          if (cursor.tail !== nil) cursor.before(items.length);
        });
        return [nil];
      });
    }

    // The local macros capture the exact enclosing invocation, even when
    // nested blocks use the same stream. A transfer closes the pop cursor.
    const cursors = new Map<Word, (pop: boolean) => Word>();
    m.define('CTK:PPRINT-ITEM', 2, ([id, pop]) => {
      const next = cursors.get(id) ?? fault('PPRINT-POP outside its logical block');
      return [next(pop !== nil)];
    });
    m.define('CTK:LOGICAL-BLOCK', [3], ([s, object, fn, ...opts]) => {
      const stream = streams.output(s);
      const prefix = w.keyword('PREFIX'), perLine = w.keyword('PER-LINE-PREFIX'), suffix = w.keyword('SUFFIX');
      const options = parseKeywords(w, opts, 0, [prefix, perLine, suffix]);
      const affix = (key: Word) => {
        const x = options.get(key);
        if (x === undefined) return '';
        if (!isString(h, x)) typeFault(w, x, 'STRING', 'expected a logical block affix');
        return text(h, x);
      };
      const line = options.has(perLine);
      if (line && options.has(prefix)) fault('conflicting logical block prefixes');
      this.logical(stream, object, affix(line ? perLine : prefix), affix(suffix), line, cursor => {
        m.withEscape(exit => {
          let i = 0;
          const id = h.allocate('record', []);
          cursors.set(id, pop => {
            if (!pop) return i >= cursor.items.length && cursor.tail === nil ? exit() : nil;
            cursor.before(i);
            return cursor.items[i++] ?? nil;
          });
          try { m.call(fn, [stream, id]); }
          finally { cursors.delete(id); }
        });
      });
      return [nil];
    });
    macros.macro('PPRINT-LOGICAL-BLOCK', (s, [spec, ...body]) => {
      const [stream, object, ...opts] = s.items(spec);
      const variable = stream === nil ? w.cl('*STANDARD-OUTPUT*') : stream === t ? w.cl('*TERMINAL-IO*') : stream;
      const id = s.fresh('BLOCK');
      const op = (name: string, flag: Word) => s.list(w.cl(name), nil, s.quote(s.internal('PPRINT-ITEM', id, flag)));
      const definitions = s.list(op('PPRINT-POP', t), op('PPRINT-EXIT-IF-LIST-EXHAUSTED', nil));
      const fn = s.call('LAMBDA', s.list(variable, id), s.call('MACROLET', definitions, ...body));
      return s.internal('LOGICAL-BLOCK', variable, object, fn, ...opts);
    });
  }

  private tableType() { return this.world.package('CTK').intern('PPRINT-DISPATCH-TABLE'); }
  private entries(table: Word, allowNil = false) {
    const entries = this.tables.get(table);
    if (entries) return entries;
    const w = this.world, type = this.tableType();
    const expected = allowNil ? lispList(w.heap, [w.cl('OR'), w.cl('NULL'), type]) : type;
    typeFault(w, table, expected, 'expected a pprint dispatch table');
  }
  private copy(source: Word) {
    const w = this.world, entries = source === w.nil ? [] : this.entries(source, true).slice();
    const key = w.heap.allocate('record', [this.tableType()]);
    this.track(key, entries);
    return key;
  }

  private track(key: Word, entries: Entry[]) {
    this.tables.set(key, entries);
    this.world.heap.attach(key, () => entries.flatMap(e => [e.type, e.fn, e.priority]), () => this.tables.delete(key));
  }

  save(ref: Ref, include: (word: Word) => boolean) {
    return tableState.write(new Map([...this.tables].filter(([key]) => include(key))), ref);
  }
  restore(data: unknown, read: Read) {
    this.tables.clear();
    for (const [key, entries] of tableState.read(data, read)) this.track(key, entries);
  }
  select(value: Word, table = this.machine.value(this.world.cl('*PRINT-PPRINT-DISPATCH*'))) {
    const w = this.world;
    if (table !== w.nil) {
      const entries = this.entries(table, true);
      if (!entries.length) return;
      // A SATISFIES predicate can edit this table and force collection.
      return w.heap.scope(keep => {
        const frozen = entries.slice();
        for (const { type, fn } of frozen) { keep(type); keep(fn); }
        return frozen.find(e => w.types.matches(value, e.type))?.fn;
      });
    }
  }

  hasDispatch() {
    if (!this.enabled()) return false;
    const table = this.machine.value(this.world.cl('*PRINT-PPRINT-DISPATCH*'));
    return table !== this.world.nil && this.entries(table).length > 0;
  }

  private mode<T extends string>(value: Word, names: T[]): T {
    const w = this.world, mode = names.find(k => value === w.keyword(k));
    if (mode !== undefined) return mode;
    const expected = lispList(w.heap, [w.cl('MEMBER'), ...names.map(k => w.keyword(k))]);
    typeFault(w, value, expected, 'invalid pretty printing mode');
  }
  private enabled() { return this.machine.value(this.world.cl('*PRINT-PRETTY*')) !== this.world.nil; }
  private limit(name: string, fallback: number) {
    const v = this.machine.value(this.world.cl('*PRINT-' + name + '*'));
    return v === this.world.nil ? fallback : Number(integerValue(this.world, v));
  }
  tape(stream: Word) { return this.enabled() ? this.tapes.get(stream) : undefined; }
  line(stream: Word, mode: BreakKind) { this.tape(stream)?.line(mode); }
  indent(stream: Word, current: boolean, amount: number) { this.tape(stream)?.indent(current, amount); }
  tab(stream: Word, mode: TabKind, target: number, step: number) { this.tape(stream)?.tab(mode, target, step); }

  /** Finish the token before the next conditional newline can trim its data.
   * An enclosing block still captures a nested WRITE with :pretty nil. */
  literal(stream: Word, text: string) {
    this.streams.write(stream, text);
    if (text.endsWith(' ')) this.tapes.get(stream)?.keepSpaces();
  }

  /** Case conversion and justification need completed text, including
   * any nested printer layout. Keep the actual stream for Lisp callbacks. */
  field<T>(stream: Word, run: () => T) {
    const prior = this.tapes.get(stream);
    this.tapes.delete(stream);
    const chunks: string[] = [];
    try {
      const result = this.streams.withOutput(stream, s => chunks.push(s), run);
      return { result, text: chunks.join('') };
    } finally {
      if (prior) this.tapes.set(stream, prior);
    }
  }

  padded(stream: Word, write: () => void, pad: (size: number) => string, left = false) {
    const tape = this.tapes.get(stream);
    if (tape) return tape.padded(write, pad, left);
    const { text } = this.field(stream, write);
    const spaces = pad(width(text));
    this.streams.write(stream, left ? spaces + text : text + spaces);
  }

  // Deferred circular labels need a single tape even when an inner writer
  // toggles *PRINT-PRETTY*. Leave plain text outside logical blocks.
  collect(stream: Word, execute: (tape?: LayoutTape) => void, defer = false) {
    const io = this.streams;
    const pretty = this.enabled();
    if (!pretty && !defer) return execute();
    const prior = this.tapes.get(stream);
    if (prior) return execute(prior);
    const tape = new LayoutTape(s => io.write(stream, s)), column = io.column(stream);
    this.tapes.set(stream, tape);
    try { io.withOutput(stream, chunk => tape.text(chunk), () => execute(tape)); }
    finally { this.tapes.delete(stream); }
    const readable = !pretty || this.machine.value(this.world.cl('*PRINT-READABLY*')) !== this.world.nil;
    tape.render({ lines: readable ? Infinity : this.limit('LINES', Infinity),
      margin: this.limit('RIGHT-MARGIN', 80), miser: this.limit('MISER-WIDTH', -1) }, column, s => io.write(stream, s));
  }

  depth(stream: Word) { return this.levels.get(stream) ?? 0; }
  logical(stream: Word, object: Word, prefix: string, suffix: string, perLine: boolean, body: (cursor: BlockItems) => void) {
    const { heap: h, nil } = this.world;
    if (object !== nil && h.kind(object) !== 'pair') return this.print(object, stream);
    this.graph(stream, object, shared => {
      const { cells, tail } = spine(h, object);
      const boundary = cells.findIndex((word, i) => i > 0 && shared.has(word));
      const rest = boundary < 0 ? tail : cells[boundary];
      if (boundary >= 0) cells.length = boundary;
      this.group(stream, cells.map(c => h.get(c, 0)), rest, prefix, suffix, perLine, body);
    });
  }
  private group(stream: Word, items: Word[], tail: Word, prefix: string, suffix: string,
                perLine: boolean, body: (cursor: BlockItems) => void) {
    const { world: w, machine: m, streams: io } = this, { heap: h, nil } = w;
    const depth = this.depth(stream);
    const readable = m.value(w.cl('*PRINT-READABLY*')) !== nil;
    if (!readable && depth >= this.limit('LEVEL', Infinity)) return io.write(stream, '#');
    const max = readable ? Infinity : this.limit('LENGTH', Infinity);
    const detach = h.roots(() => [stream, ...items, tail]);
    try {
      this.collect(stream, tape => {
        if (tape) tape.open(prefix, suffix, perLine);
        else io.write(stream, prefix);
        this.levels.set(stream, depth + 1);
        try {
          m.withEscape(exit => body({ items, tail, before: i => {
            if (i >= items.length && tail !== nil && (i < max || h.kind(tail) !== 'pair')) {
              io.write(stream, '. ');
              this.print(tail, stream);
              exit();
            }
            if (i >= max) { io.write(stream, '...'); exit(); }
          } }));
        } finally {
          if (depth) this.levels.set(stream, depth);
          else this.levels.delete(stream);
          if (tape) tape.close();
          else io.write(stream, suffix);
        }
      });
    } finally { detach(); }
  }
}
