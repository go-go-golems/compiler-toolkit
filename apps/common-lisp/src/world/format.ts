import { numeric, realValue } from './arithmetic.ts';
import { isString, text } from './array-text.ts';
import { integer, integerValue } from './bounds.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import { floatFormat } from './float-formats.ts';
import { character, count, integerField, padding, realField, repeat, tabSpaces, width, type Parameters } from './format-numbers.ts';
import { formatCompiler, type Block, type Directive, type FormatOp, type FormatPlan } from './format-plan.ts';
import type { Word } from './heap.ts';
import { list, unpack } from './list.ts';
import type { Machine } from './machine.ts';
import { entries, text as source, value, type Read, type Ref } from './wire.ts';
import type { Pretty } from './pretty.ts';
import { displayChar, literalChar } from './printer.ts';
import type { Streams } from './streams.ts';
import type { World } from './world.ts';

type Exit = 'step' | 'iteration' | undefined;
type Write = (value: Word, stream: Word) => void;

/** One iteration can share this argument cursor, take a new cursor over a
 * sublist, or consume the caller's remainder. # always refers to this frame. */
class Args {
  readonly values: Word[];
  private readonly dotted: boolean;
  private readonly before?: (index: number) => void;
  index = 0;
  constructor(values: Word[], before?: (index: number) => void, dotted = false) {
    this.values = values;
    this.before = before;
    this.dotted = dotted;
  }
  get left() { return this.values.length - this.index + Number(this.dotted); }
  next(start: number) {
    this.before?.(this.index);
    if (!this.left) fault('FORMAT at ' + start + ': missing argument');
    return this.values[this.index++];
  }
  move(index: number) {
    if (index < 0 || index > this.values.length) fault('FORMAT argument index out of bounds');
    this.index = index;
  }
}

function convertCase(source: string, colon: boolean, at: boolean) {
  if (at && colon) return source.toUpperCase();
  if (!at && !colon) return source.toLowerCase();
  let first = true, out = '';
  for (const c of source) {
    const letter = c.toUpperCase() !== c.toLowerCase();
    out += first ? c.toUpperCase() : c.toLowerCase();
    if (letter || /[0-9]/.test(c)) first = false;
    else if (colon) first = true;
  }
  return out;
}

/** A control string is pure input to the compiler. A function directive,
 * a dynamic variable or the current column is observed only during emit. */
export class Formatter {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly io: Streams;
  private readonly pretty: Pretty;
  private readonly print: Write;
  private readonly plans = new Map<Word, FormatPlan>();

  private track(key: Word, plan: FormatPlan) {
    this.plans.set(key, plan);
    this.world.heap.attach(key, () => [], () => this.plans.delete(key));
  }

  save(ref: Ref, include: (word: Word) => boolean) {
    const controls = new Map<Word, string>();
    for (const [key, plan] of this.plans) if (include(key)) controls.set(key, plan.control);
    return entries(value, source).write(controls, ref);
  }

  restore(data: unknown, read: Read) {
    for (const [key, control] of entries(value, source).read(data, read))
      this.track(key, formatCompiler(control).get('plan'));
  }

  constructor(w: World, m: Machine, macros: MacroRuntime, io: Streams, pretty: Pretty, print: Write) {
    this.world = w;
    this.machine = m;
    this.io = io;
    this.pretty = pretty;
    this.print = print;
    const { heap: h, nil, t } = w;
    m.define('FORMAT', [2], ([destination, control, ...args]) => {
      const emit = (stream: Word) => this.emit(stream, control, args);
      if (destination === nil) return [h.string(io.capture(emit))];
      if (isString(h, destination)) {
        h.scope(keep => {
          const stream = keep(io.appendString(destination));
          try { emit(stream); }
          finally { io.close(stream); }
        });
      } else emit(destination === t ? io.output() : io.output(destination));
      return [nil];
    });
    // A loaded FORMATTER creates a new closure in that world. Only its
    // pure plan survives calls. Releasing the capture drops the host entry.
    const make = m.binder((key, [stream, ...args]) => {
      const cursor = new Args(args);
      this.run(io.output(stream), this.plans.get(key)!.body, cursor);
      return [list(h, args.slice(cursor.index))];
    }, 'FORMATTER');
    m.define('CTK:FORMATTER', 1, ([source]) => {
      const plan = this.compile(source);
      const key = h.allocate('record', []);
      this.track(key, plan);
      return [make(key)];
    });
    macros.macro('FORMATTER', (s, [control]) => {
      this.compile(control);
      return s.internal('FORMATTER', control);
    });
  }

  private compile(control: Word) {
    const w = this.world;
    if (!isString(w.heap, control)) typeFault(w, control, 'STRING', 'expected a FORMAT control string');
    return formatCompiler(text(w.heap, control)).get('plan');
  }
  emit(stream: Word, control: Word, args: Word[]) {
    const { heap: h } = this.world;
    const release = h.roots(() => [stream, control, ...args]);
    try {
      if (h.kind(control) === 'closure') this.machine.call(control, [stream, ...args]);
      else this.run(stream, this.compile(control).body, new Args(args));
    } finally { release(); }
  }

  private params(d: Directive, args: Args): Parameters {
    const { world: w } = this, h = w.heap;
    return d.parameters.map(p => {
      switch (p.kind) {
        case 'number': case 'character': return p.value;
        case 'remaining': return BigInt(args.left);
        case 'omitted': return undefined;
        case 'argument': {
          const v = args.next(d.start);
          return v === w.nil ? undefined : h.kind(v) === 'character' ? h.characterValue(v) : integerValue(w, v);
        }
      }
    });
  }

  private run(stream: Word, body: FormatOp[], args: Args, outer?: Args, fill = false): Exit {
    const { io } = this;
    for (const op of body) {
      if (op.kind === 'literal') {
        if (!fill) io.write(stream, op.text);
        else for (const s of op.text.split(/( +)/)) {
          if (s) io.write(stream, s);
          if (s.startsWith(' ')) this.pretty.line(stream, 'FILL');
        }
        continue;
      }
      const d = op.kind === 'directive' ? op : op.open;
      const p = this.params(d, args);
      switch (op.kind) {
        case 'directive': {
          const exit = this.single(stream, d, p, args, outer);
          if (exit) return exit;
          break;
        }
        case 'case': {
          const { text, result: exit } = this.pretty.field(stream, () => this.run(stream, op.clauses[0], args, outer));
          io.write(stream, convertCase(text, d.colon, d.at));
          if (exit) return exit;
          break;
        }
        case 'choose': {
          let index: number;
          if (d.at) {
            if (args.next(op.start) === this.world.nil) break;
            args.index--;
            index = 0;
          } else if (d.colon) index = args.next(op.start) === this.world.nil ? 0 : 1;
          else {
            const n = p[0] ?? integerValue(this.world, args.next(op.start));
            const fallback = op.separators.findIndex(x => x.colon);
            index = Number(n);
            if (index < 0 || index >= op.clauses.length) index = fallback < 0 ? -1 : fallback + 1;
          }
          const branch = op.clauses[index];
          if (branch) {
            const exit = this.run(stream, branch, args, outer);
            if (exit) return exit;
          }
          break;
        }
        case 'iterate': this.iterate(stream, op, p, args); break;
        case 'justify': this.justify(stream, op, p, args); break;
        case 'logical': this.logical(stream, op, args); break;
      }
    }
    return;
  }

  private indirect(stream: Word, control: Word, args: Args) {
    if (this.world.heap.kind(control) === 'closure') {
      const rest = this.machine.call(control, [stream, ...args.values.slice(args.index)])[0] ?? this.world.nil;
      args.move(args.values.length - unpack(this.world, rest).length);
    } else this.run(stream, this.compile(control).body, args);
  }

  private iterate(stream: Word, op: Block, p: Parameters, args: Args) {
    const { world: w } = this;
    const { colon, at } = op.open, limit = count(p[0], Infinity);
    const control = op.clauses[0].length ? undefined : args.next(op.start);
    const body = control === undefined ? op.clauses[0] :
      w.heap.kind(control) === 'closure' ? undefined : this.compile(control).body;
    const items = at ? args : new Args(unpack(w, args.next(op.start)));
    const release = w.heap.roots(() => items.values);
    try {
      for (let i = 0; i < limit && (items.left || (!i && op.close.colon)); i++) {
        const start = items.index;
        const inner = colon ? new Args(items.left ? unpack(w, items.next(op.start)) : []) : items;
        const run = () => body ? this.run(stream, body, inner, items) : this.indirect(stream, control!, inner);
        const detach = colon ? w.heap.roots(() => inner.values) : undefined;
        let exit;
        try { exit = run(); }
        finally { detach?.(); }
        if (exit === 'iteration' || (exit === 'step' && !colon)) break;
        if (limit === Infinity && items.left && items.index <= start)
          fault('FORMAT at ' + op.start + ': iteration consumed no arguments');
      }
    } finally { release(); }
  }

  private logical(stream: Word, op: Block, args: Args) {
    const { clauses, open } = op;
    const index = clauses.length === 1 ? 0 : 1;
    const affix = (i: number, fallback: string) => clauses[i]?.map(x => x.kind === 'literal' ? x.text : '').join('') ?? fallback;
    const prefix = affix(index - 1, open.colon ? '(' : ''), suffix = affix(index + 1, open.colon ? ')' : '');
    const object = open.at ? list(this.world.heap, args.values.slice(args.index)) : args.next(op.start);
    if (open.at) args.move(args.values.length);
    this.pretty.logical(stream, object, prefix, suffix, !!op.separators[0]?.at, ({ items, before, tail }) =>
      this.run(stream, clauses[index], new Args(items, before, tail !== this.world.nil), undefined, op.close.at));
  }

  private justify(stream: Word, op: Block, p: Parameters, args: Args) {
    const { io } = this;
    const parts: string[] = [];
    // The stream protocol has a column but no intrinsic line width.
    // CLHS 22.3.6.2 specifies a fallback of 72 for this case.
    let prefix = '', spare = 0, line = 72;
    for (const [i, clause] of op.clauses.entries()) {
      const { text: s, result } = this.pretty.field(stream, () => this.run(stream, clause, args));
      if (result) break;
      if (!i && op.separators[0]?.colon) {
        prefix = s;
        const opts = this.params(op.separators[0], args);
        spare = count(opts[0]);
        line = count(opts[1], line);
      } else parts.push(s);
    }
    if (!parts.length) return;
    const left = op.open.colon || (parts.length === 1 && !op.open.at);
    const gaps = parts.length - 1 + Number(left) + Number(op.open.at);
    const pad = character(p[3]), extra = gaps * count(p[2]), min = count(p[0]), inc = count(p[1], 1);
    const need = parts.reduce((n, part) => n + width(part), extra);
    if (!inc) fault('zero justification increment');
    const total = min + Math.max(0, Math.ceil((need - min) / inc)) * inc;
    let spaces = total - need + extra, remaining = gaps;
    const gap = () => {
      const n = Math.floor(spaces / remaining--);
      spaces -= n;
      io.write(stream, repeat(pad, n));
    };
    if (prefix && io.column(stream) + total + spare > line) io.write(stream, prefix);
    for (const [i, s] of parts.entries()) {
      if (i || left) gap();
      io.write(stream, s);
    }
    if (op.open.at) gap();
  }

  private single(stream: Word, d: Directive, p: Parameters, args: Args, outer?: Args): Exit {
    const { io, world: w, machine: m, pretty } = this;
    const { heap: h, nil, t } = w, { at, colon, code } = d;
    const put = (s: string) => io.write(stream, s);
    const next = () => args.next(d.start);
    const bind = (name: string, value: Word, body: () => void) => m.withBinding(w.cl('*PRINT-' + name + '*'), value, body);
    const object = (value: Word, escape: boolean, out: Word) =>
      bind('ESCAPE', escape ? t : nil, () => escape ? this.print(value, out) : bind('READABLY', nil, () => this.print(value, out)));
    switch (code) {
      case 'A': case 'S': {
        const x = next();
        const print = (out: Word) => colon && x === nil ? io.write(out, '()') : object(x, code === 'S', out);
        if (!p.length) print(stream);
        else pretty.padded(stream, () => print(stream), size =>
          repeat(character(p[3]), padding(size, count(p[0], 0, true), count(p[1], 1), count(p[2]))), at);
        break;
      }
      case 'W': {
        const x = next();
        const write = () => this.print(x, stream);
        const limits = () => at ? bind('LEVEL', nil, () => bind('LENGTH', nil, write)) : write();
        if (colon) bind('PRETTY', t, limits);
        else limits();
        break;
      }
      case 'D': case 'B': case 'O': case 'X': case 'R':
      case 'F': case 'E': case 'G': case '$': {
        const x = next(), kind = h.kind(x);
        const floating = 'FEG$'.includes(code);
        if (floating && numeric(kind) && kind !== 'complex')
          put(realField(realValue(h, x), code, p, colon, at, floatFormat(w, m.value(w.cl('*READ-DEFAULT-FLOAT-FORMAT*'))) ?? 'single'));
        else if (!floating && integer(kind)) put(integerField(h.integerValue(x), code, p, colon, at));
        else {
          const base = code === 'R' ? count(p[0], 10) : code === 'B' ? 2 : code === 'X' ? 16 : code === 'O' ? 8 : 10;
          // CLHS 22.3.2.2 uses ~A for nonintegers. A floating directive
          // additionally requests a minimum field width (22.3.3).
          const write = () => bind('BASE', h.integer(BigInt(base)), () =>
            bind('RADIX', nil, () => object(x, false, stream)));
          if (!floating) write();
          else pretty.padded(stream, write, size => repeat(' ', count(p[code === '$' ? 2 : 0]) - size));
        }
        break;
      }
      case 'P': {
        if (colon) args.move(args.index - 1);
        const one = next() === h.integer(1n);
        put(at ? one ? 'y' : 'ies' : one ? '' : 's');
        break;
      }
      case 'C': {
        const x = next();
        if (h.kind(x) !== 'character') typeFault(w, x, 'CHARACTER', 'expected character in FORMAT');
        const c = h.characterValue(x);
        put(colon ? displayChar(c) : at ? literalChar(c) : c);
        break;
      }
      case '%': case '~': case '|': put(repeat(code === '%' ? '\n' : code === '|' ? '\f' : '~', count(p[0], 1))); break;
      case '&': {
        const n = count(p[0], 1);
        if (n) { io.freshLine(stream); put(repeat('\n', n - 1)); }
        break;
      }
      case '\n': if (at) put('\n'); break;
      case 'T': {
        const target = count(p[0], 1), step = count(p[1], 1);
        if (colon) pretty.tab(stream, at ? 'SECTION-RELATIVE' : 'SECTION', target, step);
        else {
          const column = io.column(stream);
          const spaces = tabSpaces(column, target, step, at);
          if (!io.directGray(stream) || !io.gray.test(stream, 'ADVANCE-TO-COLUMN', h.integer(BigInt(column + spaces))))
            put(repeat(' ', spaces));
        }
        break;
      }
      case 'I': pretty.indent(stream, colon, count(p[0], 0, true)); break;
      case '_': pretty.line(stream, at ? colon ? 'MANDATORY' : 'MISER' : colon ? 'FILL' : 'LINEAR'); break;
      case '*': args.move(at ? count(p[0]) : args.index + (colon ? -1 : 1) * count(p[0], 1)); break;
      case '^': {
        const [a, b, c] = p;
        const escape = a === undefined ? !(colon && outer ? outer.left : args.left)
          : b === undefined ? a === 0n : c === undefined ? a === b : a <= b && b <= c;
        if (escape) return colon ? 'iteration' : 'step';
        break;
      }
      case '?': {
        const control = next();
        const values = at ? args.values.slice(args.index) : unpack(w, next());
        const inner = new Args(values);
        const release = h.roots(() => values);
        try { this.indirect(stream, control, inner); }
        finally { release(); }
        if (at) args.move(args.index + inner.index);
        break;
      }
      case '/': {
        const name = d.name!, split = name.indexOf(':');
        const pkg = w.package(split < 0 ? 'CL-USER' : name.slice(0, split));
        const symbol = pkg.find(name.slice(split + 1).replace(/^:/, '')) ?? fault('unknown FORMAT function ' + name);
        const x = next();
        h.scope(keep => {
          const rest = p.map(v => v === undefined ? nil : typeof v === 'bigint' ? keep(h.integer(v)) : h.character(v));
          m.call(symbol, [stream, x, colon ? t : nil, at ? t : nil, ...rest]);
        });
        break;
      }
      default: fault('FORMAT at ' + d.start + ': unhandled directive ' + code);
    }
    return;
  }
}
