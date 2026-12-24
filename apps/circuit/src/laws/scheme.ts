// scheme.ts — the same laws as lists:
//
//   (device J "JFET" (drain source gate)
//     (param Vp "pinch-off voltage")
//     (define (half v) (expt (pos (- v Vp)) 2))   ; a function
//     (define on (half (V gate source)))          ; a value
//     (current drain source …)
//     (trials (0 0) (-0.7 -5))
//     (steps junction))
//
// +, -, * and / take any number of arguments and work from the
// left, so (- a b c) is a - b - c. Names are those of the infix
// syntax, so that every law can be written in both.

import { NAME, NUMBER, fail, number, shown, tokens } from './law.ts';
import type { At, Draft, Expr, Token } from './law.ts';

const TOKENS = /\s+|;.*|("[^"\n]*"|[()]|[^\s()";]+)/y;

type Form = Token | { list: Form[]; at: At };

function read(text: string): Form[] {
  const ts = tokens(text, TOKENS);
  let i = 0;
  const form = (): Form => {
    const t = ts[i++];
    if (!t.text) return fail(t.at, 'a list is not closed');
    if (t.text === ')') return fail(t.at, '`)` closes nothing');
    if (t.text !== '(') return t;
    const list: Form[] = [];
    while (ts[i].text !== ')') {
      if (!ts[i].text) fail(t.at, 'this list is not closed');
      list.push(form());
    }
    i++;
    return { list, at: t.at };
  };
  const out: Form[] = [];
  while (ts[i].text) out.push(form());
  return out;
}

const listOf = (f: Form, what: string): Form[] =>
  'list' in f
    ? f.list
    : fail(f.at, `expected ${what}, found ${shown(f)}`);

const word = (f: Form | undefined, at: At, what: string): Token =>
  f && 'text' in f && NAME.test(f.text)
    ? f
    : fail(f?.at ?? at, `expected ${what}`);

const quoted = (f: Form | undefined, at: At): string =>
  f && 'text' in f && f.text[0] === '"'
    ? f.text.slice(1, -1)
    : fail(f?.at ?? at, 'expected what it is, in quotes');

/** a number with a sign: the sign stays apart, as in infix text */
const signed = (t: Token): [minus: boolean, value: number] | null => {
  const minus = t.text[0] === '-';
  const text = minus ? t.text.slice(1) : t.text;
  return NUMBER.test(text)
    ? [minus, number({ text, at: t.at })]
    : null;
};

const CHAIN = new Set(['+', '-', '*', '/']);

function expr(f: Form): Expr {
  const { at } = f;
  if ('text' in f) {
    const n = signed(f);
    if (n) {
      const value: Expr = { is: 'number', value: n[1], at };
      return n[0] ? { is: 'call', f: '-', args: [value], at } : value;
    }
    return NAME.test(f.text)
      ? { is: 'name', name: f.text, at }
      : fail(at, `expected a value, found ${shown(f)}`);
  }
  const [head, ...rest] = f.list;
  if (!head || 'list' in head)
    return fail(at, 'a list starts with what to do');
  const args = rest.map(expr);
  const name = head.text === 'expt' ? '^' : head.text;
  const to = head.at;
  if (!CHAIN.has(name)) {
    if (name === '^' && head.text === '^')
      fail(to, 'a power is written (expt x n)');
    if (!args.length) fail(at, `\`${name}\` needs an argument`);
    return { is: 'call', f: name, args, at: to };
  }
  if (args.length < (name === '-' ? 1 : 2))
    fail(to, `\`${name}\` needs more arguments`);
  if (args.length === 1) return { is: 'call', f: name, args, at: to };
  return args.reduce((left, right) => ({
    is: 'call', f: name, args: [left, right], at: to,
  }));
}

/** the only expression of a definition */
const body = (rest: Form[], at: At): Expr =>
  rest.length === 1
    ? expr(rest[0])
    : fail(rest[1]?.at ?? at, 'expected one expression');

function item(law: Draft, f: Form): void {
  const [head, ...rest] = listOf(f, 'an item');
  const { at } = f;
  const what = word(head, at, 'an item').text;
  switch (what) {
    case 'param': {
      const t = word(rest[0], at, 'a name');
      law.params.push({
        name: t.text, what: quoted(rest[1], at), at: t.at,
      });
      if (rest[2]) fail(rest[2].at, 'a parameter ends here');
      return;
    }
    case 'define': {
      const [to, ...value] = rest;
      if (to && 'list' in to) {
        const [name, ...args] = to.list.map((x) =>
          word(x, to.at, 'a name')
        );
        if (!args.length) fail(to.at, 'a function has an argument');
        law.items.push({
          is: 'function', name: name.text,
          args: args.map((x) => x.text),
          value: body(value, at), at: name.at,
        });
        return;
      }
      const name = word(to, at, 'a name');
      law.items.push({
        is: 'value', name: name.text, value: body(value, at),
        at: name.at,
      });
      return;
    }
    case 'current': {
      const [from, to, ...value] = rest;
      law.items.push({
        is: 'current',
        from: word(from, at, 'an end').text,
        to: word(to, at, 'an end').text,
        value: body(value, at), at: head.at,
      });
      return;
    }
    case 'trials':
      for (const pair of rest) {
        const xs = listOf(pair, 'two voltages').map((x) => {
          const n = 'text' in x ? signed(x) : null;
          return n ? (n[0] ? -n[1] : n[1]) : fail(x.at, 'expected a number');
        });
        if (xs.length !== 2) fail(pair.at, 'a trial has two voltages');
        law.trials.push(xs as [number, number]);
      }
      if (!rest.length) fail(at, 'expected a trial');
      return;
    case 'steps': {
      const t = word(rest[0], at, 'a name');
      law.steps = { name: t.text, at: t.at };
      return;
    }
    default:
      fail(head.at, `there is no item \`${what}\``);
  }
}

export function scheme(text: string): Draft[] {
  return read(text).map((f) => {
    const [head, name, title, ends, ...items] = listOf(f, 'a device');
    if (word(head, f.at, 'a device').text !== 'device')
      fail(head.at, `expected \`device\`, found ${shown(head as Token)}`);
    const { text: kind, at } = word(name, f.at, 'a name');
    const what = quoted(title, f.at);
    if (!ends) fail(f.at, 'expected its three ends');
    const law: Draft = {
      kind, title: what, at, endsAt: ends.at,
      ends: listOf(ends, 'its three ends').map(
        (x) => word(x, ends.at, 'an end').text
      ) as Draft['ends'],
      params: [], items: [], trials: [], steps: null,
    };
    for (const x of items) item(law, x);
    return law;
  });
}
