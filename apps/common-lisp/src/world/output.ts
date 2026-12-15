import { integerValue } from './bounds.ts';
import type { MacroRuntime } from './expand.ts';
import { fault } from './faults.ts';
import { floatFormat } from './float-formats.ts';
import { Formatter } from './format.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import { Pretty } from './pretty.ts';
import { printer, reference, type Labels, type Printer, type PrintSettings } from './printer.ts';
import type { Streams } from './streams.ts';
import type { World } from './world.ts';

const controls = ['ARRAY', 'BASE', 'CASE', 'CIRCLE', 'ESCAPE', 'GENSYM', 'LENGTH', 'LEVEL',
  'LINES', 'MISER-WIDTH', 'PPRINT-DISPATCH', 'PRETTY', 'RADIX', 'READABLY', 'RIGHT-MARGIN'];
type Printing = { labels: Labels, depth: number, active?: Word };

/** One printer serves Lisp output, conditions, and control directives. */
export class Output {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly printer: Printer;
  private readonly streams: Streams;
  private readonly pretty: Pretty;
  private readonly formatter: Formatter;
  private readonly report: (value: Word) => string | undefined;
  private readonly printing = new Map<Word, Printing>();

  constructor(world: World, machine: Machine, macros: MacroRuntime, report: (value: Word) => string | undefined, streams: Streams) {
    this.world = world;
    this.machine = machine;
    this.printer = printer(world).bindings(name => machine.value(name));
    this.streams = streams;
    this.report = report;
    const { heap: h, nil, t } = world;
    const print = (value: Word, stream: Word, skipDispatch = false) => this.write(value, stream, skipDispatch);
    this.pretty = new Pretty(world, machine, macros, streams, print, (stream, object, body) => {
      this.graph(object, stream, this.settings(), (state, active) => {
        if (!active && reference(state.labels, object, s => streams.write(stream, s))) return;
        body(state.labels.shared);
      });
    });
    const defaults = new Map<string, Word>([['BASE', h.integer(10n)], ['ARRAY', t], ['GENSYM', t],
      ['ESCAPE', t], ['CASE', world.keyword('UPCASE')]]);
    const keys = new Map<Word, Word>();
    for (const name of controls) {
      const id = world.cl('*PRINT-' + name + '*');
      keys.set(world.keyword(name), id);
      world.symbol(id).special = true;
      if (!machine.bound(id)) machine.assign(id, defaults.get(name) ?? nil);
    }
    const streamKey = world.keyword('STREAM');
    const escape = world.cl('*PRINT-ESCAPE*'), readable = world.cl('*PRINT-READABLY*');
    machine.define('PRINT-OBJECT', 2, ([x, s]) => { print(x, streams.output(s), true); return [x]; });
    for (const op of ['WRITE', 'WRITE-TO-STRING']) {
      const toString = op === 'WRITE-TO-STRING';
      const names = [...keys.keys()];
      if (!toString) names.push(streamKey);
      machine.define(op, [1], args => {
        const entries = parseKeywords(world, args, 1, names);
        const dest = entries.get(streamKey);
        entries.delete(streamKey);
        const bindings = [...entries];
        const enter = (i: number): Word => {
          if (i === bindings.length) {
            if (toString) return h.string(this.capture(s => print(args[0], s)));
            print(args[0], streams.output(dest));
            return args[0];
          }
          const [name, value] = bindings[i];
          return machine.withBinding(keys.get(name)!, value, () => enter(i + 1));
        };
        return [enter(0)];
      });
    }
    for (const op of ['PRINC', 'PRIN1', 'PRINT', 'PPRINT']) {
      const write = (x: Word, stream: Word) => machine.withBinding(escape, op === 'PRINC' ? nil : t, () => {
        if (op === 'PRINT' || op === 'PPRINT') streams.write(stream, '\n');
        const perform = () => print(x, stream);
        if (op === 'PRINC') machine.withBinding(readable, nil, perform);
        else if (op === 'PPRINT') machine.withBinding(world.cl('*PRINT-PRETTY*'), t, perform);
        else perform();
        if (op === 'PRINT') streams.write(stream, ' ');
      });
      machine.define(op, [1, 2], ([x, s]) => {
        write(x, streams.output(s));
        return op === 'PPRINT' ? [] : [x];
      });
      if (op === 'PRIN1' || op === 'PRINC')
        machine.define(op + '-TO-STRING', 1, ([x]) => [h.string(this.capture(s => write(x, s)))]);
    }
    machine.define('CTK:UNREADABLE', [3], ([x, dest, fn, ...params]) => {
      const keys = [world.keyword('TYPE'), world.keyword('IDENTITY')];
      const options = parseKeywords(world, params, 0, keys);
      const [type, identity] = keys.map(k => options.get(k) ?? nil);
      if (machine.value(readable) !== nil) fault('object has no readable representation', 'PRINT-NOT-READABLE', { OBJECT: x });
      const s = streams.output(dest);
      streams.write(s, '#<');
      if (type !== nil) {
        streams.write(s, world.symbol(world.types.of(x)).name);
        if (fn !== nil || identity !== nil) streams.write(s, ' ');
      }
      if (fn !== nil) machine.call(fn, []);
      if (identity !== nil) streams.write(s, (fn === nil ? '' : ' ') + '{' + x.toString(16).toUpperCase() + '}');
      streams.write(s, '>');
      return [nil];
    });
    macros.macro('PRINT-UNREADABLE-OBJECT', (s, [spec, ...body]) => {
      const [x, dest, ...params] = s.items(spec);
      const fn = body.length ? s.call('LAMBDA', nil, ...body) : nil;
      return s.internal('UNREADABLE', x, dest, fn, ...params);
    });
    macros.macro('WITH-STANDARD-IO-SYNTAX', (s, body) => {
      const binding = (name: string, value: Word) => s.list(world.cl('*' + name + '*'), value);
      const bindings = controls.map(name => binding('PRINT-' + name,
        name === 'PPRINT-DISPATCH' ? s.call('COPY-PPRINT-DISPATCH', nil)
        : name === 'READABLY' ? t : defaults.get(name) ?? nil));
      bindings.push(binding('PACKAGE', s.call('FIND-PACKAGE', world.keyword('CL-USER'))),
        binding('READTABLE', s.call('COPY-READTABLE', nil)), binding('READ-BASE', h.integer(10n)),
        binding('READ-DEFAULT-FLOAT-FORMAT', s.quote(world.cl('SINGLE-FLOAT'))),
        binding('READ-EVAL', t), binding('READ-SUPPRESS', nil));
      return s.call('LET', s.list(...bindings), ...body);
    });
    this.formatter = new Formatter(world, machine, macros, streams, this.pretty, print);
  }

  private settings(): PrintSettings {
    const { world: w, machine: m } = this;
    const get = (name: string) => m.value(w.cl('*PRINT-' + name + '*'));
    const flag = (name: string) => get(name) !== w.nil;
    const readably = flag('READABLY');
    const limit = (name: string) => readably || get(name) === w.nil ? Infinity : Number(integerValue(w, get(name)));
    return {
      readably, array: readably || flag('ARRAY'), gensym: readably || flag('GENSYM'), escape: readably || flag('ESCAPE'),
      circle: readably || flag('CIRCLE'), radix: flag('RADIX'), base: Number(integerValue(w, get('BASE'))),
      length: limit('LENGTH'), level: limit('LEVEL'), letterCase: w.symbol(get('CASE')).name,
      lisp: { defaultFloat: floatFormat(w, m.value(w.cl('*READ-DEFAULT-FLOAT-FORMAT*'))) ?? 'single' },
    };
  }

  private graph(x: Word, stream: Word, settings: PrintSettings, body: (state: Printing, active: boolean) => void) {
    const prior = this.printing.get(stream);
    const depth = Math.max(prior?.depth ?? 0, this.pretty.depth(stream));
    const labels = this.printer.labels(x, settings.circle, prior?.labels, settings.length);
    const state: Printing = { labels, depth };
    this.printing.set(stream, state);
    try { body(state, prior?.active === x); }
    finally {
      if (prior) this.printing.set(stream, prior);
      else this.printing.delete(stream);
    }
  }

  private write(x: Word, stream: Word, skipDispatch: boolean) {
    const { world: w, pretty, printer, streams: io } = this;
    const settings = this.settings();
    this.graph(x, stream, settings, (state, active) => {
      pretty.collect(stream, tape => {
        const text = (s: string) => io.write(stream, s);
        printer.emit(x, settings, {
          text, open: tape ? prefix => tape.open(prefix, ')') : undefined,
          close: tape ? () => tape.close() : undefined,
          gap: tape ? () => { text(' '); tape.line('FILL'); } : undefined,
          dispatch: (obj, level) => {
            state.depth = level;
            if (tape && !(skipDispatch && obj === x)) {
              const fn = pretty.select(obj);
              if (fn !== undefined) {
                state.active = obj;
                try { this.machine.call(fn, [stream, obj]); }
                finally { state.active = undefined; }
                return true;
              }
            }
            const shape = w.structures.of(obj);
            if (shape && shape.printer !== w.nil && level < settings.level) {
              const args = [obj, stream];
              if (shape.depth) args.push(w.heap.integer(BigInt(level)));
              state.depth = level + 1;
              this.machine.call(shape.printer, args);
              return true;
            }
            if (!settings.escape && w.heap.kind(obj) === 'record') {
              const report = this.report(obj);
              if (report !== undefined) { text(report); return true; }
            }
            return false;
          },
        }, state.depth, state.labels, skipDispatch && active);
      });
    });
  }

  warning(text: string) {
    this.streams.write(this.machine.value(this.world.cl('*ERROR-OUTPUT*')), 'WARNING: ' + text + '\n');
  }
  /** Debugger display stays independent of user dispatch and unreadable flags. */
  show(word: Word, escape = true): string {
    if (!escape && this.world.heap.kind(word) === 'record') {
      const custom = this.machine.withBinding(this.world.cl('*PRINT-ESCAPE*'), this.world.nil, () => this.report(word));
      if (custom !== undefined) return custom;
    }
    return this.printer.print(word, escape ? 'escape' : 'aesthetic');
  }
  capture(write: (stream: Word) => void) { return this.streams.capture(write); }
  format(control: Word, args: Word[]) {
    return this.capture(stream => this.formatter.emit(stream, control, args));
  }
}
