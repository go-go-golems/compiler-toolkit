// Random programs with cuts in every position, goals that are data, call/N, missing predicates and throw/1, against the
// textbook's complete system (Prolog.System). Its machine of Chapter 9 does not check the argument of once/1 and \+/1.
import { answers, compile, engines, optimize, Uncaught } from '../apps/prolog/src/index.ts';
import { numbers } from '../apps/prolog/test/random.ts';
import { text } from '../apps/prolog/test/reference.ts';
import { library, read } from './solve.ts';
const { Prolog } = globalThis as any;
const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 16, symbolBytes: 1 << 16 };
const [seed = '1', count = '200', engine = 'wasm'] = process.argv.slice(2);
const next = numbers(Number(seed)), int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]) => xs[int(xs.length)];
function program() {
  const out: string[] = [], arity: Record<string, number> = {}, vs = ['X', 'Y', 'Z', 'U'];
  let fresh = 0;
  const term = (d: number): string => { const x = next(); if (x < .45) return pick(vs); if (x < .75 || !d) return pick(['1', '2', 'a', 'b']); return x < .9 ? `f(${term(d - 1)}, ${term(d - 1)})` : `[${term(d - 1)}|${term(d - 1)}]`; };
  for (let l = 0; l < 4; l++) for (const p of ['p', 'q']) {
    const n = arity[p + l] = 1 + int(3);
    const atom = (l: number): string => { const q = pick(['p', 'q']) + int(l); return `${q}(${Array.from({ length: arity[q] }, () => term(1)).join(', ')})`; };
    const look = () => `${pick(['var', 'nonvar', 'atom', 'integer', 'atomic'])}(${pick(vs)})`;
    const goal = (d: number): string => {
      const x = next(), g = () => goal(d - 1), v = 'G' + ++fresh;
      if (x < .2) return pick([() => `${pick(vs)} = ${term(2)}`, () => '!', () => '!', () => `( integer(X) -> ${pick(vs)} is X + 1 ; true )`, () => '( integer(Y), Y > 1 ; atom(Y) )', look, look, () => 'fail'])();
      if (d && x < .28) return `( ${g()} ; ${g()} )`;
      if (d && x < .36) return `( ${g()} -> ${g()} ; ${g()} )`;
      if (d && x < .39) return `( ${g()} -> ${g()} )`;
      if (d && x < .44) return `\\+ ( ${g()} )`;
      if (d && x < .48) return `( ${g()}, ${g()} )`;
      if (d && x < .53) return `call(( ${g()} ))`;
      if (d && x < .57) return `once(( ${g()} ))`;
      if (d && x < .67) return `( ${v} = ( ${g()} ), ${pick(['call(' + v + ')', v, 'once(' + v + ')', '\\+ ' + v, `( ${v}, ${g()} ; ${g()} )`, `call(( ${g()}, ${v} ))`])} )`;
      if (d && x < .685) return `call(( ${g()}, ${v} = ( ${g()} ), ${v} ))`;
      if (d && x < .70) return `( ${v} = ${pick(['!', '1', 'fail', '( true, 1 )', '( ! ; true )'])}, ${pick(['call', 'once', '\\+ '])}(( ${g()}, ${v}${next() < .5 ? ', ' + g() : ''} )) )`;
      if (d && x < .71) return `call(${pick(["','", ';', '->'])}, ${g().replace(/^(!)$/, '($1)')}, ( ${g()} ))`;
      if (x < .72) return pick(['nosuch(X)', 'throw(X)', 'throw(oops(X, Y))', 'call(( true, 1 ))', 'call(nosuch, X)', 'call(Z)', 'call(Z, X)', 'X']);
      if (l && x < .82) { const q = pick(['p', 'q']) + int(l), n = arity[q], k = int(n + 1); return `call(${q}${k ? `(${Array.from({ length: k }, () => term(1)).join(', ')})` : ''}${Array.from({ length: n - k }, () => ', ' + term(1)).join('')})`; }
      return l ? atom(l) : pick(['true', `${pick(vs)} = ${term(1)}`]);
    };
    for (let j = 1 + int(3); j > 0; j--) out.push(`${p + l}(${Array.from({ length: n }, () => term(2)).join(', ')})${next() < .25 ? '' : ' :- ' + Array.from({ length: 1 + int(l ? 4 : 2) }, () => goal(3)).join(', ')}.`);
  }
  return { source: out.join('\n'), query: ((vs: string) => `p3(${vs}), R = r(${vs})`)(['A', 'B', 'C'].slice(0, arity.p3).join(', ')) };
}
let compared = 0, errors = 0, found = 0, linked = 0; const skipped: Record<string, number> = {};
const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
const norm = (xs: string[]) => xs.map(x => x.replace(/^error error\((.*),[^,]*\)$/, 'error error($1)')).join(' ; ');
for (let i = 0; i < Number(count); i++) {
  const { source, query } = program(), want: string[] = [];
  const system = new Prolog.System({ limit: 20000 });
  try { system.load(source); } catch (e: any) { skip('reference ' + String(e.message).slice(0, 30)); continue; }
  const run = system.ask(query, { answers: 30 });
  if (run.end === 'stopped') { skip('no end'); continue; }
  const values = run.answers.map((a: [string, Term][]) => a.filter(x => x[0] === 'R').map(x => x[1]));       // R has all of them
  if (values.flat().some((t: any) => (globalThis as any).L.hasCycle(t))) { skip('a term in itself'); continue; }
  want.push(...values.map(text));
  if (run.end === 'error') want.push('error ' + text([run.error]));
  const { clauses } = read(source), q = new Prolog.Reader(query).query();
  const options = pick([{}, { heapTop: 'global' as const }, { index: false }, { shallow: false }]);
  const last = (xs: Term[]) => text(xs.slice(-1));
  const c = compile(clauses, [q.term], { ...small, ...options, library });
  if (next() < .5) optimize(c);
  if (c.program.ir.fns.some(f => f.name.startsWith('$goal/2'))) linked++;
  const e = engines[engine](c.program, c.at.end); let got: string[];
  try { got = answers(c, e, 30).map(last); }
  catch (x) { if (x instanceof Uncaught) got = [...x.found.map(last), 'error ' + text([x.term])]; else if (/deep|call stack|out of bounds/.test((x as Error).message)) { skip('run ' + (x as Error).message.slice(0, 30)); continue; } else { console.log(source, '\n?-', query, '\nwant', norm(want).slice(0, 300)); throw x; } }
  finally { e.close(); }
  if (norm(got) !== norm(want)) { console.log(`${source}\n?- ${query}\nwant ${norm(want).slice(0, 600)}\ngot  ${norm(got).slice(0, 600)}\n${JSON.stringify(options)} program ${i}`); process.exit(1); }
  compared++; found += got.length; if (got.at(-1)?.startsWith('error')) errors++;
}
console.log(`${compared} of ${count} programs compared on ${engine}, seed ${seed}: ${linked} with goals as terms, ${found} answers, ${errors} end with an error`, skipped);
