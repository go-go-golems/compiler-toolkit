// print.ts — a law as text, in either syntax. Reading the text
// again gives the same law, so one syntax can be turned into the
// other.

import type { Expr, Law } from './law.ts';

const LEVEL: Record<string, number> = {
  if: 0, '<': 1, '<=': 1, '+': 2, '-': 2, '*': 3, '/': 3, '^': 5,
};

/** a formula that can stand where one of this level is expected */
function formula(e: Expr, least = 0): string {
  if (e.is === 'number') return String(e.value);
  if (e.is === 'name') return e.name;
  const { f, args } = e;
  const put = (level: number, text: string) =>
    level < least ? `(${text})` : text;
  if (f === 'if') {
    const [test, yes, no] = args;
    return put(
      0,
      `if ${formula(test, 1)} then ${formula(yes)} else ${formula(no)}`
    );
  }
  if (!Object.hasOwn(LEVEL, f))
    return `${f}(${args.map((x) => formula(x)).join(', ')})`;
  if (args.length === 1) return put(4, `-${formula(args[0], 4)}`);
  const level = LEVEL[f];
  const [x, y] = args;
  if (f === '^') return put(5, `${formula(x, 6)}^${formula(y, 4)}`);
  // a comparison is not a side of another one
  const left = formula(x, level === 1 ? 2 : level);
  return put(level, `${left} ${f} ${formula(y, level + 1)}`);
}

/** a list. What works from the left takes all its arguments at once */
function list(e: Expr): string {
  if (e.is === 'number') return String(e.value);
  if (e.is === 'name') return e.name;
  const { f } = e;
  let { args } = e;
  if ('+-*/'.includes(f) && args.length === 2)
    for (
      let [x] = args;
      x.is === 'call' && x.f === f && x.args.length === 2;
      [x] = args
    )
      args = [...x.args, ...args.slice(1)];
  return `(${f === '^' ? 'expt' : f} ${args.map(list).join(' ')})`;
}

export type Syntax = 'infix' | 'scheme';

export function printLaw(law: Law, syntax: Syntax): string {
  const { kind, title, ends, params, items, trials, steps } = law;
  if (syntax === 'infix') {
    const at = trials.map((t) => `(${t.join(', ')})`).join(', ');
    return [
      `device ${kind} "${title}" (${ends.join(', ')}) {`,
      ...params.map((p) => `  param ${p.name} "${p.what}"`),
      ...items.map((it) => {
        const to =
          it.is === 'value'
            ? it.name
            : it.is === 'function'
              ? `${it.name}(${it.args.join(', ')})`
              : `I(${it.from}, ${it.to})`;
        return `  ${to} = ${formula(it.value)}`;
      }),
      ...(at ? [`  trials ${at}`] : []),
      `  steps ${steps}`,
      '}\n',
    ].join('\n');
  }
  const at = trials.map((t) => `(${t.join(' ')})`).join(' ');
  return `${[
    `(device ${kind} "${title}" (${ends.join(' ')})`,
    ...params.map((p) => `  (param ${p.name} "${p.what}")`),
    ...items.map((it) => {
      const to =
        it.is === 'value'
          ? `define ${it.name}`
          : it.is === 'function'
            ? `define (${it.name} ${it.args.join(' ')})`
            : `current ${it.from} ${it.to}`;
      return `  (${to} ${list(it.value)})`;
    }),
    ...(at ? [`  (trials ${at})`] : []),
    `  (steps ${steps})`,
  ].join('\n')})\n`;
}
