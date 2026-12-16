import { isString, text } from './array-text.ts';
import { integerValue } from './bounds.ts';
import { fault, typeFault } from './faults.ts';
import type { MethodTable } from './generics.ts';
import type { Word } from './heap.ts';
import { list } from './list.ts';
import { registration } from './primitives.ts';
import { options } from './selection.ts';
import { range, sequence } from './sequences.ts';
import type { Streams } from './streams.ts';

/** The Lisp interface resolves designators and maps host EOF / pending
 * to Lisp packets. The endpoint never needs to know a caller's fallback. */
export function installStreamOperations(io: Streams, methods: MethodTable) {
  const { world: w, machine: m } = io, { heap: h, t, nil } = w;
  const { define, one, test } = registration(w, m.define.bind(m));
  const char = (value: Word) => {
    if (h.kind(value) !== 'character') typeFault(w, value, 'CHARACTER', 'expected a character');
    return h.characterValue(value);
  };
  const string = (value: Word) => {
    if (!isString(h, value)) typeFault(w, value, 'STRING', 'expected a string');
    return value;
  };
  const eof = (stream: Word, error = t, fallback = nil) => {
    if (error !== nil) fault('end of input', 'END-OF-FILE', { STREAM: stream });
    return fallback;
  };
  const word = (item: string | bigint) => typeof item === 'string' ? h.character(item) : h.integer(item);
  const number = (value?: number) => value === undefined ? nil : h.integer(BigInt(value));

  test('STREAMP', 1, ([x]) => io.isStream(x));
  // A Gray stream supplies more specific methods. Register the host
  // fallbacks with every kernel so saved generic functions can reconnect.
  const any = w.types.requireClass(t);
  const property = (name: string, body: (x: Word) => Word) =>
    methods.builtin(w.cl(name), [any], ([x]) => [body(x)]);
  property('OPEN-STREAM-P', x => io.isOpen(x) ? t : nil);
  property('INPUT-STREAM-P', x => io.direction(x, 'input') ? t : nil);
  property('OUTPUT-STREAM-P', x => io.direction(x, 'output') ? t : nil);
  property('INTERACTIVE-STREAM-P', x => io.interactive(x) ? t : nil);
  property('STREAM-ELEMENT-TYPE', x => io.element(x));
  property('STREAM-EXTERNAL-FORMAT', x => io.external(x));
  methods.builtin(w.cl('CLOSE'), [any], args => {
    io.close(args[0], (options(w, args, 1, 'ABORT')('ABORT') ?? nil) !== nil);
    return [t];
  }, { keys: [w.keyword('ABORT')] });

  one('MAKE-SYNONYM-STREAM', 1, ([x]) => io.synonym(x));
  one('SYNONYM-STREAM-SYMBOL', 1, ([x]) => io.parts(x, 'synonym')[0]);
  for (const kind of ['two-way', 'echo'] as const) {
    const name = kind.toUpperCase() + '-STREAM';
    one('MAKE-' + name, 2, ([input, output]) => io.pair(kind, input, output));
    one(name + '-INPUT-STREAM', 1, ([x]) => io.parts(x, kind)[0]);
    one(name + '-OUTPUT-STREAM', 1, ([x]) => io.parts(x, kind)[1]);
  }
  for (const kind of ['broadcast', 'concatenated'] as const) {
    const name = kind.toUpperCase() + '-STREAM';
    one('MAKE-' + name, [0], args => io.group(kind, args));
    one(name + '-STREAMS', 1, ([x]) => list(h, io.parts(x, kind)));
  }
  one('MAKE-STRING-INPUT-STREAM', [1, 3], ([s, first, last]) => {
    const { start, end } = range(w, sequence(w, string(s)), first, last);
    return io.inputString(s, start, end);
  });
  one('MAKE-STRING-OUTPUT-STREAM', [0], args => {
    const type = options(w, args, 0, 'ELEMENT-TYPE')('ELEMENT-TYPE');
    const element = type === undefined ? 'CHARACTER' : w.types.arrayElement(type);
    if (element !== 'CHARACTER' && element !== 'NIL') fault('expected a character element type', 'ERROR');
    return io.outputString(element);
  });
  one('CTK:APPEND-STRING-STREAM', [1], args => {
    options(w, args, 1, 'ELEMENT-TYPE');
    return io.appendString(args[0]);
  });
  one('CTK:INPUT-STRING-STREAM', [1], args => {
    const get = options(w, args, 1, 'START', 'END');
    const { start, end } = range(w, sequence(w, string(args[0])), get('START'), get('END'));
    return io.inputString(args[0], start, end);
  });
  one('CTK:INPUT-INDEX', 1, ([s]) => number(io.position(s)));
  one('GET-OUTPUT-STREAM-STRING', 1, ([s]) => io.drainString(s));

  for (const name of ['READ-CHAR', 'READ-CHAR-NO-HANG']) {
    one(name, [0, 4], ([designator, error, fallback]) => {
      const stream = io.input(designator);
      const item = name === 'READ-CHAR' ? io.take(stream) : io.poll(stream);
      if (item === null) return nil;
      return item === undefined ? eof(stream, error, fallback) : h.character(item);
    });
  }
  one('UNREAD-CHAR', [1, 2], ([c, input]) => { io.unread(io.input(input), char(c)); return nil; });
  one('READ-BYTE', [1, 3], ([stream, error, fallback]) => {
    const item = io.readElement(stream, true);
    return item === undefined ? eof(stream, error, fallback) : word(item);
  });
  one('PEEK-CHAR', [0, 5], ([type = nil, designator, error, fallback]) => {
    const stream = io.input(designator);
    const match = type !== t && type !== nil ? char(type) : undefined;
    const table = type === t ? w.readtables.current(name => m.value(name)) : undefined;
    for (;;) {
      const c = io.peek(stream);
      if (c === undefined) return eof(stream, error, fallback);
      if (match !== undefined ? c === match : table?.kind(c) !== 'space') return h.character(c);
      io.take(stream);
    }
  });
  define('READ-LINE', [0, 4], ([designator, error, fallback]) => {
    const stream = io.input(designator);
    const { line, partial } = io.line(stream);
    return [line === undefined ? eof(stream, error, fallback) : h.string(line), partial ? t : nil];
  });
  test('LISTEN', [0, 1], ([s]) => io.available(io.input(s)));
  one('CLEAR-INPUT', [0, 1], ([s]) => { io.clearInput(io.input(s)); return nil; });

  one('WRITE-CHAR', [1, 2], ([x, output]) => { io.write(io.output(output), char(x)); return x; });
  one('WRITE-BYTE', 2, ([x, stream]) => { io.send(stream, integerValue(w, x)); return x; });
  one('TERPRI', [0, 1], ([output]) => {
    const stream = io.output(output);
    if (io.directGray(stream)) io.gray.call(stream, 'TERPRI');
    else io.write(stream, '\n');
    return nil;
  });
  test('FRESH-LINE', [0, 1], ([output]) => io.freshLine(io.output(output)));
  for (const name of ['FINISH-OUTPUT', 'FORCE-OUTPUT', 'CLEAR-OUTPUT']) {
    one(name, [0, 1], ([output]) => {
      io.finish(io.output(output), name);
      return nil;
    });
  }
  for (const name of ['WRITE-STRING', 'WRITE-LINE']) {
    one(name, [1], args => {
      const [s, dest] = args;
      const get = options(w, args, Math.min(2, args.length), 'START', 'END');
      const { start, end } = range(w, sequence(w, string(s)), get('START'), get('END'));
      const stream = io.output(dest);
      if (io.directGray(stream)) {
        io.gray.call(stream, 'WRITE-STRING', s, number(start), number(end));
        if (name === 'WRITE-LINE') io.gray.call(stream, 'TERPRI');
      } else io.write(stream, text(h, s, start, end) + (name === 'WRITE-LINE' ? '\n' : ''));
      return s;
    });
  }
  for (const name of ['WRITE-SEQUENCE', 'READ-SEQUENCE']) {
    one(name, [2], args => h.scope(keep => {
      const [x, stream] = args;
      const get = options(w, args, 2, 'START', 'END');
      const seq = sequence(w, x, keep), { start, end } = range(w, seq, get('START'), get('END'));
      io.require(stream, name === 'READ-SEQUENCE' ? 'input' : 'output');
      if (io.directGray(stream)) {
        const result = io.gray.call(stream, name, x, number(start), number(end));
        return name === 'READ-SEQUENCE' ? result : x;
      }
      if (name === 'READ-SEQUENCE') {
        let i = start;
        for (; i < end; i++) {
          const item = io.readElement(stream);
          if (item === undefined) break;
          seq.write(i, word(item));
        }
        return number(i);
      }
      for (let i = start; i < end; i++) {
        const value = seq.read(i);
        io.send(stream, h.kind(value) === 'character' ? char(value) : integerValue(w, value));
      }
      return x;
    }));
  }

  one('FILE-POSITION', [1, 2], ([s, position]) => {
    if (position === undefined) return number(io.position(s, true));
    const target = position === w.keyword('START') ? 0 : position === w.keyword('END') ? 'end'
      : Number(integerValue(w, position));
    return io.seek(s, target) ? t : nil;
  });
  one('FILE-LENGTH', 1, ([s]) => number(io.length(s)));
  one('FILE-STRING-LENGTH', 2, ([s, x]) =>
    number(io.stringSize(s, h.kind(x) === 'character' ? char(x) : text(h, string(x)))));

  for (const name of ['YES-OR-NO-P', 'Y-OR-N-P']) {
    test(name, [0], args => {
      const stream = m.value(w.cl('*QUERY-IO*'));
      if (args.length) m.call(w.cl('FORMAT'), [stream, ...args]);
      const brief = name === 'Y-OR-N-P';
      for (;;) {
        io.finish(stream);
        const { line } = io.line(stream);
        if (line === undefined) fault('end of query input', 'END-OF-FILE', { STREAM: stream });
        const answer = line.trim().toUpperCase();
        if (brief ? answer.startsWith('Y') : answer === 'YES') return true;
        if (brief ? answer.startsWith('N') : answer === 'NO') return false;
        io.write(stream, brief ? 'Please answer y or n. ' : 'Please answer yes or no. ');
      }
    });
  }
}
