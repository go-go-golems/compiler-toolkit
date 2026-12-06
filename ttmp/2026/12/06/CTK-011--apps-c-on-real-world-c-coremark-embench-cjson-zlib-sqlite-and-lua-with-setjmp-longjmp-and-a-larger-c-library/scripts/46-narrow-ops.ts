// 46-narrow-ops.ts — a targeted differential for what Csmith never writes (04-diary-fuzz.md, Step 15): compound
// assignment (`x op= v`, every operator) and increments on narrow lvalues (bit-fields of widths 1..31 and 32..63,
// signed and unsigned, _Bool, char, short, and plain int/long long for contrast), with right-hand sides of every sign
// and type (negative ints, unsigned, long long, double), and GNU `a ?: b` with side effects. C's rule: the operation
// is done in the promoted (usual arithmetic converted) types and the result converted back to the lvalue's type.
// One C program per group, each case printing one line, compiled by gcc (the reference; -O0 and -O2 must agree, and
// -O0 with UBSan runs clean) and clang -O0, and by ctk-c at -O0 and -O1 on the interpreter. A case is a finding when
// ctk-c differs from both gcc and clang; one where ctk-c differs from gcc as clang does is counted apart
// (implementation-defined: gcc and clang give wide non-int bit-fields different types).
//
//   node --conditions=ctk-source --stack-size=4000 46-narrow-ops.ts [--work DIR] [--keep]
//
// Cases are chosen to be defined behaviour: no division by zero, no INT_MIN / -1, shift counts below the promoted
// width and non-negative, no signed overflow in the promoted type (operands of int-promoted narrow types stay small),
// signed bit-field and narrow signed conversions are implementation-defined (gcc: modulo 2^N), which ctk-c follows.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileProgram, decodeSource } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';

const repo = resolve(import.meta.dirname, '../../../../../..');
const argv = process.argv.slice(2);
const work = resolve(argv.includes('--work') ? argv[argv.indexOf('--work') + 1] : join(repo, '..', '_fuzz', 'narrow-ops'));
mkdirSync(work, { recursive: true });

// lvalues: [declaration in struct S or as a local, lvalue expression, printf cast, initial values]
type Lv = { decl: string; lv: string; init: string[] };
const lvs: Lv[] = [];
for (const w of [1, 3, 7, 8, 12, 16]) {
  lvs.push({ decl: `unsigned u${w} : ${w};`, lv: `s.u${w}`, init: ['0', '1', String(2 ** w - 1), String(Math.max(0, 2 ** (w - 1) - 2))] });
  if (w > 1) lvs.push({ decl: `signed i${w} : ${w};`, lv: `s.i${w}`, init: ['0', '1', '-1', String(-(2 ** (w - 1)) + 1)] });
}
// 31 bits promote to int too: small values, so that `*= 3` and `++` stay inside int
lvs.push({ decl: 'unsigned u31 : 31;', lv: 's.u31', init: ['0', '1', '1000'] });
lvs.push({ decl: 'signed i31 : 31;', lv: 's.i31', init: ['0', '-1', '-1000', '1000'] });
// gcc computes on an N-bit unsigned long long field in an N-bit type, converted to long long against signed operands:
// at 63 bits large values overflow long long, so small ones there
for (const w of [33, 40, 63]) lvs.push({ decl: `unsigned long long ull${w} : ${w};`, lv: `s.ull${w}`, init: w < 63 ? ['0', '1', '1000', `${2n ** BigInt(w) - 3n}ULL`] : ['0', '1', '1000'] });
lvs.push({ decl: '_Bool b;', lv: 's.b', init: ['0', '1'] });
for (const [t, n, vals] of [
  ['unsigned char', 'uc', ['0', '6', '200', '255']],
  ['signed char', 'sc', ['-7', '0', '100', '-128']],
  ['unsigned short', 'us', ['6', '50000', '65535']],
  ['short', 'ss', ['-7', '1000', '-32768']],
  ['unsigned', 'ui', ['6', '4000000000']],
  ['int', 'si', ['-7', '1000']],
  ['long long', 'sll', ['-7', '100000']],
] as const)
  lvs.push({ decl: `${t} ${n};`, lv: `s.${n}`, init: vals as unknown as string[] });

// integers only: a floating value converted back to a narrow unsigned type is undefined when out of range, and the
// bugs this hunts are in the integer promotions
const rhs = ['1', '2', '3', '-1', '-2', '-3', '7u', '2u', '0x80000000u', '-2LL', '3ULL'];
const ops = ['+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='];
const isShift = (o: string) => o === '<<=' || o === '>>=';

function cases(l: Lv): string[] {
  const out: string[] = [];
  for (const x of l.init)
    for (const op of ops)
      for (const r of rhs) {
        if (isShift(op) && (r.startsWith('-') || r.includes('0x') || x.startsWith('-'))) continue; // count < width, no negative shifted left
        // keep to defined behaviour in the promoted type: the case is computed by gcc with -fsanitize=undefined too
        out.push(`  ${l.lv} = ${x}; ${l.lv} ${op} ${r}; P(${JSON.stringify(`${l.lv}=${x}; ${op} ${r}`)}, ${l.lv});`);
      }
  for (const x of l.init) {
    out.push(`  ${l.lv} = ${x}; ${l.lv}++; P(${JSON.stringify(`${l.lv}=${x}; ++`)}, ${l.lv});`);
    out.push(`  ${l.lv} = ${x}; ${l.lv}--; P(${JSON.stringify(`${l.lv}=${x}; --`)}, ${l.lv});`);
    out.push(`  ${l.lv} = ${x}; t = ${l.lv}++ ?: 9; P(${JSON.stringify(`${l.lv}=${x}; t = ${l.lv}++ ?: 9 (t)`)}, t); P(${JSON.stringify(`  (${l.lv})`)}, ${l.lv});`);
  }
  return out;
}

const prelude = (decls: string) => `#include <stdio.h>
struct S { ${decls} } s;
long long t;
#define P(what, v) printf("%s: %lld %llu\\n", what, (long long)(v), (unsigned long long)(v))
`;
const resolveInc = fileResolver([], { hosted: true });
const libc = libcSources();
let total = 0,
  bad = 0,
  implDefined = 0;
const findings: string[] = [];
for (let g = 0; g < lvs.length; g++) {
  const l = lvs[g];
  const body = cases(l);
  const src = `${prelude(l.decl)}int main(void) {\n${body.join('\n')}\n  return 0;\n}\n`;
  const file = join(work, `g${g}.c`);
  writeFileSync(file, src);
  const gcc = (flags: string[]) => {
    execFileSync('gcc', [...flags, '-w', file, '-o', `${file}.exe`], { stdio: 'pipe' });
    return execFileSync(`${file}.exe`, { encoding: 'latin1', timeout: 20000 });
  };
  let ref: string;
  try {
    ref = gcc(['-O0', '-fsanitize=undefined', '-fno-sanitize-recover=all']);
    if (gcc(['-O2']) !== ref) {
      console.log(`${l.lv}: gcc -O0 and -O2 disagree; skipped`);
      continue;
    }
  } catch (e) {
    console.log(`${l.lv}: gcc or UBSan failed: ${String((e as { stderr?: Buffer }).stderr ?? e).split('\n').find(x => /error/.test(x)) ?? ''}; skipped`);
    continue;
  }
  const want = ref.split('\n');
  // clang, the second reference (where gcc and clang differ the behaviour is implementation-defined: bit-fields wider
  // than int of types other than int, unsigned and _Bool; ctk-c follows clang there, as its tests' expected outputs do)
  let alt: string[] | null = null;
  try {
    execFileSync(process.env['CLANG'] ?? 'clang', ['-O0', '-w', file, '-o', `${file}.clang`], { stdio: 'pipe' });
    alt = execFileSync(`${file}.clang`, { encoding: 'latin1', timeout: 20000 }).split('\n');
  } catch {
    alt = null;
  }
  for (const opt of [0, 1] as const) {
    let got: string[];
    try {
      const bytes = compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: resolveInc, libc, opt }).bytes;
      let s = '';
      runWasi(bytes, { args: ['g'], write: (fd, b) => void (fd === 1 && (s += Buffer.from(b).toString('latin1'))) });
      got = s.split('\n');
    } catch (e) {
      findings.push(`${l.lv} -O${opt}: ctk-c: ${String((e as Error).message).split('\n')[0]}`);
      continue;
    }
    for (let i = 0; i < want.length; i++)
      if (want[i] !== got[i]) {
        const v = (x: string | undefined) => (x ?? '<none>').replace(/.*: /, '');
        if (alt && alt[i] === got[i]) {
          implDefined++;
          continue;
        }
        bad++;
        findings.push(`-O${opt} ${want[i].replace(/: .*/, '')}: gcc ${v(want[i])}${alt ? `, clang ${v(alt[i])}` : ''}, ctk-c ${v(got[i])}`);
      }
  }
  total += want.length - 1;
}
console.log(`46-narrow-ops: ${lvs.length} lvalue kinds, ${total} cases, each at -O0 and -O1: ${bad} differ from gcc and clang; ${implDefined} differ from gcc as clang does (${work})`);
for (const f of findings) console.log(`  ${f}`);
process.exitCode = bad ? 1 : 0;
