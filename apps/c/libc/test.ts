// libc/test.ts — wasi-libc's own test suite for wasm32-wasip1 (libc/tests.json: the tests its CI builds and runs,
// libc-test's functional ones and wasi-libc's), compiled by ctk-c and linked with wasi-libc (libc/library.ts), run
// natively by default. A test passes as in wasi-libc's CI (wasmtime under ctest): it exits with 0, and its output
// matches the test's pattern when it has one. Every test of the list passes with clang in that CI.
//
//   node --conditions=ctk-source --stack-size=4000 libc/test.ts [--only REGEX] [--engines native,interp,rv32emu]
//        [--json FILE] [--list-items]
//
// --json writes every outcome. For tools/gate (and gated), the job contract of apps/wasm's items.ts: an item is a test
// on an engine, `<engine>/<test>` keyed by the engine; GATED_ITEMS runs only those (each test compiled once for every
// engine that wants it), GATED_RESULTS gets a line per run as it ends; --list-items prints the items.
//
// Engines: native (x86-64, ctk-run's native WASI host) by default; interp (mid's interpreter) and rv32emu only when asked.
// How each test runs: its arguments, its environment, an empty directory as its "/" when it uses files. Its link
// options: `-l` libraries are in ctk-c's default set already; `-Wl,--export=F` with an entry point other than _start
// (`invoke`) is a start unit that calls F; `--stack-first` and `--initial-memory` have no ctk-c equivalent (ctk-c's
// memory starts with the data, then the stack: noted in the result).

import { outputText, memFS } from '@go-go-golems/ctk-run/wasi';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Items, printItems } from '@go-go-golems/ctk-wasm/items';
import { compileProgram, CError } from '../src/index.ts';
import type { SourceFile } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { LIBC_TEST, sourceDir, WASI_LIBC } from './fetch.ts';
import { LIBC_BUILD_DIR } from './members.ts';
import { wasiLibc } from './library.ts';

interface Src {
  root: 'wasi-libc' | 'libc-test';
  path: string;
  defines: string[];
  includes: { root: 'wasi-libc' | 'libc-test'; path: string }[];
}
export interface LibcTest {
  name: string;
  sources: Src[];
  link?: string[];
  argv?: string[];
  env?: string[];
  fs?: boolean;
  invoke?: string;
  setjmp?: boolean;
  network?: boolean;
  pass?: string;
}
export interface TestList {
  support: Src[];
  tests: LibcTest[];
}

export function testList(): TestList {
  return JSON.parse(readFileSync(join(LIBC_BUILD_DIR, 'tests.json'), 'utf8')) as TestList;
}

export interface Outcome {
  name: string;
  engine: string;
  pass: boolean;
  /** why it failed (the compile error, the exit code and the output's end), or a note on a passing one */
  detail?: string;
}

const ENGINES = ['native', 'interp', 'rv32emu'];

/** compile one test with ctk-c and wasi-libc */
export function buildTest(t: LibcTest, list: TestList) {
  const roots = { 'wasi-libc': sourceDir(WASI_LIBC), 'libc-test': sourceDir(LIBC_TEST) };
  const lib = wasiLibc();
  const files: SourceFile[] = [...t.sources, ...list.support].map(s => {
    const path = join(roots[s.root], s.path);
    return { path, text: readFileSync(path, 'latin1') };
  });
  const exp = t.link?.find(l => l.startsWith('-Wl,--export='))?.slice('-Wl,--export='.length);
  if (t.invoke) {
    if (t.invoke !== exp) throw new Error(`${t.name}: invokes ${t.invoke}, exports ${exp}`);
    // wasmtime --invoke=F: F is the entry point, as _start would be
    files.push({ path: '<ctk-c invoke>', text: `void ${t.invoke}(void);\n__attribute__((export_name("_start"))) void _start(void) { ${t.invoke}(); }\n` });
  }
  const includes = [...new Set(t.sources.flatMap(s => s.includes.map(i => join(roots[i.root], i.path))))];
  const defines: Record<string, string> = { NDEBUG: '1' };
  for (const s of t.sources)
    for (const d of s.defines) {
      const eq = d.indexOf('=');
      defines[eq < 0 ? d : d.slice(0, eq)] = eq < 0 ? '1' : d.slice(eq + 1);
    }
  return compileProgram(files, { resolve: fileResolver(includes, { system: lib.include }), libc: lib, defines }).program;
}

function main(argv: string[]): number {
  const arg = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : null);
  const only = arg('--only') ? new RegExp(arg('--only')!) : null;
  const engines = (arg('--engines') ?? 'native').split(',');
  for (const e of engines) if (!ENGINES.includes(e)) throw new Error(`unknown engine ${e} (${ENGINES.join(', ')})`);
  const list = testList();
  const all = list.tests.filter(t => !only || only.test(t.name));
  const item = (engine: string, t: LibcTest) => `${engine}/${t.name}`;
  if (argv.includes('--list-items')) {
    printItems(engines.flatMap(e => all.map(t => item(e, t))));
    return 0;
  }
  const items = Items.fromEnv();
  items.unknown(engines.flatMap(e => all.map(t => item(e, t))), i => i.split('/')[0]!);
  const host = engines.includes('native') ? buildWasiHost() : null;
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-libc-test-'));
  const outcomes: Outcome[] = [];
  const t0 = Date.now();
  try {
    for (const t of all) {
      const mine = engines.filter(e => items.wants(item(e, t)));
      if (!mine.length) continue;
      let prog;
      const c0 = performance.now();
      try {
        prog = buildTest(t, list);
      } catch (e) {
        const msg = e instanceof CError ? e.message.split('\n')[0] : `INTERNAL: ${String((e as Error).stack ?? e).split('\n').slice(0, 3).join(' | ')}`;
        for (const engine of mine) {
          outcomes.push({ name: t.name, engine, pass: false, detail: `compile: ${msg}` });
          items.record({ item: item(engine, t), key: engine, outcome: 'fail', ms: performance.now() - c0, error: `compile: ${msg}` });
        }
        console.log(`FAIL ${t.name} (compile): ${msg}`);
        continue;
      }
      const note = t.link?.some(l => /--stack-first|--initial-memory/.test(l)) ? 'link options --stack-first/--initial-memory not applied' : undefined;
      for (const engine of mine) {
        const r0 = performance.now();
        const args = [t.name, ...(t.argv ?? [])];
        let code: number, out: string, signal: string | null = null;
        if (engine === 'native') {
          const so = join(work, t.name.replace(/\.wasm$/, '.so'));
          compileNative(prog, so);
          const dir = t.fs ? mkdtempSync(join(work, 'fs-')) : undefined;
          const r = outputText(runNative(host!, so, args, { dir, env: t.env, timeout: 20000 }), 'latin1');
          (code = r.code), (out = r.stdout + r.stderr), (signal = r.signal);
        } else {
          const opts = { args, env: t.env ?? [], fs: t.fs ? memFS() : undefined, write: undefined };
          const r = engine === 'rv32emu' ? outputText(runRv32Emu(prog, opts), 'latin1') : outputText(runWasi(prog, opts), 'latin1');
          (code = r.code), (out = r.stdout + r.stderr);
        }
        const pass = code === 0 && !signal && (!t.pass || new RegExp(t.pass).test(out));
        const tail = out.length > 400 ? '…' + out.slice(-400) : out;
        outcomes.push({ name: t.name, engine, pass, ...(pass ? (note ? { detail: note } : {}) : { detail: `exit ${code}${signal ? ` (${signal})` : ''}: ${tail.trim()}` }) });
        items.record({ item: item(engine, t), key: engine, outcome: pass ? 'pass' : 'fail', ms: performance.now() - r0, ...(pass ? {} : { error: `exit ${code}${signal ? ` (${signal})` : ''}: ${tail.trim()}` }) });
        console.log(`${pass ? 'pass' : 'FAIL'} ${t.name} [${engine}]${pass ? '' : `: exit ${code}${signal ? ` ${signal}` : ''} ${JSON.stringify(tail.trim().split('\n').slice(-3).join(' | '))}`}`);
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  for (const engine of engines) {
    const mine = outcomes.filter(o => o.engine === engine);
    console.log(`${engine}: ${mine.filter(o => o.pass).length} of ${mine.length} pass`);
  }
  console.log(`(${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  const json = arg('--json');
  if (json) writeFileSync(json, JSON.stringify(outcomes, null, 1) + '\n');
  return outcomes.every(o => o.pass) ? 0 : 1;
}

if (process.argv[1] && process.argv[1].endsWith('libc/test.ts')) process.exitCode = main(process.argv.slice(2));
