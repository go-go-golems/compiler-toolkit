import { isString, stringLength, text as stringText } from './array-text.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import { printer, type Printer } from './printer.ts';
import { unpack } from './list.ts';
import type { World } from './world.ts';

export type Sink = (text: string, channel: 'output' | 'error') => void;

/** A Lisp report writes to a real stream. Its chunks live on the traced heap,
 * including across calls to user code and explicit collections. */
export class Output {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly printer: Printer;
  private readonly strings: Word;
  private readonly report: (value: Word) => string | undefined;
  sink?: Sink;

  constructor(world: World, machine: Machine, macros: MacroRuntime, report: (value: Word) => string | undefined) {
    this.world = world;
    this.machine = machine;
    this.printer = printer(world).bindings(name => machine.value(name));
    this.strings = world.cl('STRING-STREAM');
    this.report = report;
    const { heap: h, nil, t } = world;
    for (const name of ['*STANDARD-OUTPUT*', '*TERMINAL-IO*', '*TRACE-OUTPUT*', '*DEBUG-IO*', '*QUERY-IO*', '*ERROR-OUTPUT*']) {
      const symbol = world.cl(name);
      world.symbol(symbol).special = true;
      if (!machine.bound(symbol))
        machine.assign(symbol, h.allocate('record', [world.cl('STREAM'), name === '*ERROR-OUTPUT*' ? t : nil, t]));
    }
    const escape = world.cl('*PRINT-ESCAPE*');
    world.symbol(escape).special = true;
    if (!machine.bound(escape)) machine.assign(escape, t);
    machine.define('PRINT-OBJECT', 2, ([value, stream]) => {
      this.write(stream, this.show(value, machine.value(escape) !== nil));
      return [value];
    });
    machine.define('MAKE-STRING-OUTPUT-STREAM', [0], args => {
      parseKeywords(world, args, 0, [world.keyword('ELEMENT-TYPE')]);
      return [this.stream()];
    });
    machine.define('GET-OUTPUT-STREAM-STRING', 1, ([s]) => [h.string(this.take(s))]);
    macros.macro('WITH-OUTPUT-TO-STRING', (s, [spec, ...body]) => {
      const [name, buffer = nil, ...options] = s.items(spec);
      if (buffer !== nil) throw Error('WITH-OUTPUT-TO-STRING requires a fresh buffer');
      const binding = s.list(name, s.call('MAKE-STRING-OUTPUT-STREAM', ...options));
      return s.call('LET', s.list(binding), ...body, s.call('GET-OUTPUT-STREAM-STRING', name));
    });
    for (const op of ['PRINC', 'PRIN1', 'PRINT']) {
      const escape = op !== 'PRINC';
      machine.define(op, [1, 2], ([value, stream]) => {
        const text = this.show(value, escape);
        this.write(this.resolve(stream), op === 'PRINT' ? '\n' + text + ' ' : text);
        return [value];
      });
      if (op !== 'PRINT') machine.define(op + '-TO-STRING', 1, ([x]) => [h.string(this.show(x, escape))]);
    }
    machine.define('WRITE-CHAR', [1, 2], ([char, stream]) => {
      this.write(this.resolve(stream), h.characterValue(char));
      return [char];
    });
    for (const op of ['WRITE-STRING', 'WRITE-LINE']) machine.define(op, [1], args => {
      const [text, stream] = args;
      const start = world.keyword('START'), end = world.keyword('END');
      const options = parseKeywords(world, args, Math.min(2, args.length), [start, end]);
      const lo = Number(h.integerValue(options.get(start) ?? 0n)), limit = options.get(end) ?? nil;
      const length = stringLength(h, text);
      if (length === undefined) typeFault(world, text, 'STRING', 'expected a string');
      const hi = limit === nil ? length : Number(h.integerValue(limit));
      if (lo < 0 || hi < lo || hi > length) fault('invalid string bounds');
      const part = stringText(h, text, lo, hi);
      this.write(this.resolve(stream), part + (op === 'WRITE-LINE' ? '\n' : ''));
      return [text];
    });
    for (const op of ['TERPRI', 'FRESH-LINE']) machine.define(op, [0, 1], ([stream]) => {
      const dest = this.resolve(stream);
      if (op === 'FRESH-LINE' && this.fresh(dest)) return [nil];
      this.write(dest, '\n');
      return [op === 'TERPRI' ? nil : t];
    });
    machine.define('FORMAT', [2], ([destination, control, ...args]) => {
      if (destination === nil) return [h.string(this.format(control, args))];
      const stream = destination === t ? this.resolve() : destination;
      this.emit(stream, control, args);
      return [nil];
    });
  }

  private stream() {
    return this.world.heap.allocate('record', [this.strings, this.world.nil]);
  }
  private resolve(value = this.world.nil) {
    if (value !== this.world.nil && value !== this.world.t) return value;
    return this.machine.value(this.world.cl(value === this.world.t ? '*TERMINAL-IO*' : '*STANDARD-OUTPUT*'));
  }
  private kind(stream: Word) {
    const { world } = this, h = world.heap;
    if (h.kind(stream) === 'record') {
      const type = h.get(stream, 0);
      if (type === this.strings || type === world.cl('STREAM')) return type;
    }
    typeFault(world, stream, 'STREAM', 'expected an output stream');
  }
  private fresh(stream: Word) {
    const { world } = this, h = world.heap;
    if (this.kind(stream) !== this.strings) return h.get(stream, 2) === world.t;
    const chunks = h.get(stream, 1);
    return chunks === world.nil || h.text(h.get(chunks, 0)).endsWith('\n');
  }
  private write(stream: Word, text: string) {
    if (!text) return;
    const { world } = this, h = world.heap;
    if (this.kind(stream) === this.strings) h.set(stream, 1, h.cons(h.string(text), h.get(stream, 1)));
    else {
      h.set(stream, 2, text.endsWith('\n') ? world.t : world.nil);
      this.sink?.(text, h.get(stream, 1) === world.t ? 'error' : 'output');
    }
  }
  warning(text: string) {
    this.write(this.machine.value(this.world.cl('*ERROR-OUTPUT*')), 'WARNING: ' + text + '\n');
  }
  private take(stream: Word) {
    const { world } = this, h = world.heap;
    if (this.kind(stream) !== this.strings) typeFault(world, stream, this.strings, 'expected a string output stream');
    const chunks = unpack(world, h.get(stream, 1));
    h.set(stream, 1, world.nil);
    return chunks.reverse().map(x => h.text(x)).join('');
  }
  show(word: Word, escape = true): string {
    if (!escape && this.world.heap.kind(word) === 'record') {
      const custom = this.machine.withBinding(this.world.cl('*PRINT-ESCAPE*'), this.world.nil, () => this.report(word));
      if (custom !== undefined) return custom;
    }
    return this.printer.print(word, escape ? 'escape' : 'aesthetic');
  }
  capture(write: (stream: Word) => void) {
    return this.world.heap.scope(keep => {
      const stream = keep(this.stream());
      write(stream);
      return this.take(stream);
    });
  }
  format(control: Word, args: Word[]) {
    return this.capture(stream => this.emit(stream, control, args));
  }
  private emit(stream: Word, control: Word, args: Word[]) {
    const { world } = this, h = world.heap;
    if (h.kind(control) === 'closure') {
      this.machine.call(control, [stream, ...args]);
      return;
    }
    if (!isString(h, control)) typeFault(world, control, 'STRING', 'expected a format string');
    const text = stringText(h, control);
    let arg = 0;
    function next() {
      if (arg === args.length) fault('missing format argument');
      return args[arg++];
    }
    for (let i = 0; i < text.length;) {
      const tilde = text.indexOf('~', i);
      if (tilde === -1) { this.write(stream, text.slice(i)); break; }
      this.write(stream, text.slice(i, tilde));
      i = tilde + 1;
      const op = text.charAt(i++).toUpperCase();
      switch (op) {
        case 'A': case 'S': case 'D': case 'W':
          this.write(stream, this.show(next(), op === 'S' || op === 'W')); break;
        case 'C': this.write(stream, h.characterValue(next())); break;
        case '~': this.write(stream, '~'); break;
        case '%': this.write(stream, '\n'); break;
        case '&': if (!this.fresh(stream)) this.write(stream, '\n'); break;
        case '*': next(); break;
        case '?': this.emit(stream, next(), unpack(world, next())); break;
        case '^': if (arg === args.length) return; break;
        default: fault('unsupported FORMAT directive ~' + op);
      }
    }
  }
}
