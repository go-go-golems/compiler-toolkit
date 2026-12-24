// The textbook's table of 210 questions on the prototype, with the textbook's reader and writer in the place of P2's.
// A goal that only writes, or declares an operator, is run by the host if HOST=1: these rows are counted on their own.
import { answers, compile, engines, optimize, Uncaught } from '../apps/prolog/src/index.ts';
import type { Term, Var } from '../apps/prolog/src/index.ts';
import { library, read, small } from './solve.ts';
const { Prolog } = globalThis as any;
const system = new Prolog.System(), conj = (t: any): any[] => t.type === 'cmp' && t.name === ',' ? t.args.flatMap(conj) : [t];
const OUTPUT: Record<string, (t: Term, r: any) => string> = { writeq: (t, r) => Prolog.writeq(t, { ops: r.ops }), write_canonical: (t, r) => Prolog.canonical(t, { ops: r.ops }) };
function ask(program: string, goal: string): { got: string; by: 'engine' | 'host' } {
  let q: any, p: any;
  const reader = new Prolog.Reader(program);
  try { p = read(program, reader); const r = new Prolog.Reader(goal, { ops: reader.ops }); q = r.query(); }
  catch (e: any) { if (!(e instanceof Prolog.SyntaxProblem)) throw e; return { got: 'error syntax_error', by: 'host' }; }
  const t = q.term;
  if (t.type === 'cmp' && t.args.length === 1 && OUTPUT[t.name]) return { got: `writes ${OUTPUT[t.name](t.args[0], reader)} ; yes`, by: 'host' };
  const c = compile(p.clauses, [t], { ...small, library, dynamic: p.dynamic });
  optimize(c);
  const e = engines.wasm(c.program, c.at.end), shown = (values: Term[]) => { const same = new Map<string, Var>(), one = (t: Term): Term => { if (t.type === 'var') { if (!same.has(t.name)) same.set(t.name, t); return same.get(t.name)!; } return t.type === 'cmp' ? { ...t, args: t.args.map(one) } : t; }; return system.text(Prolog.bindings(c.query, values.map(one))); };
  let found: Term[][] = [], end = 'finished', error;
  try { found = answers(c, e, 7); if (found.length > 6) { found.length = 6; end = 'more'; } }
  catch (x) { if (!(x instanceof Uncaught)) end = 'stopped'; else { found = x.found; end = 'error'; const t: any = x.term; error = Prolog.writeq(t.type === 'cmp' && t.name === 'error' ? t.args[0] : t, { name: Prolog.naming?.() }); } }
  return { got: Prolog.outcome({ answers: found.map(shown), end, error }), by: 'engine' };
}
const rows = Prolog.TABLE.map((r: any, i: number) => { let a: any; try { a = ask(r.program ?? '', r.goal); } catch (e) { a = { got: 'compiler: ' + (e as Error).message.slice(0, 160), by: 'engine' }; } return { ...r, ...a, i, ok: a.got === r.expect }; });
for (const g of new Set(rows.map((r: any) => r.group))) {
  const of = rows.filter((r: any) => r.group === g), ok = of.filter((r: any) => r.ok);
  console.log(String(g).padEnd(14), `${ok.length} of ${of.length}`.padEnd(10), `on the engine ${ok.filter((r: any) => r.by === 'engine').length}, by the host ${ok.filter((r: any) => r.by === 'host').length}`);
}
console.log('all', rows.filter((r: any) => r.ok).length, 'of', rows.length);
const show = new Set(process.argv.slice(2));
for (const r of rows) if (!r.ok && show.has(r.group)) console.log(`${r.i} ${r.group}: ${(r.program ?? '').replace(/\n/g, ' ').slice(0, 90)} ?- ${r.goal} | want ${r.expect} | got ${r.got}`);
