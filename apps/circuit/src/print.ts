// print.ts — CK as source text: JavaScript, GLSL and WGSL. A value
// used once, at its own level, is written inside the expression
// that uses it; the rest become named constants. Parentheses keep
// the exact order of operations, because in floating point a + (b +
// c) and (a + b) + c are different programs.

import * as alg from './algebra.ts';
import { NAME, evalOp } from './ir.ts';
import type { Ctx, V } from './ir.ts';
import { fold, list, pack } from './fold.ts';
import type { Kernel } from './kernel.ts';
import { rootsOf } from './kernel.ts';
import { MAX_TRIES } from './lower.ts';
import type { Level, Plan } from './levels.ts';
import { isWork, plan } from './levels.ts';

export interface Dialect {
  num(x: number): string;
  bool(x: boolean): string;
  leaf(v: V): string;
  fn(kind: string): string;
  select(
    c: string,
    a: string,
    b: string
  ): [text: string, prec: number];
  and: string;
  or: string;
  eq: string;
  /** how a value's name is written; by default as an identifier */
  name?(s: string): string;
}
/**
 * one statement: a name, an expression, and the values its text
 * covers
 */
export interface Line {
  level: Level;
  name: string;
  text: string;
  values: V[];
  v: V;
}

const PREC: Record<string, number> = {
  select: 1, or: 2, and: 3, eq: 4, lt: 5, le: 5, add: 6, sub: 6,
  mul: 7, div: 7, neg: 8, not: 8,
};

const SIGN: Record<string, string> = {
  add: '+', sub: '-', mul: '*', div: '/', lt: '<', le: '<=',
};

const ident = (s: string): string =>
  s
    .replace(/′/g, '_new')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/^(\d)/, '_$1');

export interface Printed {
  lines: Line[];
  ref: (v: V) => string;
}

const RESERVED = [
  'state', 'guess', 'out', 'after', 'next', 'done', 'tries',
  'knobs', 'i', 'n', 't', 'w', 'at', 'id', 's', 'K', 'exp', 'log',
  'sin', 'omega', 'power', 're', 'im', 'smooth', 'sample', 'half',
  'active', 'filter', 'input', 'output', 'common', 'var', 'let',
  'const', 'if', 'for', 'float', 'step', 'mix', 'fract', 'abs',
  'min', 'max', 'floor',
];

/**
 * the values of level `from` and up, as statements in order;
 * `given` names the ones that arrive from outside
 */
export function print(
  k: Kernel,
  p: Plan,
  d: Dialect,
  {
    width = 56, from = 0,
    given = new Map<V, string>(),
  }: { width?: number; from?: Level; given?: Map<V, string> } = {}
): Printed {
  const uses = new Map<V, V[]>();
  const r = rootsOf(k);
  const roots = new Set<V>([
    ...(r.done ? [r.done] : []),
    ...r.guess,
    ...r.state,
    ...r.out,
  ]);
  for (const v of p.values)
    for (const a of v.args as V[])
      (uses.get(a) ?? uses.set(a, []).get(a)!).push(v);
  const taken = new Set<string>(RESERVED);
  const names = new Map<V, string>(given);
  const texts = new Map<
    V,
    { t: string; prec: number; values: V[] }
  >();
  const lines: Line[] = [];
  for (const x of [
    ...k.shape.inputs,
    ...k.shape.knobs.map((q) => q.key),
  ])
    taken.add(ident(x));
  let next = 1;
  const fresh = (v: V) => {
    const n = NAME.get(v);
    let s = n ? (d.name ?? ident)(n) : `t${next++}`;
    while (taken.has(s)) s = n ? `${s}_` : `t${next++}`;
    taken.add(s);
    return s;
  };
  const at = (v: V): { t: string; prec: number; values: V[] } => {
    if (names.has(v))
      return { t: names.get(v)!, prec: 9, values: [] };
    if (!v.args.length) {
      const t =
        v.kind === 'const'
          ? d.num(v.attrs.value)
          : v.kind === 'bool'
            ? d.bool(v.attrs.value)
            : d.leaf(v);
      return { t, prec: t.startsWith('-') ? 7.5 : 9, values: [v] };
    }
    return texts.get(v)!;
  };
  for (const v of p.values) {
    if (!isWork(v) || p.level.get(v)! < from) continue;
    const a = (v.args as V[]).map(at);
    const values = [v, ...a.flatMap((x) => x.values)];
    const w = (x: { t: string; prec: number }, min: number) =>
      x.prec < min ? `(${x.t})` : x.t;
    let t: string;
    let prec = PREC[v.kind] ?? 9;
    if (v.kind === 'select')
      [t, prec] = d.select(w(a[0], 2), w(a[1], 2), w(a[2], 1));
    else if (v.kind === 'neg') t = `-${w(a[0], 8.5)}`;
    else if (v.kind === 'not') t = `!${w(a[0], 8.5)}`;
    else if (v.kind === 'and' || v.kind === 'or')
      t = `${w(a[0], 5)} ${d[v.kind]} ${w(a[1], 5)}`;
    else if (v.kind === 'eq')
      t = `${w(a[0], 5)} ${d.eq} ${w(a[1], 5)}`;
    else if (SIGN[v.kind])
      t = `${w(a[0], prec)} ${SIGN[v.kind]} ${w(a[1], prec + 0.5)}`;
    else t = `${d.fn(v.kind)}(${a.map((x) => x.t).join(', ')})`;
    const u = uses.get(v) ?? [];
    if (
      !roots.has(v)
      && !NAME.get(v)
      && u.length === 1
      && p.level.get(u[0]) === p.level.get(v)
      && t.length < width
    ) {
      texts.set(v, { t, prec, values });
      continue;
    }
    const name = fresh(v);
    names.set(v, name);
    lines.push({
      level: p.level.get(v)!,
      name, text: t, values, v,
    });
  }
  return { lines, ref: (v) => at(v).t };
}

const jsNum = (x: number): string =>
  Object.is(x, -0) ? '-0' : String(x);

const JS: Dialect = {
  num: jsNum, bool: String,
  fn: (k) =>
    k === 'exp' || k === 'log' || k === 'sin' ? k : `Math.${k}`,
  select: (c, a, b) => [`${c} ? ${a} : ${b}`, 1],
  and: '&&', or: '||', eq: '===',
  leaf: (v) =>
    v.kind === 'knob'
      ? ident(v.attrs.key)
      : v.kind === 'state'
        ? `state[${v.attrs.index}]`
        : v.kind === 'guess'
          ? `guess[${v.attrs.index}]`
          : v.kind === 's'
            ? v.attrs.part
              ? 'im[i]'
              : 're[i]'
            : `${ident(v.attrs.key)}[i]`,
};

/**
 * the listing a reader sees: leaves by their names, numbers to six
 * digits
 */
const READ: Dialect = {
  ...JS,
  num: (x) =>
    Number.isInteger(x) && Math.abs(x) < 1e6
      ? String(x)
      : String(+x.toPrecision(6)),
  fn: (k) => k,
  name: (s) => s.replace(/ /g, '_'),
  leaf: (v) => NAME.get(v) ?? JS.leaf(v),
};

export const listing = (
  k: Kernel,
  p: Plan = plan(k),
  width = 56
): Line[] => print(k, p, READ, { width }).lines;

// a nested expression longer than this gets a name of its own
const INLINE = 48;

/**
 * the kernel as a JavaScript function, run(n, knobs, state, guess,
 * inputs, out), with the arrays of host.ts's layout. exp, log and
 * sin are Math's; compileJS gives it algebra.ts's own instead
 */
export function toJS(k: Kernel, p: Plan = plan(k)): string {
  const { lines, ref } = print(k, p, JS, { width: INLINE });
  const r = rootsOf(k);
  const { shape } = k;
  const L: string[] = [];
  const put = (pad: string, text: string) =>
    L.push(...fold(pad + text));
  const level = (l: number, pad: string) => {
    for (const q of lines)
      if (q.level === l) put(pad, `const ${q.name} = ${q.text};`);
  };
  const each = (n: number, f: (j: number) => string) =>
    Array.from({ length: n }, (_, j) => f(j));

  const plane = shape.kind === 'plane';
  const ins = plane ? ['re', 'im'] : shape.inputs.map(ident);
  const args = [
    'n',
    'knobs',
    'state',
    'guess',
    `[${ins.join(', ')}]`,
    'out',
  ];
  L.push(...list('function run(', args, ') {'));
  const keys = shape.knobs.map((q) => {
    const name = ident(q.key);
    return name === q.key ? name : `'${q.key}': ${name}`;
  });
  if (keys.length) {
    L.push('  // knobs: once per call');
    L.push(...list('  const { ', keys, ' } = knobs;'));
  }
  level(0, '  ');
  if (r.done) L.push('  let tries = 0;');

  L.push(
    '',
    `  // points: once per ${plane ? 'frequency' : 'sample'}`
  );
  L.push('  for (let i = 0; i < n; i++) {');
  level(1, '    ');
  const pad = r.done ? '        ' : '    ';
  if (r.done) {
    L.push(
      '    // tries: until the bent parts agree with the rest'
    );
    L.push('    for (let t = 1; ; t++) {');
    level(2, '      ');
    L.push(...list('      const next = [', r.guess.map(ref), '];'));
    put('      ', `const done = ${ref(r.done)};`);
    const move = each(
      r.guess.length,
      (j) => `guess[${j}] = next[${j}];`
    );
    L.push(...pack('      ', move));
    L.push(`      if (done || t >= ${MAX_TRIES}) {`);
    level(3, pad);
  }
  r.out.forEach((v, j) => put(pad, `out[${j}][i] = ${ref(v)};`));
  if (r.state.length) {
    L.push(
      ...list(`${pad}const after = [`, r.state.map(ref), '];')
    );
    const move = each(
      r.state.length,
      (j) => `state[${j}] = after[${j}];`
    );
    L.push(...pack(pad, move));
  }
  if (r.done)
    L.push(
      '        tries += t;',
      '        break;',
      '      }',
      '    }'
    );
  L.push('  }', `  return ${r.done ? 'tries' : 'n'};`, '}');
  return L.join('\n');
}

export type JSRun = (
  n: number,
  knobs: Record<string, number>,
  x: ArrayLike<number> | null,
  g: ArrayLike<number> | null,
  inputs: ArrayLike<number>[],
  out: ArrayLike<number>[]
) => number;

/**
 * compile the JavaScript text with the host's own engine, with
 * algebra.ts's exp, log and sin beside it, so the bits agree
 */
export const compileJS = (k: Kernel, text = toJS(k)): JSRun =>
  new Function(`${alg.source()}\n${text}\nreturn run;`)();

/**
 * the knob-rate values that faster levels read: what a graphics
 * program receives instead of the knobs
 */
export function frontier(k: Kernel, p: Plan = plan(k)): V[] {
  const need = new Set<V>();
  const r = rootsOf(k);
  for (const v of p.values)
    if (p.level.get(v)! > 0)
      for (const a of v.args as V[])
        if (
          p.level.get(a) === 0
          && a.kind !== 'const'
          && a.kind !== 'bool'
        )
          need.add(a);
  for (const v of r.out)
    if (p.level.get(v) === 0 && v.kind !== 'const') need.add(v);
  return [...need];
}

/**
 * every value of a kernel that can be computed from what is given:
 * its knobs, and the inputs, state and guess if any
 */
export function evaluate(
  k: Kernel,
  p: Plan,
  given: Partial<Ctx> & { knob: Record<string, number> }
): Map<V, number | boolean> {
  const got = new Map<V, any>();
  const knob = Object.fromEntries(
    k.shape.knobs.map((q) => [q.key, given.knob[q.key] ?? q.value])
  );
  const ctx = { ...given, knob };
  const known = (v: V) =>
    v.kind === 'input'
      ? given.input
      : v.kind === 'state'
        ? given.state
        : v.kind === 'guess'
          ? given.guess
          : v.kind === 's'
            ? given.s
            : true;
  for (const v of p.values)
    if (known(v) && v.args.every((a: V) => got.has(a)))
      got.set(
        v,
        evalOp(
          v,
          v.args.map((a: V) => got.get(a)),
          ctx
        )
      );
  return got;
}

/**
 * the frontier's numbers for these knobs, in 64 bits on the
 * processor
 */
export function frontierValues(
  k: Kernel,
  f: V[],
  knobs: Record<string, number>,
  p: Plan = plan(k)
): number[] {
  const got = evaluate(k, p, { knob: knobs });
  return f.map((v) => got.get(v) as number);
}

/** the shortest decimal that a 32-bit float reads back unchanged */
const f32 = (x: number): string => {
  let s = '';
  for (let digits = 1; digits <= 9; digits++) {
    s = String(Number(x.toPrecision(digits)));
    if (Math.fround(Number(s)) === Math.fround(x)) break;
  }
  // 1e-9 is a float in GLSL and WGSL only as 1.0e-9, and 2 as 2.0
  if (/\./.test(s)) return s;
  return s.includes('e') ? s.replace('e', '.0e') : `${s}.0`;
};

/**
 * `vec2 H(vec2 s)` in GLSL ES 3.00, reading the frontier from
 * `uniform float K[]`. The knob-rate work stays outside
 */
export function toGLSL(
  k: Kernel,
  p: Plan = plan(k)
): { source: string; uniforms: V[]; lines: Line[] } {
  const need = frontier(k, p);
  const at = new Map(need.map((v, i) => [v, `K[${i}]`]));
  const d: Dialect = {
    num: f32, bool: String,
    fn: (q) => q,
    select: (c, a, b) => [`${c} ? ${a} : ${b}`, 1],
    and: '&&', or: '||', eq: '==',
    leaf: (v) =>
      v.kind === 's' ? (v.attrs.part ? 's.y' : 's.x') : 'x',
  };
  const { lines, ref } = print(k, p, d, {
    width: INLINE, from: 1, given: at,
  });
  const [re, im] = rootsOf(k).out.map(ref);
  const source = [
    `uniform float K[${Math.max(1, need.length)}];`,
    '',
    'vec2 H(vec2 s) {',
    ...lines.flatMap((q) => fold(`  float ${q.name} = ${q.text};`)),
    ...fold(`  return vec2(${re}, ${im});`),
    '}',
  ].join('\n');
  return { source, uniforms: need, lines };
}

/**
 * a WGSL compute shader: one invocation per copy of the circuit,
 * with its own knobs, sweeping all frequencies
 */
export function toWGSL(
  k: Kernel,
  p: Plan = plan(k)
): { source: string; knobs: string[] } {
  const knobs = k.shape.knobs.map((q) => q.key);
  const d: Dialect = {
    num: f32, bool: String,
    fn: (q) => q,
    select: (c, a, b) => [`select(${b}, ${a}, ${c})`, 9],
    and: '&&', or: '||', eq: '==',
    leaf: (v) =>
      v.kind === 's'
        ? v.attrs.part
          ? 'w'
          : '0.0'
        : `knobs[at + ${knobs.indexOf(v.attrs.key)}u]`,
  };
  const { lines, ref } = print(k, p, d, { width: INLINE });
  const [re, im] = rootsOf(k).out.map(ref);
  const level = (l: number, pad: string) =>
    lines
      .filter((q) => q.level === l)
      .flatMap((q) => fold(`${pad}let ${q.name} = ${q.text};`));
  const bind = (i: number, access: string, name: string) => [
    `@group(0) @binding(${i})`,
    `var<storage, ${access}> ${name}: array<f32>;`,
  ];
  const source = [
    '// the knobs of every copy, one copy after the other',
    ...bind(0, 'read', 'knobs'),
    ...bind(1, 'read', 'omega'),
    '// |H|² at every frequency, one copy after the other',
    ...bind(2, 'read_write', 'power'),
    '',
    '@compute @workgroup_size(64)',
    'fn main(@builtin(global_invocation_id) id: vec3<u32>) {',
    `  let at = id.x * ${knobs.length}u;`,
    '  if (at >= arrayLength(&knobs)) { return; }',
    '  let n = arrayLength(&omega);',
    '',
    '  // knobs: once per copy',
    ...level(0, '  '),
    '',
    '  // points: once per frequency',
    '  for (var i = 0u; i < n; i++) {',
    '    let w = omega[i];',
    ...level(1, '    '),
    ...fold(`    let re = ${re};`),
    ...fold(`    let im = ${im};`),
    '    power[id.x * n + i] = re * re + im * im;',
    '  }',
    '}',
  ].join('\n');
  return { knobs, source };
}
