import { textForm } from './text-forms.ts';
import { listRoutine, selector } from './lists.ts';
import { Atoms } from './atoms.ts';
import { fail, list, read, symbol } from './read.ts';
import type { Datum } from './read.ts';
import type { Definition, Form, Scalar, Source, Tag } from './forms.ts';

const one = (x: Scalar): Form => ['values', x];

function sequence(forms: Form[], empty: Form): Form {
  return forms.length ? forms.reduceRight((rest, f) => ['progn', f, rest]) : empty;
}

/** Names with # cannot be spelled by the source reader. Every temporary has a unique identity. */
export function resolve(text: string, file: string, entry: string) {
  const atoms = new Atoms();
  const specials: Record<string, bigint> = Object.create(null);
  const functions: Definition[] = [];
  const library = new Map<string, Definition>();
  const routine = (op: Parameters<typeof listRoutine>[0]) => {
    if (!library.has(op)) library.set(op, listRoutine(op));
    return library.get(op)!.name;
  };
  const blocks = new Map<string, Tag>();
  const empty = one(atoms.nil);
  let id = 0;

  function variable(d: Datum): string {
    const name = symbol(d);
    if (atoms.constant(name)) fail(d, 'expected a variable');
    return name;
  }

  function bind(names: string[], producer: Form, body: Form): Form {
    return ['bind', names, producer, body, atoms.nil];
  }

  // Save a primary before evaluating the next form. Even a variable reference
  // needs this if a later operand assigns to the same binding.
  function primary(form: Form, use: (x: Scalar) => Form): Form {
    if (form[0] === 'values' && form.length === 2 && typeof form[1] === 'bigint') return use(form[1]);
    const name = '#' + id++;
    return bind([name], form, use(name));
  }

  function operands(args: Datum[], use: (xs: Scalar[]) => Form): Form {
    const values: Scalar[] = [];
    const step = (i: number): Form => i === args.length ? use(values) :
      primary(expr(args[i]), x => { values.push(x); return step(i + 1); });
    return step(0);
  }

  function block(name: string, forms: Datum[]): Form {
    const previous = blocks.get(name);
    const current: Tag = `:block:${id++}`;
    blocks.set(name, current);
    const result = body(forms);
    if (previous) blocks.set(name, previous);
    else blocks.delete(name);
    return ['catch', current, result];
  }

  function body(forms: Datum[]): Form {
    return sequence(forms.map(expr), empty);
  }

  function test(condition: Datum, yes: Form, no: Form): Form {
    return primary(expr(condition), x => ['if', ['=', x, atoms.nil], no, yes]);
  }

  function binding(d: Datum): [string, Form] {
    if (typeof d.value === 'string') return [variable(d), empty];
    const xs = list(d);
    if (!xs.length || xs.length > 2) fail(d, 'expected a binding');
    return [variable(xs[0]), xs.length === 2 ? expr(xs[1]) : empty];
  }

  function expr(d: Datum): Form {
    if (typeof d.value === 'string' && !atoms.constant(d.value)) return one(d.value);
    if (!Array.isArray(d.value) || !d.value.length) return one(atoms.literal(d));
    const [head, ...args] = d.value;
    const op = symbol(head);
    const [a, b, c] = args;
    const arity = (min: number, max = min) => {
      if (args.length < min || args.length > max) fail(d, 'wrong argument count for ' + op);
    };
    const text = textForm(op, d, args, arity, operands, primary);
    if (text) return text;
    const path = selector(op);
    if (path) {
      arity(1);
      return [...path].reduce<Form>((input, step) =>
        primary(input, x => [step === 'A' ? 'car' : 'cdr', x]), expr(a));
    }
    switch (op) {
      case 'MULTIPLE-VALUE-LIST':
        arity(1);
        return ['multiple-value-list', expr(a)];
      case 'PUSH':
        arity(2);
        return primary(expr(a), item => primary(['cons', item, variable(b)], x => ['setq', variable(b), x]));
      case 'POP': {
        arity(1);
        const name = variable(a);
        return primary(['car', name], head => primary(['cdr', name], tail =>
          ['progn', ['setq', name, tail], one(head)]));
      }
      case 'CONS':
        arity(2);
        return operands(args, ([x, y]) => ['cons', x, y]);
      case 'LIST':
      case 'LIST*':
      case 'APPEND':
        if (op === 'LIST*') arity(1, Infinity);
        return operands(args, xs => {
          const tail = op === 'LIST' || !xs.length ? atoms.nil : xs.pop()!;
          return xs.reduceRight<Form>((rest, x) => primary(rest, y => op === 'APPEND'
            ? ['call', routine('APPEND'), x, y] : ['cons', x, y]), one(tail));
        });
      case 'EQUAL':
      case 'TREE-EQUAL':
      case 'EQUALP':
        arity(2);
        return operands(args, ([x, y]) => ['call', routine(op), x, y]);
      case 'COPY-SEQ':
      case 'SUBSEQ':
        arity(op === 'COPY-SEQ' ? 1 : 2, op === 'COPY-SEQ' ? 1 : 3);
        return operands(args, ([x, start = 0n, end = atoms.nil]) => primary(['text', 'STRINGP', x], flag =>
          ['if', ['=', flag, atoms.nil], ['call', routine('SUBSEQ'), x, start, end], ['text', 'SUBSEQ', x, start, end]]));
      case 'COPY-LIST':
      case 'REVERSE':
      case 'LENGTH':
        arity(1);
        return primary(expr(a), x => op === 'REVERSE' ? ['call', routine(op), x, atoms.nil] :
          ['call', routine(op), x]);
      case 'ATOM':
      case 'LISTP':
      case 'CONSP':
        arity(1);
        return primary(expr(a), x => {
          const pair: Form = ['consp', x];
          if (op === 'LISTP') return ['if', ['=', x, atoms.nil], one(atoms.t), pair];
          if (op === 'ATOM') return primary(pair, yes => ['if', ['=', yes, atoms.nil], one(atoms.t), empty]);
          return pair;
        });
      case 'INTEGERP':
      case 'NUMBERP':
      case 'SYMBOLP':
        arity(1);
        return primary(expr(a), x => [op === 'SYMBOLP' ? 'symbolp' : 'integerp', x]);
      case 'QUOTE': arity(1); return one(atoms.literal(a, true));
      case 'VALUES': return operands(args, xs => ['values', ...xs]);
      case 'PROGN': return body(args);
      case 'PROG1':
      case 'PROG2': {
        const i = op === 'PROG1' ? 0 : 1;
        arity(i + 1, Infinity);
        const saved = primary(expr(args[i]), x => ['progn', body(args.slice(i + 1)), one(x)]);
        return i ? ['progn', expr(a), saved] : saved;
      }
      case 'MULTIPLE-VALUE-PROG1':
      case 'UNWIND-PROTECT':
        arity(1, Infinity);
        return [op === 'UNWIND-PROTECT' ? 'unwind-protect' : 'multiple-value-prog1', expr(a), body(args.slice(1))];
      case 'MULTIPLE-VALUE-BIND':
        arity(2, Infinity);
        return bind(list(a).map(variable), expr(b), body(args.slice(2)));
      case 'LET':
      case 'LET*': {
        arity(1, Infinity);
        const bindings = list(a).map(binding);
        const result = body(args.slice(1));
        if (op === 'LET*') return bindings.reduceRight<Form>((tail, [name, init]) => bind([name], init, tail), result);
        const names = bindings.map(([name]) => name);
        const initialize = (i: number, values: Scalar[]): Form =>
          i === bindings.length ? bind(names, ['values', ...values], result) :
          primary(bindings[i][1], x => initialize(i + 1, [...values, x]));
        return initialize(0, []);
      }
      case 'SETQ':
      case 'SETF': {
        if (args.length % 2) fail(d, 'expected variable and value pairs');
        const forms: Form[] = [];
        for (let i = 0; i < args.length; i += 2) {
          const place = args[i].value;
          if (op === 'SETF' && Array.isArray(place) && place.length === 3 &&
              (place[0].value === 'CHAR' || place[0].value === 'SCHAR'))
            forms.push(operands([place[1], place[2], args[i + 1]], xs => ['text', 'SET-CHAR', ...xs]));
          else forms.push(primary(expr(args[i + 1]), x => ['setq', variable(args[i]), x]));
        }
        return sequence(forms, empty);
      }
      case 'INCF':
      case 'DECF': {
        arity(1, 2);
        const name = variable(a);
        return primary(b ? expr(b) : one(atoms.integer(1n)), x => ['setq', name, [op === 'INCF' ? '+' : '-', name, x]]);
      }
      case '+':
      case '-':
        if (op === '-') arity(1, Infinity);
        return operands(args, xs => {
          if (op === '+' && !xs.length) return one(0n);
          if (op === '-' && xs.length === 1) return one(['-', 0n, xs[0]]);
          return one(xs.slice(1).reduce<Scalar>((left, right) => [op, left, right], xs[0]));
        });
      case '1+':
      case '1-':
        arity(1);
        return primary(expr(a), x => one([op === '1+' ? '+' : '-', x, atoms.integer(1n)]));
      case 'EQ':
      case 'EQL':
      case '=':
        arity(2);
        return operands(args, ([x, y]) => ['if', ['=', x, y], one(atoms.t), empty]);
      case 'NOT':
      case 'ENDP':
      case 'NULL':
        arity(1);
        return test(a, empty, one(atoms.t));
      case 'IF':
        arity(2, 3);
        return test(a, expr(b), c ? expr(c) : empty);
      case 'WHEN':
      case 'UNLESS': {
        arity(1, Infinity);
        const result = body(args.slice(1));
        return op === 'WHEN' ? test(a, result, empty) : test(a, empty, result);
      }
      case 'AND':
      case 'OR': {
        if (!args.length) return op === 'AND' ? one(atoms.t) : empty;
        return args.map(expr).reduceRight((tail, first) => primary(first, x =>
          op === 'AND' ? ['if', ['=', x, atoms.nil], empty, tail] : ['if', ['=', x, atoms.nil], tail, one(x)]));
      }
      case 'COND':
        return args.reduceRight<Form>((tail, clause) => {
          const [condition, ...then] = list(clause);
          if (!condition) fail(clause, 'empty COND clause');
          return primary(expr(condition), x => ['if', ['=', x, atoms.nil], tail, then.length ? body(then) : one(x)]);
        }, empty);
      case 'CATCH':
      case 'THROW': {
        arity(op === 'THROW' ? 2 : 1, op === 'THROW' ? 2 : Infinity);
        const word = atoms.literal(a);
        if ((word & 3n) !== 1n) fail(a, 'expected a literal symbol tag');
        const tag: Tag = `:catch:${word}`;
        return op === 'CATCH' ? ['catch', tag, body(args.slice(1))] : ['throw', tag, expr(b)];
      }
      case 'BLOCK':
        arity(1, Infinity);
        return block(symbol(a), args.slice(1));
      case 'RETURN':
      case 'RETURN-FROM': {
        const i = op === 'RETURN' ? 0 : 1;
        arity(i, i + 1);
        const name = i ? symbol(a) : 'NIL';
        const tag = blocks.get(name);
        if (!tag) fail(d, 'no lexical block ' + name);
        return ['throw', tag, args[i] ? expr(args[i]) : empty];
      }
      default: return operands(args, xs => ['call', op, ...xs]);
    }
  }

  const forms = read(text, file);
  for (const [i, form] of forms.entries()) {
    const xs = Array.isArray(form.value) ? form.value : [];
    if (xs[0]?.value === 'DEFPARAMETER') {
      if (xs.length !== 3) fail(form, 'expected a name and literal');
      specials[variable(xs[1])] = atoms.literal(xs[2]);
    } else if (xs[0]?.value === 'DEFUN') {
      if (xs.length < 3) fail(form, 'expected function name and parameters');
      const name = symbol(xs[1]);
      functions.push({ name, params: list(xs[2]).map(variable), body: block(name, xs.slice(3)) });
    } else {
      if (i !== forms.length - 1) fail(form, 'expected a definition');
      entry = '#ENTRY';
      functions.push({ name: entry, params: [], body: expr(form) });
    }
  }
  functions.push(...library.values());
  return { source: { functions, specials, entry } satisfies Source, atoms };
}
