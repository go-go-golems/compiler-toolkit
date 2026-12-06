// 22-emscripten-sjlj.ts — CTK-011 P2: Emscripten's setjmp/longjmp tests, compiled by ctk-c and run on the
// interpreter, x86-64 and the RV32 emulator. The tests are those of test/core whose names contain setjmp or longjmp and that are C (the .cpp ones test
// C++ exceptions with longjmp, out of ctk-c's scope), with their .out expectations, and the two that test_core.py
// writes inline (test_setjmp_many at NUM = 1, 5, 20, 1000, and test_setjmp_many_2).
//
// The download is untrusted: the pinned release tarball (sha256 below) is fetched into $CTK_THIRD_PARTY (default
// <repo>/../_third_party), refused if its sha256 differs, and only test/core and test/test_core.py are extracted, with
// tar, into a new directory. The tests are read and compiled by ctk-c and run only on our engines (the interpreter, the
// x86-64 backend's sandboxed module, the RV32 emulator) and wazero; never natively, and none of Emscripten's scripts runs
// (test_core.py is read as text for the inline sources and which tests expect a non-zero exit).
//
// A test passes as Emscripten's own runner decides (do_run: the expected text is contained in the output), with the
// exit code it asserts (0, or non-zero with assert_returncode=NON_ZERO). The headers the tests include from Emscripten
// (emscripten.h, emscripten/stack.h, emscripten/console.h, malloc.h) come from the small shim in 22-emscripten-shim/.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--engines interp,native,rv32emu (wazero: also accepted; CTK-011 stopped work on it)] [--jobs 4]
//        [--out FILE.json] [--configs O1,O0,goto]

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CError, compileProgram } from '../../../../../../apps/c/src/index.ts';
import type { CompileOptions } from '../../../../../../apps/c/src/index.ts';
import { decodeSource } from '../../../../../../apps/c/src/pp.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runEngine } from '../../../05/CTK-008--apps-c-a-c-compiler-on-the-toolkit-c-to-webassembly-run-by-our-wasm-compiler-x86-64-rv32-and-by-outside-engines/scripts/11-corpus.ts';
import type { Compiled, Engine, RunResult } from '../../../05/CTK-008--apps-c-a-c-compiler-on-the-toolkit-c-to-webassembly-run-by-our-wasm-compiler-x86-64-rv32-and-by-outside-engines/scripts/11-corpus.ts';

export const EMSCRIPTEN = {
  version: '7.0.2',
  url: 'https://github.com/emscripten-core/emscripten/archive/refs/tags/7.0.2.tar.gz',
  sha256: '52bd4a7334168d6a9414960a87f712d65e15a228769606c4dc804615c4325249',
  license: 'MIT / University of Illinois NCSA (Emscripten)',
};

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const third = process.env['CTK_THIRD_PARTY'] ?? resolve(repo, '../_third_party');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const engines = opt('--engines', 'interp,native,rv32emu').split(',') as Engine[];
const jobs = Math.min(4, Number(opt('--jobs', '4')));
const configs = opt('--configs', 'O1,O0,goto').split(',');

// ------------------------------------------------------------------ fetch and extract
const sha256 = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
function fetchArchive(): string {
  mkdirSync(third, { recursive: true });
  const tgz = join(third, `emscripten-${EMSCRIPTEN.version}.tar.gz`);
  if (!existsSync(tgz)) {
    console.error(`fetching ${EMSCRIPTEN.url}`);
    execFileSync('curl', ['-fsSL', '--max-time', '600', '-o', `${tgz}.part`, EMSCRIPTEN.url], { stdio: 'inherit' });
    const got = sha256(`${tgz}.part`);
    if (got !== EMSCRIPTEN.sha256) throw new Error(`${tgz}.part: sha256 ${got}, expected ${EMSCRIPTEN.sha256}; not used`);
    renameSync(`${tgz}.part`, tgz);
  }
  const got = sha256(tgz);
  if (got !== EMSCRIPTEN.sha256) throw new Error(`${tgz}: sha256 ${got}, expected ${EMSCRIPTEN.sha256}; not used`);
  return tgz;
}
function extract(tgz: string): string {
  const root = join(third, `emscripten-${EMSCRIPTEN.version}`);
  if (existsSync(join(root, 'test', 'core')) && existsSync(join(root, 'test', 'test_core.py'))) return root;
  if (existsSync(root)) throw new Error(`${root} exists but is incomplete: remove it`);
  // into a new empty directory, then moved into place (no file of the archive is executed)
  const tmp = mkdtempSync(join(third, `emscripten-${EMSCRIPTEN.version}.extract-`));
  const top = `emscripten-${EMSCRIPTEN.version}`;
  execFileSync('tar', ['-xzf', tgz, '-C', tmp, '--no-same-owner', '--no-same-permissions', `${top}/test/core`, `${top}/test/test_core.py`], { stdio: 'inherit' });
  renameSync(join(tmp, top), root);
  rmdirSync(tmp);
  return root;
}

// ------------------------------------------------------------------ the tests
interface Case {
  name: string;
  /** the source file, or the inline source */
  file: string;
  expected: string;
  nonzero: boolean;
  note: string;
}
/** what a reader of the table needs to know about a test (the shim's limits; why one fails) */
const NOTES: Record<string, string> = {
  test_setjmp_noleak: "mallinfo is the shim's (zeros): the leak check is vacuous",
  test_asyncify_longjmp: 'emscripten_sleep is a no-op (no Asyncify)',
  test_longjmp_exc: 'needs JavaScript (emscripten_run_script): out of scope',
  test_longjmp_stacked: "uses intptr_t and alloca without <stdint.h>/<alloca.h> (musl's headers leak them, ctk-c's do not); with the two includes added it passes (CTK-011 diary 03 Step 3)",
};
function cases(root: string): Case[] {
  const core = join(root, 'test', 'core');
  const py = readFileSync(join(root, 'test', 'test_core.py'), 'utf8');
  const nonzero = new Set([...py.matchAll(/do_core_test\('(test_[\w]+)\.c'[^)]*assert_returncode=NON_ZERO/g)].map(m => m[1]));
  const out: Case[] = [];
  const work = mkdtempSync(join(tmpdir(), 'ctk-emscripten-sjlj-src-'));
  for (const f of readdirSync(core).filter(f => /(setjmp|longjmp)/.test(f) && f.endsWith('.c')).sort()) {
    const name = f.replace(/\.c$/, '');
    const outFile = join(core, `${name}.out`);
    let expected: string | null = existsSync(outFile) ? readFileSync(outFile, 'latin1') : null;
    if (expected === null) {
      // test_core.py: self.do_runf('core/NAME.c', 'TEXT')
      const m = py.match(new RegExp(`do_runf\\('core/${name}\\.c', '([^']*)'`));
      if (m) expected = m[1]!;
    }
    if (expected === null) continue;
    const note = NOTES[name] ?? '';
    out.push({ name, file: join(core, f), expected, nonzero: nonzero.has(name), note });
  }
  // the inline ones: `def test_NAME(self):\n    src = r'''…'''`
  const inline = (name: string) => {
    const m = py.match(new RegExp(`def ${name}\\(self\\):\\n\\s*src = r'''([\\s\\S]*?)'''`));
    if (!m) throw new Error(`test_core.py: no inline source for ${name}`);
    return m[1]!;
  };
  for (const num of [1, 5, 20, 1000]) {
    const file = join(work, `test_setjmp_many_${num}.c`);
    writeFileSync(file, inline('test_setjmp_many').replaceAll('NUM', String(num)));
    out.push({ name: `test_setjmp_many (NUM=${num})`, file, expected: '0\n'.repeat(num), nonzero: false, note: 'inline in test_core.py' });
  }
  const file2 = join(work, 'test_setjmp_many_2.c');
  writeFileSync(file2, inline('test_setjmp_many_2'));
  out.push({ name: 'test_setjmp_many_2', file: file2, expected: 'd is at 24', nonzero: false, note: 'inline in test_core.py' });
  return out;
}

function verdict(c: Case, r: RunResult | null): string {
  if (!r) return 'no run';
  if (r.timedOut) return 'timeout';
  const text = (r.stdout + r.stderr).replace(/\r\n/g, '\n');
  const okCode = c.nonzero ? r.code !== 0 && r.code !== null : r.code === 0;
  if (!text.includes(c.expected)) return `wrong output (exit ${r.code})`;
  if (!okCode) return `wrong exit code ${r.code}`;
  return 'pass';
}

const tgz = fetchArchive();
const root = extract(tgz);
const all = cases(root);
const shim = join(here, '22-emscripten-shim');
const resolveInc = fileResolver([shim], { hosted: true });
const libc = libcSources();
const work = mkdtempSync(join(tmpdir(), 'ctk-emscripten-sjlj-'));
const CONFIG: Record<string, CompileOptions> = { O1: {}, O0: { opt: 0 }, goto: { gotoAll: true } };
const results: Record<string, Record<string, string>> = {};
for (const cfg of configs) {
  const mods: Compiled[] = all.map((c, i) => {
    try {
      const r = compileProgram([{ path: c.file, text: decodeSource(readFileSync(c.file)) }], { resolve: resolveInc, libc, ...CONFIG[cfg] });
      const wasm = join(work, `${cfg}-${i}.wasm`);
      writeFileSync(wasm, r.bytes);
      return { name: c.name, wasm, error: null };
    } catch (e) {
      const msg = e instanceof CError ? e.message.replace(dirname(c.file) + '/', '') : `internal: ${(e as Error).message}`;
      return { name: c.name, wasm: null, error: msg.split('\n')[0]! };
    }
  });
  for (const e of engines) {
    const runs = await runEngine(e, mods, () => ['prog'], { jobs, timeout: { interp: 120000, native: 60000, wazero: 60000, rv32emu: 300000 }, work });
    all.forEach((c, i) => {
      (results[c.name] ??= {})[`${e} ${cfg}`] = mods[i]!.error ? `compile error: ${mods[i]!.error}` : verdict(c, runs[i]!);
      if (process.env['SHOW'] && runs[i]) console.error(`--- ${c.name} ${e} ${cfg}\n${runs[i]!.stdout}${runs[i]!.stderr}[exit ${runs[i]!.code}]`);
    });
  }
}
const cols = configs.flatMap(cfg => engines.map(e => `${e} ${cfg}`));
console.log(`Emscripten ${EMSCRIPTEN.version} (sha256 ${EMSCRIPTEN.sha256.slice(0, 12)}…), ${all.length} tests × ${cols.length} runs`);
console.log(`| test | ${cols.join(' | ')} | note |`);
console.log(`|---|${cols.map(() => '---').join('|')}|---|`);
for (const c of all) console.log(`| ${c.name} | ${cols.map(k => results[c.name]![k]).join(' | ')} | ${c.note} |`);
const passed = all.filter(c => cols.every(k => results[c.name]![k] === 'pass')).length;
console.log(`${passed}/${all.length} pass on every engine and configuration`);
const outFile = opt('--out', '');
if (outFile) writeFileSync(outFile, JSON.stringify({ emscripten: EMSCRIPTEN, results }, null, 1));
