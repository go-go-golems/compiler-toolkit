// 05-feasibility.ts — CTK-JS-016 design: does each candidate real program run on apps/js today? For each, the program
// is made (an Octane file with the shim and its check, or a driver bundled with the ladder's packages), captured under
// node v22.23.5, translated and interpreted on ign, compiled whole (inline caches on) and run on each engine; every
// output is compared with node's. Small sizes: this is about what works, not about time.
//
//   node --conditions=ctk-source --stack-size=4000 05-feasibility.ts OCTANE_DIR WORK [program…] [--engines mid,wasm,native] [--out FILE.json]
//
// OCTANE_DIR is 04-fetch-octane.sh's directory. The ladder's packages come from apps/js/ladder (fetchLadder).

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Console } from 'node:console';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { capture, compileWhole, HostRuntime, importProgram, isInternal, runWhole, translate } from '@go-go-golems/ctk-js';
import type { WholeEngine } from '@go-go-golems/ctk-js';
import { fetchLadder } from '../../../../../../apps/js/ladder/fetch.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROGRAMS = join(HERE, 'programs');
const args = process.argv.slice(2);
const opt = (n: string): string | undefined => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const [octane, work] = args;
const named = args.slice(2).filter((a, i, all) => !a.startsWith('--') && !['--engines', '--out'].includes(all[i - 1]));
const engines = (opt('--engines') ?? 'mid,wasm,native').split(',') as WholeEngine[];
mkdirSync(work, { recursive: true });

interface Candidate {
  name: string;
  kind: 'octane' | 'bundle';
  /** constants put before the program */
  consts: Record<string, number | string>;
}
const modules = fetchLadder({ offline: false });
const CANDIDATES: Candidate[] = [
  { name: 'richards', kind: 'octane', consts: { N: 1 } },
  { name: 'deltablue', kind: 'octane', consts: { N: 1 } },
  { name: 'navier-stokes', kind: 'octane', consts: { N: 1 } },
  { name: 'splay', kind: 'octane', consts: { N: 1 } },
  { name: 'crypto', kind: 'octane', consts: { N: 1 } },
  { name: 'acorn-parse', kind: 'bundle', consts: { N: 1, INPUT: readFileSync(join(modules, 'acorn/dist/acorn.js'), 'utf8') } },
  { name: 'react-ssr', kind: 'bundle', consts: { N: 1, R: 50 } },
  { name: 'semver-many', kind: 'bundle', consts: { N: 1, K: 200 } },
  { name: 'picomatch-many', kind: 'bundle', consts: { N: 1, K: 300 } },
  { name: 'cookie-many', kind: 'bundle', consts: { N: 1, K: 300 } },
];

const prelude = (c: Candidate) => Object.entries(c.consts).map(([k, v]) => `const ${k} = ${JSON.stringify(v)};`).join('\n') + '\n';
function make(c: Candidate): string {
  const file = join(work, `${c.name}.js`);
  if (c.kind === 'octane') {
    const parts = [prelude(c), readFileSync(join(PROGRAMS, 'octane-shim.js'), 'utf8'), readFileSync(join(octane, `${c.name}.js`), 'utf8'), readFileSync(join(PROGRAMS, `${c.name}.check.js`), 'utf8'), readFileSync(join(PROGRAMS, 'octane-run.js'), 'utf8')];
    writeFileSync(file, parts.join('\n'));
    return file;
  }
  // the driver is copied out of the repository first, as the ladder does (ladder.ts: bundle): from its own directory
  // esbuild would resolve a package in the repository's node_modules (acorn 8.19.0) or a home directory's before nodePaths
  const entry = join(work, `${c.name}.driver.js`);
  copyFileSync(join(PROGRAMS, `${c.name}.driver.js`), entry);
  buildSync({ entryPoints: [entry], absWorkingDir: work, bundle: true, platform: 'node', format: 'iife', nodePaths: [modules], outfile: file, logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' }, alias: { 'react-dom-server-legacy': join(modules, 'react-dom/cjs/react-dom-server-legacy.node.production.js') }, banner: { js: prelude(c) } });
  return file;
}

const first = (s: string) => String(s).split('\n')[0].slice(0, 300);
function differ(got: string, want: string): string {
  const a = got.split('\n'), b = want.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `line ${i + 1}: ${JSON.stringify((a[i] ?? '<nothing>').slice(0, 160))} vs node ${JSON.stringify((b[i] ?? '<nothing>').slice(0, 160))}`;
  return 'same lines';
}

const results: Record<string, unknown>[] = [];
for (const c of CANDIDATES.filter(c => !named.length || named.includes(c.name))) {
  const r: Record<string, unknown> = { name: c.name };
  results.push(r);
  const t = () => performance.now();
  try {
    const file = make(c);
    r.bytes = readFileSync(file).length;
    let t0 = t();
    const cap = capture(file, { timeout: 600000 });
    r.captureMs = Math.round(t() - t0);
    r.node = first(cap.stdout);
    if (cap.status !== 0) throw new Error(`node exited with ${cap.status}: ${first(cap.stderr)}`);
    const program = importProgram(cap.listing, readFileSync(file, 'utf8'));
    const { module, skipped } = translate(program);
    r.functions = program.functions.size;
    r.untranslated = skipped.length;
    r.untranslatedWhy = [...new Set(skipped.map(s => first(s.error.message).replace(/^.*? @\d+: /, '')))].slice(0, 5);
    let out = '';
    const sink = new Writable({ write(chunk, _e, done) { out += chunk; done(); } });
    t0 = t();
    try {
      new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } })).runMain(text => (out += text));
      r.ign = out === cap.stdout ? 'pass' : `fail: ${differ(out, cap.stdout)}`;
    } catch (e) {
      r.ign = `error: ${isInternal(e) ? 'internal: ' : ''}${first(String(e))}`;
    }
    r.ignMs = Math.round(t() - t0);
    t0 = t();
    const p = compileWhole(module);
    r.compileWholeMs = Math.round(t() - t0);
    r.compiled = p.compiled.length;
    r.rejected = p.rejected.size;
    if (p.rejected.size || skipped.length) {
      const ops = new Map<string, number>();
      for (const why of p.rejected.values()) {
        const op = /(?:^|: )(\S+)(?: \S+)? is not compiled yet/.exec(why)?.[1] ?? why.slice(0, 80);
        ops.set(op, (ops.get(op) ?? 0) + 1);
      }
      r.rejectedBy = [...ops].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ×${n}`);
      r.rejectedExample = [...p.rejected].slice(0, 3).map(([f, why]) => `${f}: ${first(why)}`);
      continue;
    }
    r.midValues = p.ir.fns.reduce((n, f) => n + f.size, 0);
    for (const e of engines) {
      t0 = t();
      try {
        const w = runWhole(p, e, { timeout: 600000 });
        r[e] = w.stdout === cap.stdout && w.code === 0 ? 'pass' : `fail: exit ${w.code}, ${differ(w.stdout, cap.stdout)}; ${first(w.stderr)}`;
      } catch (x) {
        r[e] = `error: ${first(String(x))}`;
      }
      r[`${e}Ms`] = Math.round(t() - t0);
    }
  } catch (e) {
    r.error = first(String((e as Error)?.stack ?? e));
  } finally {
    console.log(JSON.stringify(r));
  }
}
const out = opt('--out');
if (out) writeFileSync(out, JSON.stringify(results, null, 1));
