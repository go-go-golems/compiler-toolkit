import { answers, compile, engines, optimize, Uncaught } from '../apps/prolog/src/index.ts';
import type { Clause, Term, Var } from '../apps/prolog/src/index.ts';
import { LIBRARY } from '../apps/prolog/src/library.ts';
import { text } from '../apps/prolog/test/reference.ts';
const { Prolog } = globalThis as any;
export const small = { heapBytes: 1 << 22, envBytes: 1 << 20, choiceBytes: 1 << 20, trailBytes: 1 << 20, symbolBytes: 1 << 16 };
export function read(source: string, r = new Prolog.Reader(source)) {
  const clauses: Clause[] = [], dynamic: string[] = [];
  const conj = (t: any): Term[] => t.type === 'cmp' && t.name === ',' ? t.args.flatMap(conj) : [t];
  for (let c = r.clause(); c; c = r.clause()) {
    const t = c.term;
    if (t.type === 'cmp' && t.name === ':-' && t.args.length === 1) {
      for (const d of conj(t.args[0]) as any[]) {
        if (d.name === 'op') r.ops.add(d.args[0].value, d.args[1].value, d.args[2].value);
        else if (d.name === 'dynamic') for (const i of conj(d.args[0]) as any[]) dynamic.push(`${i.args[0].value}/${i.args[1].value}`);
        else throw Error(`no directive ${d.name}`);
      }
      continue;
    }
    clauses.push(t.type === 'cmp' && t.name === ':-' ? { head: t.args[0], body: conj(t.args[1]) } : { head: t, body: [] });
  }
  return { clauses, dynamic };
}
export const library = read(LIBRARY).clauses;
export function build(program: string, query: string, { opt = false, options = {} as object } = {}) {
  const r = new Prolog.Reader(program), { clauses, dynamic } = read(program, r), q = new Prolog.Reader(query, { ops: r.ops }).query();
  const c = compile(clauses, [q.term], { ...small, library, dynamic, ...options });
  if (opt) optimize(c);
  return c;
}
const ops = (program: string) => { const r = new Prolog.Reader(program); read(program, r); return r.ops; };
export function solve(program: string, query: string, { engine = 'wasm', limit = 20, ...o } = {} as any) {
  const c = build(program, query, o), e = engines[engine](c.program, c.at.end);
  const show = (ts: Term[]) => { const seen = new Map(), name = (v: Var) => { if (!seen.has(v.name)) seen.set(v.name, '_' + seen.size); return seen.get(v.name); }; return c.query.map((v, i) => `${v.name} = ${new Prolog.Writer({ name, ops: ops(program) }).operand(ts[i], 699)}`).join(', ') || 'yes'; };
  try { return (answers(c, e, limit).map(show).join(' ; ') || 'no'); }
  catch (x) { if (x instanceof Uncaught) return [...x.found.map(show), 'error ' + Prolog.writeq(x.term, { name: () => '_', ops: ops(program) })].join(' ; '); throw x; }
  finally { e.close(); }
}
