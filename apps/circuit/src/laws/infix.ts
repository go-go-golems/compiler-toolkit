// infix.ts — a law in the notation of a formula:
//
//   device J "JFET" (drain, source, gate) {
//     param Vp "pinch-off voltage"
//     half(v) = pos(v - Vp)^2       # a function
//     on = half(V(gate, source))    # a value
//     I(drain, source) = …          # a current
//     trials (0, 0), (-0.7, -5)
//     steps junction
//   }
//
//   expr    = "if" expr "then" expr "else" expr
//           | sum [ ( "<" | "<=" ) sum ]
//   sum     = product { ( "+" | "-" ) product }
//   product = unary { ( "*" | "/" ) unary }
//   unary   = "-" unary | power
//   power   = atom [ "^" unary ]
//   atom    = NUMBER | NAME [ "(" expr { "," expr } ")" ]
//           | "(" expr ")"
//
// The end of a line means nothing. Only an operator can continue a
// whole expression, and every item starts with a name.

import { NAME, NUMBER, fail, number, shown, tokens } from './law.ts';
import type { At, Draft, Expr, Token } from './law.ts';

const TOKENS =
  /\s+|#.*|("[^"\n]*"|[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|<=|[-+*/^<=(){},])/y;

const call = (at: At, f: string, ...args: Expr[]): Expr => ({
  is: 'call', f, args, at,
});

class Parser {
  declare tokens: Token[];
  at = 0;
  constructor(text: string) {
    this.tokens = tokens(text, TOKENS);
  }
  get next(): Token {
    return this.tokens[this.at];
  }
  take(text: string): Token | null {
    return this.next.text === text ? this.tokens[this.at++] : null;
  }
  need(text: string): Token {
    return this.take(text) ?? this.expected(`\`${text}\``);
  }
  expected(what: string): never {
    return fail(this.next.at, `expected ${what}, found ${shown(this.next)}`);
  }
  name(what = 'a name'): Token {
    return NAME.test(this.next.text)
      ? this.tokens[this.at++]
      : this.expected(what);
  }
  text(what: string): string {
    return this.next.text[0] === '"'
      ? this.tokens[this.at++].text.slice(1, -1)
      : this.expected(what);
  }
  /** one or more, in parentheses */
  list<T>(read: () => T): T[] {
    this.need('(');
    const out = [read()];
    while (this.take(',')) out.push(read());
    this.need(')');
    return out;
  }

  expr(): Expr {
    const at = this.take('if')?.at;
    if (at) {
      const test = this.expr();
      this.need('then');
      const yes = this.expr();
      this.need('else');
      return call(at, 'if', test, yes, this.expr());
    }
    const left = this.sum();
    const op = this.take('<') ?? this.take('<=');
    return op ? call(op.at, op.text, left, this.sum()) : left;
  }
  sum(): Expr {
    return this.chain(['+', '-'], () => this.product());
  }
  product(): Expr {
    return this.chain(['*', '/'], () => this.unary());
  }
  chain(ops: string[], read: () => Expr): Expr {
    let left = read();
    while (ops.includes(this.next.text)) {
      const op = this.tokens[this.at++];
      left = call(op.at, op.text, left, read());
    }
    return left;
  }
  unary(): Expr {
    const minus = this.take('-');
    if (minus) return call(minus.at, '-', this.unary());
    const base = this.atom();
    const power = this.take('^');
    return power ? call(power.at, '^', base, this.unary()) : base;
  }
  atom(): Expr {
    const t = this.next;
    if (this.take('(')) {
      const e = this.expr();
      this.need(')');
      return e;
    }
    if (NUMBER.test(t.text)) {
      this.at++;
      return { is: 'number', value: number(t), at: t.at };
    }
    const { text, at } = this.name('a value');
    return this.next.text === '('
      ? call(at, text, ...this.list(() => this.expr()))
      : { is: 'name', name: text, at };
  }

  /** a number of a trial setting, with its sign */
  volts(): number {
    const sign = this.take('-') ? -1 : 1;
    if (!NUMBER.test(this.next.text)) this.expected('a number');
    return sign * number(this.tokens[this.at++]);
  }

  device(): Draft {
    this.need('device');
    const { text: kind, at } = this.name();
    const title = this.text('what it is, in quotes');
    const endsAt = this.next.at;
    const ends = this.list(() => this.name().text) as Draft['ends'];
    const law: Draft = {
      kind, title, ends, endsAt, at,
      params: [], items: [], trials: [], steps: null,
    };
    this.need('{');
    while (!this.take('}')) this.item(law);
    return law;
  }
  item(law: Draft): void {
    if (this.take('param')) {
      const { text: name, at } = this.name();
      const what = this.text('what it is, in quotes');
      law.params.push({ name, what, at });
      return;
    }
    if (this.take('trials')) {
      do {
        const { at } = this.next;
        const pair = this.list(() => this.volts());
        if (pair.length !== 2) fail(at, 'a trial has two voltages');
        law.trials.push(pair as [number, number]);
      } while (this.take(','));
      return;
    }
    if (this.take('steps')) {
      const { text: name, at } = this.name();
      law.steps = { name, at };
      return;
    }
    const { text: name, at } = this.name('an item or `}`');
    const args =
      this.next.text === '('
        ? this.list(() => this.name().text)
        : null;
    this.need('=');
    const value = this.expr();
    if (!args) law.items.push({ is: 'value', name, value, at });
    else if (name === 'I') {
      if (args.length !== 2) fail(at, 'a current flows between two ends');
      const [from, to] = args;
      law.items.push({ is: 'current', from, to, value, at });
    } else law.items.push({ is: 'function', name, args, value, at });
  }
}

export function infix(text: string): Draft[] {
  const p = new Parser(text);
  const out = [p.device()];
  while (p.next.text) out.push(p.device());
  return out;
}
