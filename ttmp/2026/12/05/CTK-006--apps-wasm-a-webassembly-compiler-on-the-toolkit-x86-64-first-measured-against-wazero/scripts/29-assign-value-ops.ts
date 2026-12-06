// 29-assign-value-ops.ts — CTK-006, PR #5 review (diary 11): a targeted differential of ctk-c against gcc and clang for
// the value of an assignment used as an operand, which Csmith never writes in a way that shows its type and which
// CTK-011's 46-narrow-ops.ts does not look at (46 prints the lvalue after `x op= v`; this prints what `(x op= v)`,
// `(x = v)`, `++x`, `x++`, `--x`, `x--` yield). The lvalues are narrow ones (bit-fields of several widths and
// signedness, `unsigned long long` fields, _Bool, char, short, and int, unsigned, long long for contrast). Each value
// goes into contexts that tell its type apart: `/ -2`, `% -3`, `< -1`, `* -1LL`, and GNU `?: 9` (whose first operand
// must be evaluated once). C's rule: an assignment's value has the left operand's type after lvalue conversion, which
// for a bit-field promotes as a read does.
//
// One program per lvalue kind, each case printing one line; gcc is the reference (-O0 with UBSan must run clean, -O2
// must agree), clang -O0 the second: a case is a finding when ctk-c (-O0 and -O1, on apps/wasm's interpreter) differs
// from both; where only gcc differs, as clang does, it is implementation-defined (the type of a bit-field's `x++`, and
// bit-fields wider than int of types other than int and unsigned) and counted apart.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--work DIR]      (from the repository root)

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram, decodeSource } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const argv = process.argv.slice(2);
const work = resolve(argv.includes('--work') ? argv[argv.indexOf('--work') + 1] : join(repo, 'apps/c/out/assign-value-ops'));
mkdirSync(work, { recursive: true });

// [declaration in struct S, initial values]; small values keep every promoted operation inside int
type Lv = { decl: string; lv: string; init: string[] };
const lvs: Lv[] = [];
for (const w of [1, 3, 8, 16, 31]) {
  lvs.push({ decl: `unsigned u${w} : ${w};`, lv: `s.u${w}`, init: ['0', '1', String(Math.min(2 ** w - 1, 1000))] });
  if (w > 1) lvs.push({ decl: `signed i${w} : ${w};`, lv: `s.i${w}`, init: ['0', '1', '-1'] });
}
lvs.push({ decl: 'unsigned long long ull3 : 3;', lv: 's.ull3', init: ['0', '1', '6'] });
lvs.push({ decl: 'long long ll5 : 5;', lv: 's.ll5', init: ['0', '-4', '7'] });
lvs.push({ decl: 'unsigned long long ull33 : 33;', lv: 's.ull33', init: ['0', '1', '1000'] });
lvs.push({ decl: '_Bool b;', lv: 's.b', init: ['0', '1'] });
for (const [t, n, vals] of [
  ['unsigned char', 'uc', ['0', '6', '255']],
  ['signed char', 'sc', ['-7', '0', '100']],
  ['unsigned short', 'us', ['6', '65535']],
  ['short', 'ss', ['-7', '1000']],
  ['unsigned', 'ui', ['6', '4000000000']],
  ['int', 'si', ['-7', '1000']],
  ['long long', 'sll', ['-7', '100000']],
] as const)
  lvs.push({ decl: `${t} ${n};`, lv: `s.${n}`, init: vals as unknown as string[] });

const rhs = ['2', '-2', '-3', '3u'];
const ops = ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='];
const contexts = ['(E) / -2', '(E) % -3', '(E) < -1', '(E) * -1LL', '(E) ?: 9'];

function cases(l: Lv): string[] {
  const exprs: [init: string, e: string][] = [];
  for (const x of l.init) {
    for (const op of ops)
      for (const r of rhs) {
        const shift = op === '<<=' || op === '>>=';
        if (shift && (r.startsWith('-') || x.startsWith('-'))) continue; // counts below the width, nothing negative shifted
        exprs.push([x, `${l.lv} ${op} ${r}`]);
      }
    for (const e of [`++${l.lv}`, `--${l.lv}`, `${l.lv}++`, `${l.lv}--`]) exprs.push([x, e]);
  }
  const out: string[] = [];
  for (const [x, e] of exprs)
    for (const c of contexts) {
      const what = `${l.lv}=${x}; ${c.replace('E', e)}`;
      out.push(`  ${l.lv} = ${x}; t = ${c.replace('E', e)}; P(${JSON.stringify(what)}, t); P(${JSON.stringify(`  (${l.lv})`)}, ${l.lv});`);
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
const families = new Map<string, number>();
for (let g = 0; g < lvs.length; g++) {
  const l = lvs[g]!;
  const file = join(work, `g${g}.c`);
  writeFileSync(file, `${prelude(l.decl)}int main(void) {\n${cases(l).join('\n')}\n  return 0;\n}\n`);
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
  execFileSync(process.env['CLANG'] ?? 'clang', ['-O0', '-w', file, '-o', `${file}.clang`], { stdio: 'pipe' });
  const alt = execFileSync(`${file}.clang`, { encoding: 'latin1', timeout: 20000 }).split('\n');
  for (const opt of [0, 1] as const) {
    let got: string[];
    try {
      const bytes = compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: resolveInc, libc, opt }).bytes;
      let s = '';
      runWasi(bytes, { args: ['g'], write: (fd, b) => void (fd === 1 && (s += Buffer.from(b).toString('latin1'))) });
      got = s.split('\n');
    } catch (e) {
      findings.push(`${l.lv} -O${opt}: ctk-c: ${String((e as Error).message).split('\n')[0]}`);
      bad++;
      continue;
    }
    for (let i = 0; i < want.length; i++)
      if (want[i] !== got[i]) {
        if (alt[i] === got[i]) {
          implDefined++;
          continue;
        }
        bad++;
        // the family: the operator and the context, with the lvalue's kind (u, i, ull, …) but not its width
        const line = (want[i]!.startsWith('  (') ? want[i - 1]! : want[i]!).replace(/: .*/, '');
        const fam = line.replace(/^s\.([a-z]+)\d*=[^;]*; /, '$1: ').replace(/s\.[a-z]+\d*/g, 'x').replace(/-?\d+[uL]*/g, 'n');
        families.set(fam, (families.get(fam) ?? 0) + 1);
        const v = (x: string | undefined) => (x ?? '<none>').replace(/.*: /, '');
        if (findings.length < 400) findings.push(`-O${opt} ${want[i]!.replace(/: .*/, '')}: gcc ${v(want[i])}, clang ${v(alt[i])}, ctk-c ${v(got[i])}`);
      }
  }
  total += want.length - 1;
}
console.log(`29-assign-value-ops: ${lvs.length} lvalue kinds, ${total} lines (a value and the lvalue after), each at -O0 and -O1: ${bad} differ from gcc and clang; ${implDefined} differ from gcc as clang does (${work})`);
if (families.size) {
  console.log('families (lvalue kind: operator and context), lines differing:');
  for (const [f, n] of [...families].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${f}`);
}
for (const f of findings.slice(0, 40)) console.log(`  ${f}`);
process.exitCode = bad ? 1 : 0;
