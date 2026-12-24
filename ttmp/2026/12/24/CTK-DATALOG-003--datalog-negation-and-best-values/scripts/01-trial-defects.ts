// Small programs that probe the trials of D3 and D4 where the patches looked doubtful.
// From the repository root: node --conditions=ctk-source <this file> [the worktree with the trials, ../logic-trials unless given]
import { resolve } from 'node:path';
const at = resolve(process.argv[2] ?? '../logic-trials'), load = (file: string) => import(`${at}/apps/datalog/src/${file}.ts`) as Promise<any>;
const { datalog } = await load('index'), { withQuestion, answersOf } = await load('demand'), { lower, evaluate, open } = await load('mid');

const show = (rows: Iterable<readonly any[]>) => [...rows].map(r => `(${r.map(v => typeof v === 'object' ? JSON.stringify(v.text) : String(v)).join(',')})`).sort().join(' ') || 'none';
const attempt = (what: string, f: () => string) => { let out; try { out = f(); } catch (e) { out = `${(e as Error).name}: ${(e as Error).message}`; } console.log(`  ${what.padEnd(46)}${out}`); };
const compile = (text: string, inputs: Record<string, number> = {}) => datalog.compiler(text, (s: any) => { for (const [n, a] of Object.entries(inputs)) s.input(n, a); }).get('program');
const heading = (s: string) => console.log(`\n${s}`);

heading('1. `not` on a relation with best values: dist(b) is 3, so not dist(b,5) holds, and not dist(b,3) does not');
{
  const p = compile('w(b,3). w(b,7). ask(b,3). ask(b,5). ask(b,2). dist(X, min(C)) :- w(X, C). no(X, C) :- ask(X, C), not dist(X, C).');
  attempt('expected', () => '(b,2) (b,5)');
  attempt('database', () => show(datalog.open(p).relation('no').rows()));
  attempt('Mid', () => show(evaluate(lower(p, { rows: 64 }), { engine: 'mid' }).rows('no')));
}
heading('2. a value that is no number arrives in a batch, together with a good row');
{
  const db = datalog.open(compile('source(a,0). edge(a,b,7). dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W). seen(X) :- dist(X, C).'));
  attempt('the batch edge(a,c,1), edge(a,d,far)', () => { db.apply((b: any) => b.insert('edge', 'a', 'c', 1n).insert('edge', 'a', 'd', 'far')); return 'accepted'; });
  attempt('version', () => String(db.report.version));
  attempt('edge after the failure', () => show(db.relation('edge').rows()));
  attempt('the next batch, edge(b,e,1)', () => { db.apply((b: any) => b.insert('edge', 'b', 'e', 1n)); return 'dist ' + show(db.relation('dist').rows()); });
}
heading('3. a constant that is no number is accepted by the compiler');
attempt('p(X, min(a)) :- f(X).', () => { const p = compile('f(b). p(X, min(a)) :- f(X).'); return `accepted; database: ${show(datalog.open(p).relation('p').rows())}`; });
attempt('the same with two rows for one key', () => { const p = compile('f(b,c). f(b,d). p(X, min(Y)) :- f(X, Y).'); return `accepted; database: ${show(datalog.open(p).relation('p').rows())}`; });
heading('4. an integer that is only a name, in the Mid version');
attempt('id(5000000000). p(X) :- id(X).', () => show(evaluate(lower(compile('id(5000000000). p(X) :- id(X).'), { rows: 64 }), { engine: 'mid' }).rows('p')));
heading('5. the Mid version after an update of a negated relation');
{
  const db = open(lower(compile('node(a). node(b). closed(b). open(X) :- node(X), not closed(X).'), { rows: 64 }));
  attempt('at first', () => show(db.rows('open')));
  attempt('after closed(a), expected: none', () => { db.insert([['closed', 'a']]); return show(db.rows('open')); });
}
heading('6. the Mid version after an update that improves a value which another group has read');
{
  const db = open(lower(compile('source(a,0). edge(a,b,7). dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W). far(X) :- dist(X, 7).'), { rows: 64 }));
  attempt('far at first', () => show(db.rows('far')));
  attempt('far after edge(a,b,2), expected: none', () => { db.insert([['edge', 'a', 'b', 2n]]); return show(db.rows('far')); });
}
heading('7. questions about a relation with best values');
{
  const text = 'source(a,0). edge(a,b,7). edge(a,c,1). edge(c,b,2). dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W). near(X) :- dist(X, C), ok(C). ok(3).';
  for (const q of [{ name: 'dist', args: ['b', null] }, { name: 'near', args: [null] }])
    attempt(`${q.name}(${q.args.map((a: any) => a ?? '?')})`, () => show(datalog.open(withQuestion(datalog.compiler(text), q).get('program')).relation(answersOf(q)).rows()));
}
heading('8. a cycle that always improves, stopped after a second');
{
  const text = 'source(a,0). edge(a,b,1). edge(b,a,-2). dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).';
  attempt('Mid, room for 64 rows', () => show(evaluate(lower(compile(text), { rows: 64 })).rows('dist')));
  const { execFileSync } = await import('node:child_process');
  attempt('database', () => { try { execFileSync(process.execPath, ['--conditions=ctk-source', '--input-type=module', '-e', `import { datalog } from ${JSON.stringify(at + '/apps/datalog/src/index.ts')}; datalog.open(datalog.compiler(${JSON.stringify(text)}).get('program'));`], { timeout: 3000, cwd: at, stdio: 'pipe' }); return 'ended'; } catch (e) { return (e as any).signal ? `still running after 3 s (${(e as any).signal})` : String((e as any).stderr).split('\n').find((l: string) => /Error/.test(l))!; } });
}
heading('9. matches in both engines, 300 random graphs, first evaluation');
{
  const { instantiate } = await import(`${at}/packages/run/src/runtime.ts`), { numbers } = await import(`${at}/apps/datalog/test/random.ts`), next = numbers(3), int = (n: number) => Math.floor(next() * n);
  let differ = 0, js = 0, linear = 0;
  for (let i = 0; i < 300; i++) {
    const n = 3 + int(6), edges = Array.from({ length: 3 * n }, () => `edge(n${int(n)},n${int(n)},${1 + int(9)}).`).join(' ');
    const p = compile(edges + ' all(X, Y, min(W)) :- edge(X, Y, W). all(X, Z, min(C + W)) :- all(X, Y, C), edge(Y, Z, W).'), a = datalog.open(p).report.components.reduce((s: number, c: any) => s + c.attempts, 0);
    const l = lower(p, { rows: 512 }), vm = instantiate({ ...l.program, ir: l.program.ir.clone() }), call = vm.call.bind(vm), inserts = new Set(l.program.ir.fns.flatMap((f: any, k: number) => f.name.startsWith('insert') ? [k] : []));
    for (const { name, row } of l.facts) vm.invoke('insert ' + name, row);
    let m = 0; vm.call = (f: number, args: any) => { if (inserts.has(f)) m++; return call(f, args); };
    vm.invoke('evaluate', []);
    if (m !== a) differ++; js += a; linear += m;
  }
  attempt('graphs with different numbers of matches', () => `${differ} of 300; database ${js}, Mid ${linear}`);
}
