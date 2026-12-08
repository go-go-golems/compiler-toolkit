// 24-sjlj-overhead.ts — CTK-011 P2: what setjmp/longjmp support costs a program that uses it. 24-sjlj-overhead/
// callheavy.c is built four ways by ctk-c (hosted, WASI): its error path exits (no longjmp: no flag tests) or longjmps
// (-DSJLJ: every call to a function that may unwind tests the flag), and the VM's rounds run directly or each inside a
// protected call (-DPCALL: a setjmp per call, as lua_pcall). The error never happens, so each pair does the same work.
// Per build: module bytes, static wasm instructions, flag tests (`global.get 2; br_if`), and on the RV32 emulator with
// the P4 cycle model (apps/c/src/rv32emu.ts, `model: true`: CTK-007's model, the board's memory map) the retired
// instructions and cycles; the output must be the same in each pair.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--O0] [--goto-all] [--out FILE.json]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../../../../../../apps/c/src/index.ts';
import type { CompileOptions } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runRv32Emu } from '../../../../../../apps/c/src/rv32emu.ts';
import { decode } from '../../../../../../apps/wasm/src/binary.ts';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '24-sjlj-overhead', 'callheavy.c');
const argv = process.argv.slice(2);
const base: CompileOptions = { ...(argv.includes('--O0') ? { opt: 0 } : {}), ...(argv.includes('--goto-all') ? { gotoAll: true } : {}) };
const outFile = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : '';

/** static wasm instructions, and the flag tests among them (a `global.get 2` directly before a `br_if`) */
function shape(bytes: Uint8Array) {
  const m = decode(bytes);
  let instrs = 0;
  let tests = 0;
  const walk = (xs: readonly any[]) => {
    xs.forEach((x, i) => {
      instrs++;
      if (x.op === 'global.get' && x.x === 2 && xs[i + 1]?.op === 'br_if') tests++;
      if (Array.isArray(x.body)) walk(x.body);
      if (Array.isArray(x.else)) walk(x.else);
    });
  };
  for (const f of m.codes) walk(f.body);
  return { bytes: bytes.length, instrs, tests, globals: m.globals.length };
}

const builds: [string, Record<string, string>][] = [
  ['exit', {}],
  ['longjmp', { SJLJ: '1' }],
  ['exit, pcall', { PCALL: '1' }],
  ['longjmp, pcall', { SJLJ: '1', PCALL: '1' }],
];
const rows: Record<string, unknown>[] = [];
for (const [name, defines] of builds) {
  const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: fileResolver([], { hosted: true }), libc: libcSources(), defines, ...base });
  const run = runRv32Emu(r.bytes, { model: true });
  rows.push({ name, ...shape(r.bytes), codeBytes: run.codeBytes, instret: run.instret, cycles: run.cycles, code: run.code, stdout: run.stdout.trim() });
  console.error(`${name}: ${run.stdout.trim()} [exit ${run.code}]`);
}
const pct = (a: number, b: number) => `${(((a - b) / b) * 100).toFixed(2)}%`;
console.log(`callheavy.c, ctk-c ${argv.filter(a => a !== '--out' && a !== outFile).join(' ') || '-O1'}, RV32 on the P4 cycle model`);
console.log('| build | wasm bytes | wasm instrs | flag tests | RV32 code bytes | instret | cycles | instret vs exit | cycles vs exit |');
console.log('|---|--:|--:|--:|--:|--:|--:|--:|--:|');
for (let i = 0; i < rows.length; i++) {
  const r = rows[i] as any;
  const b = rows[i & ~1] as any;
  if (r.stdout !== b.stdout || r.code !== 0) throw new Error(`${r.name}: output ${r.stdout} [exit ${r.code}], expected ${b.stdout} [exit 0]`);
  console.log(`| ${r.name} | ${r.bytes} | ${r.instrs} | ${r.tests} | ${r.codeBytes} | ${r.instret} | ${Math.round(r.cycles)} | ${i & 1 ? pct(r.instret, b.instret) : ''} | ${i & 1 ? pct(r.cycles, b.cycles) : ''} |`);
}
if (outFile) writeFileSync(outFile, JSON.stringify(rows, null, 1));
