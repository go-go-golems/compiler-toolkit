// Times for uu (gate/77-speed.ts), and what is needed for them.
//   node 04-speed.ts before [COMMIT]     sources/before: the app without tables. It is only there for the request, and not committed
//   node --conditions=ctk-source --stack-size=4000 04-speed.ts paths [quick]
//   node --conditions=ctk-source --stack-size=4000 04-speed.ts seven
// paths: all paths in the random graphs that apps/datalog is timed with (CTK-DATALOG-002, scripts/workloads.ts), in both systems.
// seven: the seven programs, which have no tables, with the app before this ticket and now, in turns.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [what = 'paths', ...rest] = process.argv.slice(2), here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const row = (...cells: (string | number)[]) => console.log(`| ${cells.join(' | ')} |`), head = (...cells: string[]) => { row(...cells); console.log(`|---${'|---:'.repeat(cells.length - 1)}|`); };
const least = (n: number, f: () => number) => Math.min(...Array.from({ length: n }, f)), ms = (x: number) => x.toPrecision(3);
const timed = (f: () => unknown) => { const t = performance.now(); f(); return performance.now() - t; };

if (what === 'before') {
  const [commit = 'ff80425'] = rest, to = here('../sources/before');
  rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
  execFileSync('bash', ['-c', 'git -C "$1" archive "$2:apps/prolog/src" | tar -x -C "$3"', 'bash', execFileSync('git', ['-C', here('.'), 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim(), commit, to]);
} else if (what === 'paths') {
  const { graph } = await import('../../../23/CTK-DATALOG-002--datalog-updates-in-linear-memory/scripts/workloads.ts');
  const { datalog } = await import('@go-go-golems/ctk-datalog'), { open, withMid } = await import('@go-go-golems/ctk-datalog/mid');
  const { engines, optimize, prolog } = await import('../../../../../../apps/prolog/src/index.ts'), { TABLES } = await import('../../../../../../apps/prolog/src/machine.ts'), { HASHED } = await import('../../../../../../apps/prolog/src/tables.ts');
  const FORMS = {
    'path(X, Y), edge(Y, Z)': 'path(X, Y) :- edge(X, Y). path(X, Z) :- path(X, Y), edge(Y, Z).',
    'edge(X, Y), path(Y, Z)': 'path(X, Y) :- edge(X, Y). path(X, Z) :- edge(X, Y), path(Y, Z).',
    'path(X, Y), path(Y, Z)': 'path(X, Y) :- edge(X, Y). path(X, Z) :- path(X, Y), path(Y, Z).',
  } as const, [LEFT, RIGHT, TWICE] = Object.keys(FORMS) as (keyof typeof FORMS)[];
  const runs = rest[0] === 'quick' ? 2 : 7, sizes: [keyof typeof FORMS, number][] = rest[0] === 'quick' ? [[LEFT, 200], [TWICE, 100]] : [[LEFT, 400], [RIGHT, 400], [LEFT, 1000], [RIGHT, 1000], [TWICE, 200]];
  console.log(`ms for all paths, the best of ${runs} runs. Twice as many edges as nodes. Each run begins with empty tables and relations. Datalog: the time in the generated code, which has the edges already.\n`);
  head('The recursive rule', 'nodes', 'paths', 'Datalog, WebAssembly', 'Prolog: `path(_, _)`, WebAssembly', 'machine code', '`node(X), path(X, _)`, WebAssembly', 'machine code', 'the same with `:- table edge/2`', 'tables', 'waiting goals', 'rows handed over');
  for (const [form, nodes] of sizes) {
    const facts = graph(nodes, 2 * nodes, 0).facts('path, linear'), all = Array.from({ length: nodes }, (_, i) => `node(n${i}).`).join('\n');
    const lowered = withMid(datalog.compiler(facts + FORMS[form])).get('mid'), count = open(lowered).relation('path').size, theirs = least(runs, () => open(lowered).report.ms);
    const ours = (directive: string, query: string, engine: 'wasm' | 'native') => {
      const c = prolog.open(`${directive}\n${facts}\n${all}\n${FORMS[form]}`, { compile: { storeBytes: 512 << 20 } }).compile(query);
      optimize(c);
      const e = engines[engine](c.program, c.at.end), word = (x: number) => e.memory().getInt32(c.at.tables + x, true);
      e.bench(1);                                         // the first run also gets the pages of the memory
      const best = least(runs, () => timed(() => e.bench(1))), seen = [word(TABLES.goals + HASHED.count), word(TABLES.waits), word(TABLES.handed)];
      e.close();
      return { best, seen };
    };
    const [once, each] = [':- table path/2.', ':- table path/2.'].map((d, i) => (['wasm', 'native'] as const).map(e => ours(d, ['path(_, _), fail', 'node(X), path(X, _), fail'][i], e)));
    const indexed = ours(':- table path/2, edge/2.', 'node(X), path(X, _), fail', 'wasm');
    row('`' + form + '`', nodes, count, ms(theirs), ...[...once, ...each, indexed].map(r => ms(r.best)), ...each[0].seen);
  }
} else {
  const before = await import('../sources/before/index.ts' as string) as typeof import('../../../../../../apps/prolog/src/index.ts'), now = await import('../../../../../../apps/prolog/src/index.ts');
  const { PROGRAMS } = await import('../../../../../../apps/prolog/bench/programs.mjs'), { load } = await import('../../../../../../apps/prolog/test/reference.ts');
  const { buildHost, buildRuntime, compileToSo } = await import('../../../../../../packages/run/src/native/build.ts');
  const VERSIONS = [before, now], names = Object.keys(PROGRAMS), median = (xs: number[]) => { const k = xs.length >> 1; xs.sort((a, b) => a - b); return xs.length % 2 ? xs[k] : (xs[k - 1] + xs[k]) / 2; };
  const made = (name: string, m: typeof now) => {
    const { p, q, all } = (PROGRAMS as Record<string, { p: string; q: string; all?: boolean }>)[name], { clauses, goals } = load(p, all ? q.replace(/\.$/, ', fail.') : q), c = m.compile(clauses.map(({ head, body }) => ({ head, body })), goals);
    m.optimize(c);
    return c;
  };
  if (what === 'best') {                                  // one version as WebAssembly: µs for one round, the best of 12
    const [name, version] = rest, e = now.engines.wasm(made(name, VERSIONS[+version]).program, 0);
    let n = 1;
    while (timed(() => e.bench(n)) < 20) n *= 2;
    console.log(least(12, () => timed(() => e.bench(n))) / n * 1000);
    process.exit(0);
  }
  const dir = mkdtempSync(join(tmpdir(), 'prolog-004-')), hex = (s: string) => Buffer.from(s).toString('hex');
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(1));
  buildRuntime(dir);
  const host = buildHost(dir);
  console.log('µs for one round. Machine code: the best of 12. WebAssembly: four processes for each version, and their medians.\n');
  head('Engine', 'Program', 'before', 'now', 'now / before');
  for (const name of names) {
    const [a, b] = VERSIONS.map((m, i) => { const so = join(dir, `${name}-${i}.so`); compileToSo(made(name, m).program, so, dir); return { so, best: Infinity }; });
    const time = (so: string, n: number) => timed(() => { const { stdout, stderr } = spawnSync(host, { input: `instantiate 0 ${so}\ninvoke 0 ${hex('bench')} ${n.toString(16)}\n`, encoding: 'utf8' }); if (!/^ok/m.test(stdout)) throw Error(stdout + stderr); });
    let n = 1;
    while (time(a.so, n) < 40) n *= 2;
    const start = least(20, () => time(a.so, 0));         // what the process takes to start
    for (let i = 0; i < 24; i++) { const r = i % 2 ? a : b; r.best = Math.min(r.best, (time(r.so, n) - start) / n * 1000); }
    row('native', name, ms(a.best), ms(b.best), (b.best / a.best).toFixed(3));
  }
  for (const name of names) {
    const of: number[][] = [[], []];
    for (let i = 0; i < 8; i++) { const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', here('04-speed.ts'), 'best', name, String(i % 2)], { encoding: 'utf8' }); if (r.status) throw Error(r.stderr); of[i % 2].push(+r.stdout); }
    const [a, b] = of.map(median);
    row('wasm', name, ms(a), ms(b), (b / a).toFixed(3));
  }
}
