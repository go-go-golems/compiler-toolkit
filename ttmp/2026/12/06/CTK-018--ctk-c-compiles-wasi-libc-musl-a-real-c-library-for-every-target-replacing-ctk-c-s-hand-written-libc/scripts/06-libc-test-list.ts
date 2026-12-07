// 06-libc-test-list.ts — wasi-libc's test suite for wasm32-wasip1 as its CMake build evaluates it, written as
// apps/c/libc/tests.json for ctk-c's harness (apps/c/libc/test.ts). The build directory is a configure-only CMake run
// of the pinned wasi-libc with tests on (nothing built, nothing downloaded: ENGINE=/bin/true), e.g.
//
//   cmake -G Ninja -DCMAKE_C_COMPILER=clang-18 -DTARGET_TRIPLE=wasm32-wasip1 -DBUILD_SHARED=OFF -DBINDINGS_TARGET=OFF \
//     -DBUILD_TESTS=ON -DENGINE=/bin/true -DCMAKE_EXPORT_COMPILE_COMMANDS=ON <wasi-libc>
//   ctest --test-dir test --show-only=json-v1 > tests.json
//   node 06-libc-test-list.ts <build> <wasi-libc source the build used> apps/c/libc/tests.json
//
// For each test: its sources (relative to the wasi-libc or the libc-test tree), the -D and -I its compile adds, the
// link options its link adds (-l libraries, -Wl options), and how it runs (arguments, environment, a directory as /,
// the pattern its output must match). The libc-test support files every test links (src/common/*.c) are listed once.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [build, wasiSrc, out] = process.argv.slice(2);
if (!out) throw new Error('usage: node 06-libc-test-list.ts <build> <wasi-libc source> <out.json>');
const libcTest = join(build, 'test/libc-test-prefix/src/libc-test');
const rel = (f: string): { root: 'wasi-libc' | 'libc-test'; path: string } => {
  if (f.startsWith(libcTest + '/')) return { root: 'libc-test', path: f.slice(libcTest.length + 1) };
  if (f.startsWith(wasiSrc + '/')) return { root: 'wasi-libc', path: f.slice(wasiSrc.length + 1) };
  throw new Error(`a source outside both trees: ${f}`);
};
const ctest = JSON.parse(readFileSync(join(build, 'tests.json'), 'utf8')) as {
  tests: { name: string; command: string[]; properties?: { name: string; value: unknown }[] }[];
};
const cc = JSON.parse(readFileSync(join(build, 'compile_commands.json'), 'utf8')) as { file: string; command: string; output: string }[];
const ninja = readFileSync(join(build, 'build.ninja'), 'utf8');
const COMMON = new Set(['-DNDEBUG']);
const support = new Map<string, unknown>();
const tests: unknown[] = [];
for (const t of ctest.tests) {
  if (t.name.startsWith('setup_') || t.name.startsWith('cleanup_')) continue;
  const prop = (n: string) => t.properties?.find(p => p.name === n)?.value;
  // the command: the engine, its options, the module, the program's arguments
  const cmd = t.command.slice(1);
  const at = cmd.findIndex(a => a.endsWith(`/${t.name}`));
  const opts = cmd.slice(0, at),
    argv = cmd.slice(at + 1);
  const env: string[] = [];
  let fs = false,
    invoke: string | null = null,
    exceptions = false,
    network = false;
  for (let i = 0; i < opts.length; i++) {
    if (opts[i] === '--dir') (fs = true), i++;
    else if (opts[i] === '--env') env.push(opts[++i]);
    else if (opts[i].startsWith('--invoke=')) invoke = opts[i].slice('--invoke='.length);
    else if (opts[i] === '--wasm' && opts[i + 1] === 'exceptions') (exceptions = true), i++;
    else if (opts[i].startsWith('-W')) continue; // wasmtime's own limits (a timeout)
    else if (opts[i].startsWith('-Sinherit-network')) network = true;
    else throw new Error(`${t.name}: engine option ${opts[i]}`);
  }
  const sources: unknown[] = [];
  for (const c of cc.filter(c => c.output.startsWith(`test/CMakeFiles/${t.name}.dir/`))) {
    const words = c.command.split(/\s+/);
    const defines = words.filter(w => w.startsWith('-D') && !COMMON.has(w)).map(w => w.slice(2));
    const includes = words.filter(w => w.startsWith('-I')).map(w => rel(w.slice(2)));
    const s = { ...rel(c.file), defines, includes };
    if (/\/src\/common\/[a-z0-9]+\.c$/.test(c.file)) support.set(s.path, s);
    else sources.push(s);
  }
  const i = ninja.indexOf(`build test/${t.name}:`);
  const block = ninja.slice(i, ninja.indexOf('\n\n', i));
  const flags = (/LINK_FLAGS = (.*)/.exec(block)?.[1] ?? '').split(/\s+/);
  const link = flags.filter(f => /^-l/.test(f) || /^-Wl,/.test(f));
  tests.push({
    name: t.name,
    sources,
    ...(link.length ? { link } : {}),
    ...(argv.length ? { argv } : {}),
    ...(env.length ? { env } : {}),
    ...(fs ? { fs } : {}),
    ...(invoke ? { invoke } : {}),
    ...(exceptions ? { setjmp: true } : {}),
    ...(network ? { network: true } : {}),
    ...(prop('PASS_REGULAR_EXPRESSION') ? { pass: prop('PASS_REGULAR_EXPRESSION') } : {}),
  });
}
// wasi-libc's CI registers test/src/setjmp.c only with clang newer than 20 (Wasm exceptions); clang 18 here leaves
// it out. ctk-c lowers setjmp itself, so the test belongs in its list: added as CI's build has it
if (!tests.some(t => (t as { name: string }).name === 'setjmp.wasm')) {
  const hello = cc.find(c => c.output.startsWith('test/CMakeFiles/hello.wasm.dir/') && c.file.endsWith('/hello.c'))!;
  const includes = hello.command.split(/\s+/).filter(w => w.startsWith('-I')).map(w => rel(w.slice(2)));
  tests.push({ name: 'setjmp.wasm', sources: [{ root: 'wasi-libc', path: 'test/src/setjmp.c', defines: [], includes }], setjmp: true });
}
const json = [
  '{',
  `  "comment": "wasi-libc's wasm32-wasip1 tests (its test/CMakeLists.txt as CMake evaluates it), written by CTK-018 scripts/06-libc-test-list.ts; libc-test paths are relative to the libc-test tree, the others to wasi-libc's",`,
  `  "support": ${JSON.stringify([...support.values()])},`,
  '  "tests": [',
  tests.map(t => '    ' + JSON.stringify(t)).join(',\n'),
  '  ]',
  '}',
].join('\n');
writeFileSync(out, json + '\n');
console.log(`${tests.length} tests, ${support.size} support files -> ${out}`);
