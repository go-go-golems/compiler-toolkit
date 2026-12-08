// 03-compare-predefined-macros.ts — usage: node --conditions=ctk-source 03-compare-predefined-macros.ts <wasi-libc>/expected/wasm32-wasip1/predefined-macros.txt
// compare ctk-c's predefined macros with wasi-libc's expected/wasm32-wasip1/predefined-macros.txt (clang's, as
// `clang -dM -E include-all.c` prints them, wasi-libc's headers' own macros included)
import { readFileSync } from 'node:fs';
import { PREDEFINED } from '../../../../../../apps/c/src/pp.ts';
const file = process.argv[2];
const clang = new Map<string, string>();
for (const l of readFileSync(file, 'utf8').split('\n')) {
  const m = /^#define (\w+)(?:\([^)]*\))? ?(.*)$/.exec(l);
  if (m) clang.set(m[1], m[2]);
}
const compilerOnly = [...clang.keys()].filter(k => /^__/.test(k) && !/^__(NEED|DEFINED|wasi_|WASI|header|STDC_IEC|STDC_ISO)/.test(k));
const missing = compilerOnly.filter(k => !(k in PREDEFINED));
const differ = compilerOnly.filter(k => k in PREDEFINED && PREDEFINED[k] !== clang.get(k));
console.log('clang __ macros', compilerOnly.length, 'missing in ctk-c', missing.length);
console.log(missing.join(' '));
console.log('differ:');
for (const k of differ) console.log(`  ${k}: clang ${clang.get(k)} | ctk-c ${PREDEFINED[k]}`);
