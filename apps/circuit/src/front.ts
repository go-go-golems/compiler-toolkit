// front.ts — audio kernels in JavaScript. A kernel is an ordinary
// function whose body starts with 'use kernel'; its file stays a
// JavaScript file, and running it as one gives the same samples.
// The compiler accepts a subset it can turn into dataflow:
//
//   // a control: read by the kernel, moved from outside
//   let cutoff = 800;   // @knob 20 .. 20000
//   // assigned in the kernel, so it is state: it keeps its value
//   // from sample to sample. A short array can be state too
//   let v = 0;
//   const z = [0, 0, 0, 0];
//   // a constant: folded
//   const R = 1e4;
//   // a helper: inlined
//   function soft(x) { 'use kernel'; … }
//   // the last kernel is the one that is compiled: one call per
//   // sample
//   function tick(x) { 'use kernel'; … return y; }
//
// `if` becomes a choice between values, `for` with constant bounds
// is unrolled. Nothing says which lines need to run for every
// sample: levels.ts finds that out.

import { parse } from 'acorn';
import { NAME, ORIGINS, evalOp, isBool } from './ir.ts';
import type { V } from './ir.ts';
import { buildKernel } from './kernel.ts';
import type { Kernel, Knob, Shape } from './kernel.ts';

type Node = any;
export class KernelError extends Error {
  declare line: number;
  declare col: number;
  constructor(n: Node, message: string) {
    super(message);
    this.line = n?.loc?.start.line ?? 1;
    this.col = (n?.loc?.start.column ?? 0) + 1;
  }
}

const fail = (n: Node, m: string): never => {
  throw new KernelError(n, m);
};

const isKernel = (n: Node): boolean =>
  n.type === 'FunctionDeclaration'
  && n.body.body[0]?.directive === 'use kernel';

const MAX = 6000;

type Cell =
  { v: V; mutable: boolean } | { list: V[]; mutable: boolean };
type Binding =
  | { kind: 'number'; value: number }
  | { kind: 'numbers'; value: number[] }
  | { kind: 'knob'; knob: Knob }
  | { kind: 'state'; at: number; size: number; list: boolean }
  | { kind: 'kernel'; node: Node }
  | { kind: 'other'; why: string };

/** a number made of literals, for top-level constants */
function constant(
  n: Node,
  env: Map<string, Binding>
): number | null {
  if (!n) return null;
  if (n.type === 'Literal' && typeof n.value === 'number')
    return n.value;
  if (n.type === 'Identifier') {
    const b = env.get(n.name);
    return b?.kind === 'number' ? b.value : null;
  }
  if (
    n.type === 'MemberExpression'
    && n.object.name === 'Math'
    && typeof (Math as any)[n.property.name] === 'number'
  )
    return (Math as any)[n.property.name];
  if (n.type === 'UnaryExpression' && n.operator === '-') {
    const a = constant(n.argument, env);
    return a === null ? null : -a;
  }
  if (n.type === 'BinaryExpression') {
    const a = constant(n.left, env);
    const b = constant(n.right, env);
    const f: any = {
      '+': (x: number, y: number) => x + y,
      '-': (x: number, y: number) => x - y,
      '*': (x: number, y: number) => x * y,
      '/': (x: number, y: number) => x / y,
      '**': (x: number, y: number) => x ** y,
    }[n.operator as string];
    return a === null || b === null || !f ? null : f(a, b);
  }
  if (
    n.type === 'CallExpression'
    && n.callee.type === 'MemberExpression'
    && n.callee.object.name === 'Math'
  ) {
    const a = n.arguments.map((x: Node) => constant(x, env));
    return a.includes(null)
      ? null
      : (Math as any)[n.callee.property.name](...a);
  }
  return null;
}

/** names a kernel assigns, directly or by element */
function assigned(n: Node, out = new Set<string>()): Set<string> {
  if (!n || typeof n !== 'object') return out;
  if (Array.isArray(n)) {
    n.forEach((x) => assigned(x, out));
    return out;
  }
  if (
    n.type === 'AssignmentExpression'
    || n.type === 'UpdateExpression'
  ) {
    const t = n.left ?? n.argument;
    const id = t.type === 'MemberExpression' ? t.object : t;
    if (id.type === 'Identifier') out.add(id.name);
  }
  for (const k in n)
    if (k !== 'loc' && k !== 'type') assigned(n[k], out);
  return out;
}

export interface JSKernel extends Kernel {
  source: string;
  line: Map<V, number>;
}

export function kernelFrom(source: string): JSKernel {
  const comments: { text: string; line: number }[] = [];
  let ast: Node;
  try {
    ast = parse(source, {
      ecmaVersion: 2022, sourceType: 'module', locations: true,
      onComment: (_b, text, _s, _e, a) => {
        comments.push({ text, line: a!.line });
      },
    });
  } catch (e: any) {
    throw new KernelError(
      {
        loc: {
          start: {
            line: e.loc?.line ?? 1,
            column: e.loc?.column ?? 0,
          },
        },
      },
      String(e.message).replace(/ \(\d+:\d+\)$/, '')
    );
  }
  const body = ast.body.map((n: Node) =>
    n.type.startsWith('Export') && n.declaration ? n.declaration : n
  );
  const kernels = body.filter(isKernel) as Node[];
  if (!kernels.length)
    fail(
      ast,
      "no kernel: start a function's body with 'use kernel'"
    );
  const main = kernels[kernels.length - 1];
  const writes = new Set(
    kernels.flatMap((k) => [...assigned(k.body)])
  );
  const env = new Map<string, Binding>();
  const shape: Shape = {
    kind: 'time', knobs: [],
    inputs: main.params.map((p: Node) =>
      p.type === 'Identifier'
        ? p.name
        : fail(p, 'a kernel takes plain names')
    ),
    state: [], stateNames: [], guess: [], outputs: [],
  };
  const usesFS = /\bFS\b/.test(source);
  if (usesFS) {
    const knob = {
      key: 'fs', value: 48000, label: 'samples per second',
    };
    shape.knobs.push(knob);
    env.set('FS', { kind: 'knob', knob });
  }
  const kept = (
    names: string[],
    values: number[],
    list: boolean
  ): Binding => {
    const at = shape.state.length;
    shape.state.push(...values);
    shape.stateNames.push(...names);
    return { kind: 'state', at, size: values.length, list };
  };
  for (const n of body) {
    if (isKernel(n)) {
      env.set(n.id.name, { kind: 'kernel', node: n });
      continue;
    }
    if (n.type === 'FunctionDeclaration') {
      env.set(n.id.name, {
        kind: 'other',
        why:
          `\`${n.id.name}\` has no 'use kernel', so it stays `
          + 'JavaScript: a kernel can only call kernels and Math',
      });
      continue;
    }
    if (n.type !== 'VariableDeclaration') continue;
    for (const d of n.declarations) {
      const name = d.id.name;
      const note = comments.find(
        (c) => c.line === d.loc.end.line && /@knob/.test(c.text)
      );
      const v = constant(d.init, env);
      if (note) {
        const r = note.text.match(
          /@knob\s+([-\d.e]+)\s*(?:\.\.|to|,|\s)\s*([-\d.e]+)/
        );
        if (!r || v === null)
          fail(
            d,
            'write a knob as: let name = 0.5;   // @knob 0 .. 1'
          );
        if (writes.has(name))
          fail(
            d,
            `\`${name}\` is a knob: it is moved from outside, and a `
              + 'kernel cannot assign it'
          );
        const knob = {
          key: name,
          value: v!,
          lo: +r![1], hi: +r![2],
          label:
            note.text
              .replace(/.*@knob\s+\S+\s*(\.\.|to|,)?\s*\S+\s*/, '')
              .trim() || name,
        };
        shape.knobs.push(knob);
        env.set(name, { kind: 'knob', knob });
      } else if (v !== null)
        env.set(
          name,
          writes.has(name)
            ? kept([name], [v], false)
            : n.kind === 'const'
              ? { kind: 'number', value: v }
              : {
                  kind: 'other',
                  why:
                    `\`${name}\` is set outside the kernel and read `
                    + 'inside. Say how far it can move: let '
                    + `${name} = ${v};   // @knob lo .. hi`,
                }
        );
      else if (
        d.init?.type === 'ArrayExpression'
        && d.init.elements.every(
          (e: Node) => constant(e, env) !== null
        )
      ) {
        const xs = d.init.elements.map((e: Node) =>
          constant(e, env)!
        );
        env.set(
          name,
          writes.has(name)
            ? kept(
                xs.map((_: number, i: number) => `${name}[${i}]`),
                xs,
                true
              )
            : { kind: 'numbers', value: xs }
        );
      } else
        env.set(name, {
          kind: 'other',
          why: `\`${name}\` is not a number the compiler can know`,
        });
    }
  }
  const lines = new Map<V, number>();
  const k = buildKernel(main.id.name, shape, (b: any) => {
    const B = new Body(b, env, shape, lines);
    const ret = B.call(
      main,
      main.params.map((p: Node) => {
        const v = b.input(p.name);
        NAME.set(v, p.name);
        return v;
      }),
      main
    );
    const out = Array.isArray(ret)
      ? ret
      : ret
        ? [ret]
        : fail(
            main,
            'a kernel returns a number, or a short array of numbers'
          );
    shape.outputs =
      out.length === 1 ? ['out'] : out.map((_, i) => `out${i}`);
    B.state.forEach((v, i) => {
      if (v.args.length && !NAME.get(v))
        NAME.set(v, `${shape.stateNames[i]}′`);
    });
    return { done: null, guess: [], state: B.state, out };
  });
  return Object.assign(k, { source, line: lines });
}

interface Frame {
  /** the conditions around this line, within the function */
  path: V | null;
  /** whether a return has been reached */
  done: V | null;
  ret: (V | V[]) | null;
  /** whether the function was called at all; null: it was */
  called: V | null;
}

class Body {
  declare b: any;
  declare env: Map<string, Binding>;
  declare shape: Shape;
  declare lines: Map<V, number>;
  state: V[] = [];
  knobs = new Map<string, V>();
  depth = 0;
  calls: readonly string[] = [];
  scopes: Map<string, Cell>[] = [];
  frame: Frame = { path: null, done: null, ret: null, called: null };
  built = 0;
  constructor(
    b: any,
    env: Map<string, Binding>,
    shape: Shape,
    lines: Map<V, number>
  ) {
    this.b = b;
    this.env = env;
    this.shape = shape;
    this.lines = lines;
    this.state = shape.state.map((_, i) => {
      const v = b.state(i);
      NAME.set(v, shape.stateNames[i]);
      return v;
    });
  }
  op(n: Node, kind: string, ...a: (V | number)[]): V {
    if (++this.built > MAX)
      fail(n, `more than ${MAX} operations after unrolling`);
    const v = this.b[kind](...a);
    if (n?.loc) {
      const { start, end } = n.loc;
      this.lines.set(v, start.line);
      ORIGINS.set(v, Object.freeze([Object.freeze({
        line: start.line, column: start.column + 1,
        endLine: end.line, endColumn: end.column + 1,
        calls: this.calls,
      })]));
    }
    return v;
  }
  k(n: Node, x: number): V {
    return this.op(n, 'const', x);
  }

  call(f: Node, args: V[], at: Node): V | V[] | null {
    if (this.depth > 12) fail(at, 'kernels cannot call themselves');
    const { scopes, frame } = this;
    const called = this.reached(at);
    this.scopes = [
      new Map(
        f.params.map((p: Node, i: number) => [
          p.name,
          {
            v:
              args[i]
              ?? fail(
                at,
                `\`${f.id.name}\` takes ${f.params.length} values`
              ),
            mutable: true,
          },
        ])
      ),
    ];
    this.frame = { path: null, done: null, ret: null, called };
    const before = this.calls;
    const { line, column } = at.loc.start;
    this.calls = Object.freeze([
      ...before, `${f.id.name}@${line}:${column + 1}`,
    ]);
    this.depth++;
    this.block(f.body.body);
    this.calls = before;
    const ret = this.frame.ret;
    this.scopes = scopes;
    this.frame = frame;
    this.depth--;
    return ret;
  }
  block(body: Node[]): void {
    this.scopes.push(new Map());
    for (const n of body) this.stmt(n);
    this.scopes.pop();
  }
  /** whether this line runs; null: it does */
  reached(n: Node): V | null {
    const { called, path, done } = this.frame;
    const and = (a: V | null, c: V | null) =>
      a && c ? this.op(n, 'and', a, c) : (a ?? c);
    return and(and(called, path), done && this.op(n, 'not', done));
  }
  /** what f gives, under one more condition */
  under<T>(n: Node, c: V, f: () => T): T {
    const { frame } = this;
    const { path } = frame;
    frame.path = path ? this.op(n, 'and', path, c) : c;
    const got = f();
    frame.path = path;
    return got;
  }
  /**
   * what an assignment under a condition leaves: the new value when
   * the path is taken, else the old one. State outlives the call,
   * so for state the call has to happen too
   */
  merge(n: Node, now: V, was: V, state = false): V {
    const { called, path, done } = this.frame;
    let v = now;
    if (done) v = this.op(n, 'select', done, was, v);
    if (path) v = this.op(n, 'select', path, v, was);
    if (state && called) v = this.op(n, 'select', called, v, was);
    return v;
  }
  find(name: string): Cell | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const c = this.scopes[i].get(name);
      if (c) return c;
    }
    return null;
  }
  index(n: Node): number {
    const c = this.fixed(n);
    return c === null
      ? fail(
          n,
          'an index has to be known when compiling, for example a '
            + 'loop counter with constant bounds'
        )
      : c;
  }
  fixed(n: Node): number | null {
    const v = this.expr(n);
    return Array.isArray(v) ? null : this.known(v);
  }
  /** the number behind a value, if it is made of constants */
  known(v: V): number | null {
    if (v.kind === 'const') return v.attrs.value;
    if (!v.args.length) return null;
    const a = v.args.map((x: V) => this.known(x));
    return a.includes(null) ? null : +(evalOp(v, a, null) as number);
  }

  stmt(n: Node): void {
    switch (n.type) {
      case 'EmptyStatement':
        return;
      case 'BlockStatement':
        return this.block(n.body);
      case 'VariableDeclaration':
        for (const d of n.declarations) {
          if (d.id.type !== 'Identifier')
            fail(d, 'declare one plain name at a time');
          if (!d.init)
            fail(
              d,
              `give \`${d.id.name}\` a value where it is declared`
            );
          const v = this.expr(d.init);
          if (Array.isArray(v) && d.init.type === 'Identifier')
            fail(
              d.init,
              `\`${d.id.name}\` would be a second name for `
                + `\`${d.init.name}\`: use that name`
            );
          const cell: Cell = Array.isArray(v)
            ? { list: v.slice(), mutable: true }
            : { v, mutable: n.kind !== 'const' };
          if (!Array.isArray(v) && v.args.length && !NAME.get(v))
            NAME.set(v, d.id.name);
          this.scopes[this.scopes.length - 1].set(d.id.name, cell);
        }
        return;
      case 'ExpressionStatement': {
        if (n.directive) return;
        const e = n.expression;
        if (e.type === 'UpdateExpression')
          return this.assign(
            e,
            e.argument,
            this.op(
              e,
              e.operator === '++' ? 'add' : 'sub',
              this.num(e.argument),
              this.k(e, 1)
            )
          );
        if (e.type === 'AssignmentExpression')
          return this.assign(
            e,
            e.left,
            e.operator === '='
              ? this.num(e.right)
              : this.arith(
                  e,
                  e.operator.slice(0, -1),
                  this.num(e.left),
                  this.num(e.right)
                )
          );
        return fail(e, 'this line computes a value and drops it');
      }
      case 'ReturnStatement': {
        const v = n.argument
          ? this.expr(n.argument)
          : fail(n, 'return a value');
        const f = this.frame;
        const id = n.argument;
        if (
          this.depth > 1
          && Array.isArray(v)
          && id.type === 'Identifier'
          // A global array can be mutated through the returned
          // reference even if no assignment names it directly.
          && !this.find(id.name)
        )
          fail(
            id,
            `\`${id.name}\` is global: return its elements, as in `
              + `[${id.name}[0], …]`
          );
        const always = this.op(n, 'bool', true as any);
        const here = f.path ?? always;
        if (!f.ret) f.ret = v;
        else {
          const was = f.ret;
          const take = (a: V, c: V) =>
            this.op(
              n,
              'select',
              f.done ?? this.op(n, 'not', here),
              c,
              a
            );
          f.ret =
            Array.isArray(v) && Array.isArray(was)
              ? v.map((x, i) => take(x, was[i]))
              : take(v as V, was as V);
        }
        f.done = f.done ? this.op(n, 'or', f.done, here) : here;
        return;
      }
      case 'IfStatement': {
        const c = this.expr(n.test) as V;
        if (Array.isArray(c) || !isBool(c))
          fail(n.test, 'write a comparison here');
        this.under(n, c, () => this.block([n.consequent]));
        if (n.alternate)
          this.under(n, this.op(n, 'not', c), () =>
            this.block([n.alternate])
          );
        return;
      }
      case 'ForStatement': {
        const d = n.init?.declarations?.[0];
        if (!d || n.init.declarations.length > 1)
          fail(
            n,
            'write for (let i = 0; i < N; i++) with a constant N'
          );
        this.scopes.push(new Map());
        let i =
          this.fixed(d.init)
          ?? fail(
            d.init,
            'a loop starts at a number known when compiling'
          );
        let trips = 0;
        const cell = { v: this.k(d, i), mutable: false };
        this.scopes[this.scopes.length - 1].set(d.id.name, cell);
        const step =
          n.update?.type === 'UpdateExpression'
            ? n.update.operator === '++'
              ? 1
              : -1
            : n.update?.type === 'AssignmentExpression'
                && /^[+-]=$/.test(n.update.operator)
              ? (n.update.operator === '+=' ? 1 : -1)
                * (this.fixed(n.update.right) ?? NaN)
              : NaN;
        if (Number.isNaN(step))
          fail(n, 'count with i++, i-- or i += a constant');
        for (;;) {
          const go = this.fixed(n.test);
          if (go === null)
            fail(
              n.test,
              'a loop runs a number of times known when compiling: '
                + 'a sample has a deadline'
            );
          if (!go) break;
          if (++trips > 512) fail(n, 'more than 512 turns');
          this.block([n.body]);
          cell.v = this.k(d, (i += step));
        }
        this.scopes.pop();
        return;
      }
      case 'WhileStatement':
      case 'DoWhileStatement':
        return fail(
          n,
          'a loop runs a number of times known when compiling: a '
            + 'sample has a deadline. Use for with a constant bound'
        );
      default:
        fail(n, `${n.type} is outside what a kernel can use`);
    }
  }
  assign(n: Node, target: Node, v: V): void {
    const el = target.type === 'MemberExpression';
    const id = el ? target.object : target;
    const i = el ? this.index(target.property) : 0;
    if (id.type !== 'Identifier')
      fail(
        target,
        'assign to a name or to an element of a short array'
      );
    const local = this.find(id.name);
    if (local) {
      if (!local.mutable)
        fail(target, `\`${id.name}\` is constant`);
      if ('list' in local) {
        if (!(i in local.list))
          fail(
            target,
            `\`${id.name}\` has ${local.list.length} elements`
          );
        local.list[i] = this.merge(n, v, local.list[i]);
      } else local.v = this.merge(n, v, local.v);
      return;
    }
    const g = this.env.get(id.name);
    if (g?.kind !== 'state')
      return fail(target, `\`${id.name}\` cannot be assigned here`);
    if (i < 0 || i >= g.size)
      fail(target, `\`${id.name}\` has ${g.size} elements`);
    const was = this.state[g.at + i];
    this.state[g.at + i] = this.merge(n, v, was, true);
  }
  num(n: Node): V {
    const v = this.expr(n);
    return Array.isArray(v) || isBool(v)
      ? fail(n, 'a number is needed here')
      : v;
  }
  arith(n: Node, op: string, a: V, c: V): V {
    const kind = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' }[
      op
    ];
    if (kind) return this.op(n, kind, a, c);
    if (op === '%') return this.rem(n, a, c);
    if (op === '**') return this.pow(n, a, c);
    return fail(n, `\`${op}\` is outside what a kernel can use`);
  }
  /**
   * JavaScript's remainder: exact, while a and a / c stay below
   * 2^53. A zero comes without a sign
   */
  rem(n: Node, a: V, c: V): V {
    const op = (kind: string, ...x: V[]) => this.op(n, kind, ...x);
    const k = this.known(c);
    const q = op('trunc', op('div', a, c));
    const p = op('mul', c, q);
    let r = op('sub', a, p);
    // log2 can round to an integer for a neighbour of a power
    // of two. Only an exact power makes multiplication a shift.
    if (k && 2 ** Math.trunc(Math.log2(Math.abs(k))) === Math.abs(k))
      return r;
    if (k === null || !Number.isInteger(k)) {
      // c · q has more digits than p holds. Halves of the factors
      // give the rest (Dekker's product)
      const halves = (x: V) => {
        const t = op('mul', this.k(n, 2 ** 27 + 1), x);
        const high = op('sub', t, op('sub', t, x));
        return [high, op('sub', x, high)];
      };
      const [ch, cl] = halves(c);
      const [qh, ql] = halves(q);
      let e = op('sub', p, op('mul', ch, qh));
      e = op('sub', e, op('mul', cl, qh));
      e = op('sub', e, op('mul', ch, ql));
      // For |a| < |c| the answer is a. Splitting a very large
      // divisor can overflow even though its product with q is 0.
      r = op(
        'select',
        op('eq', q, this.k(n, 0)),
        a,
        op('sub', r, op('sub', op('mul', cl, ql), e))
      );
    }
    // a quotient just below a whole number can be rounded up to it
    const zero = this.k(n, 0);
    const size = op('abs', c);
    return op(
      'select',
      op('lt', a, zero),
      op('select', op('lt', zero, r), op('sub', r, size), r),
      op('select', op('lt', r, zero), op('add', r, size), r)
    );
  }
  /** a to the power of c */
  pow(n: Node, a: V, c: V): V {
    const op = (kind: string, ...x: V[]) => this.op(n, kind, ...x);
    const k = (x: number) => this.k(n, x);
    const e = this.known(c);
    if (e !== null && Number.isInteger(e) && Math.abs(e) <= 64) {
      // whole exponents by multiplying
      let v = e & 1 ? a : null;
      let square = a;
      for (let i = Math.abs(e) >> 1; i; i >>= 1) {
        square = op('mul', square, square);
        if (i & 1) v = v ? op('mul', v, square) : square;
      }
      if (!v) return k(1);
      return e < 0 ? op('div', k(1), v) : v;
    }
    if (e === 0.5) return op('sqrt', a);
    const b = this.known(a);
    if (b !== null && b > 0)
      return op('exp', op('mul', c, op('log', a)));
    // the logarithm knows only the size of the base
    const size = op(
      'exp',
      op('mul', c, op('log', op('abs', a)))
    );
    const pick = (x: V, y: V, z: V) => op('select', x, y, z);
    const zero = k(0);
    const atZero = pick(
      op('lt', zero, c),
      zero,
      pick(op('eq', c, zero), k(1), k(Infinity))
    );
    // of a negative number only whole powers are real
    const half = op('mul', c, k(0.5));
    const below = pick(
      op('eq', c, op('trunc', c)),
      pick(op('eq', half, op('trunc', half)), size, op('neg', size)),
      k(NaN)
    );
    return pick(
      op('lt', zero, a),
      size,
      pick(op('eq', a, zero), atZero, below)
    );
  }
  expr(n: Node): V | V[] {
    const b = this;
    const two = (kind: string, x: Node, y: Node) =>
      b.op(n, kind, b.num(x), b.num(y));
    switch (n.type) {
      case 'Literal':
        return typeof n.value === 'number'
          ? b.k(n, n.value)
          : typeof n.value === 'boolean'
            ? b.op(n, 'bool', n.value as any)
            : fail(n, 'kernels work with numbers');
      case 'Identifier': {
        const c = b.find(n.name);
        if (c) return 'list' in c ? c.list : c.v;
        const g = b.env.get(n.name);
        if (!g) return fail(n, `\`${n.name}\` is not defined`);
        if (g.kind === 'number') return b.k(n, g.value);
        if (g.kind === 'numbers')
          return g.value.map((x) => b.k(n, x));
        if (g.kind === 'state')
          return g.list
            ? b.state.slice(g.at, g.at + g.size)
            : b.state[g.at];
        if (g.kind === 'knob') {
          let v = b.knobs.get(n.name);
          if (!v) {
            b.knobs.set(n.name, (v = b.b.knob(g.knob.key) as V));
            NAME.set(v, n.name);
          }
          return v!;
        }
        return fail(
          n,
          g.kind === 'other'
            ? g.why
            : `call \`${n.name}\`, or leave it out`
        );
      }
      case 'UnaryExpression':
        if (n.operator === '-')
          return n.argument.type === 'Literal'
            ? b.k(n, -n.argument.value)
            : b.op(n, 'neg', b.num(n.argument));
        if (n.operator === '+') return b.num(n.argument);
        if (n.operator === '!') {
          const v = b.expr(n.argument) as V;
          return isBool(v)
            ? b.op(n, 'not', v)
            : fail(n, '`!` needs a comparison');
        }
        return fail(
          n,
          `\`${n.operator}\` is outside what a kernel can use`
        );
      case 'BinaryExpression':
        switch (n.operator) {
          case '<':
            return two('lt', n.left, n.right);
          case '<=':
            return two('le', n.left, n.right);
          case '>': {
            const x = b.num(n.left);
            return b.op(n, 'lt', b.num(n.right), x);
          }
          case '>=': {
            const x = b.num(n.left);
            return b.op(n, 'le', b.num(n.right), x);
          }
          case '===':
          case '==':
            return two('eq', n.left, n.right);
          case '!==':
          case '!=':
            return b.op(n, 'not', two('eq', n.left, n.right));
          default: {
            const x = b.num(n.left);
            return b.arith(n, n.operator, x, b.num(n.right));
          }
        }
      case 'LogicalExpression': {
        const join = 'join comparisons with && and ||';
        const x = b.expr(n.left) as V;
        if (!isBool(x) || n.operator === '??') fail(n, join);
        const and = n.operator === '&&';
        // a kernel called on the right runs only if it is asked
        const y = b.under(n, and ? x : b.op(n, 'not', x), () =>
          b.expr(n.right)
        ) as V;
        if (!isBool(y)) fail(n, join);
        return b.op(n, and ? 'and' : 'or', x, y);
      }
      case 'ConditionalExpression': {
        const c = b.expr(n.test) as V;
        if (Array.isArray(c) || !isBool(c))
          fail(n.test, 'write a comparison before the ?');
        const yes = b.under(n, c, () => b.num(n.consequent));
        const no = b.under(n, b.op(n, 'not', c), () =>
          b.num(n.alternate)
        );
        return b.op(n, 'select', c, yes, no);
      }
      case 'ArrayExpression':
        return n.elements.map((e: Node) => b.num(e));
      case 'MemberExpression': {
        if (!n.computed && n.object.name === 'Math') {
          const c = (Math as any)[n.property.name];
          return typeof c === 'number'
            ? b.k(n, c)
            : fail(n, `call Math.${n.property.name}`);
        }
        const xs = b.expr(n.object);
        if (!Array.isArray(xs))
          return fail(n, 'only short arrays have elements here');
        if (!n.computed)
          return n.property.name === 'length'
            ? b.k(n, xs.length)
            : fail(
                n,
                `\`.${n.property.name}\` is outside what a kernel `
                  + 'can use'
              );
        const i = b.index(n.property);
        return (
          xs[i] ?? fail(n, `index ${i} of ${xs.length} elements`)
        );
      }
      case 'CallExpression': {
        const f = n.callee;
        if (
          f.type === 'MemberExpression'
          && f.object.name === 'Math'
        )
          return b.math(n, f.property.name, n.arguments);
        if (f.type !== 'Identifier')
          fail(n, 'a kernel calls kernels and Math');
        const g = b.env.get(f.name);
        if (g?.kind === 'other') fail(n, g.why);
        if (g?.kind !== 'kernel')
          return fail(n, `\`${f.name}\` is not a kernel`);
        return (
          b.call(
            g.node,
            n.arguments.map((a: Node) => b.num(a)),
            n
          ) ?? fail(n, `\`${f.name}\` returns nothing`)
        );
      }
      default:
        return fail(
          n,
          `${n.type} is outside what a kernel can use`
        );
    }
  }
  math(n: Node, name: string, args: Node[]): V {
    const b = this;
    const a = args.map((x) => b.num(x));
    const k = (x: number) => b.k(n, x);
    const op = (kind: string, ...x: V[]) => b.op(n, kind, ...x);
    switch (name) {
      case 'exp':
      case 'log':
      case 'sin':
      case 'sqrt':
      case 'abs':
      case 'floor':
      case 'ceil':
      case 'trunc':
        return op(name, a[0]);
      case 'min':
      case 'max':
        return a.slice(1).reduce((x, y) => op(name, x, y), a[0]);
      case 'cos':
        return op('sin', op('add', a[0], k(Math.PI / 2)));
      case 'tan':
        return op(
          'div',
          op('sin', a[0]),
          op('sin', op('add', a[0], k(Math.PI / 2)))
        );
      case 'tanh':
        return op(
          'sub',
          k(1),
          op(
            'div',
            k(2),
            op('add', op('exp', op('mul', k(2), a[0])), k(1))
          )
        );
      case 'atanh':
        return op(
          'mul',
          k(0.5),
          op(
            'log',
            op('div', op('add', k(1), a[0]), op('sub', k(1), a[0]))
          )
        );
      case 'sinh':
        return op(
          'mul',
          k(0.5),
          op('sub', op('exp', a[0]), op('exp', op('neg', a[0])))
        );
      case 'cosh':
        return op(
          'mul',
          k(0.5),
          op('add', op('exp', a[0]), op('exp', op('neg', a[0])))
        );
      case 'log2':
        return op('div', op('log', a[0]), k(Math.LN2));
      case 'log10':
        return op('div', op('log', a[0]), k(Math.LN10));
      case 'pow':
        return b.pow(n, a[0], a[1]);
      case 'round':
        return op('floor', op('add', a[0], k(0.5)));
      case 'sign':
        return op(
          'select',
          op('lt', k(0), a[0]),
          k(1),
          op('select', op('lt', a[0], k(0)), k(-1), k(0))
        );
      case 'hypot':
        return op(
          'sqrt',
          a
            .map((x) => op('mul', x, x))
            .reduce((x, y) => op('add', x, y))
        );
      case 'random':
        return fail(
          n,
          'Math.random gives a different answer every time: feed '
            + 'noise in as an input'
        );
      default:
        return fail(n, `Math.${name} is not available in a kernel`);
    }
  }
}
