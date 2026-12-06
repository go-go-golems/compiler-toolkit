// 47-neg-index.ts — a targeted differential for index expressions with negative parts into global arrays (04-diary-fuzz.md,
// Step 17): `a[i + k]` with i < 0 and i + k in range is valid C, but after the optimizer moves the constant (and the
// global's address) out of the index, `i*size` is a negative i32 and the peephole that folds `x + c` into a load's or
// store's offset makes the access wrap: wasm adds the offset without wrapping, so it traps out of bounds. Csmith never
// writes such indices (its indices are loop counters from 0). Cases: element types char, short, int, long long, double
// and a struct; global, static and global-struct-member arrays, one and two dimensions; loads, stores and
// compound assignments; index shapes i + k, k + i, i - k, 2*i + k, (i + k) + j; negative i from a volatile so the
// compiler cannot fold it. Each case prints one line; gcc and clang are the references, ctk-c runs at -O0 and -O1 on
// the interpreter; one program per element type, index shape and kind of array (a trap ends a program); prints the cases that differ
// (a trap shows as a missing line and the exit code).
//
//   node --conditions=ctk-source --stack-size=4000 47-neg-index.ts [--work DIR] [--repo CHECKOUT]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const argv = process.argv.slice(2);
const repo = resolve(import.meta.dirname, '../../../../../..');
// --repo DIR: ctk-c from another checkout (to test this generator on a commit with the bug and one without)
const R = resolve(argv.includes('--repo') ? argv[argv.indexOf('--repo') + 1] : repo, 'apps/c/src');
const { compileProgram, decodeSource } = await import(join(R, 'index.ts'));
const { fileResolver, libcSources } = await import(join(R, 'resolve.ts'));
const { runWasi } = await import(join(R, 'wasi.ts'));
const work = resolve(argv.includes('--work') ? argv[argv.indexOf('--work') + 1] : join(repo, '..', '_fuzz', 'neg-index'));
mkdirSync(work, { recursive: true });

const types = [
  ['char', 'c', '%d', '(int)'],
  ['short', 's', '%d', '(int)'],
  ['int', 'i', '%d', ''],
  ['long long', 'll', '%lld', ''],
  ['double', 'd', '%g', ''],
  ['struct E', 'e', '%d', ''],
] as const;
// an array of structs: the element is `struct E { short a; int b; long long c; }` (16 bytes), accessed through .b
const field = (nm: string) => (nm === 'e' ? '.b' : '');
// index shapes: [C index with i (negative) and j (positive), the value of i, of j] — the index stays in 0..N-1
const shapes: [string, number, number][] = [
  ['i + 1', -1, 0],
  ['i + 5', -3, 0],
  ['1 + i', -1, 0],
  ['i + 9', -9, 0],
  ['i - 2 + 7', -4, 0],
  ['2 * i + 9', -4, 0],
  ['(i + 6) + j', -5, 2],
  ['j + i', -2, 3],
];
const N = 10;

const WHERE = ['g', 'st', 'gs.f', 'm[1]'];
function program(t: (typeof types)[number], shape: [string, number, number], wh: string): { src: string; n: number } {
  const [ty, nm, fmt, cast] = t;
  const f = field(nm);
  const lines: string[] = [];
  let n = 0;
  for (const [idx, iv, jv] of [shape])
    for (const where of [wh]) {
      const arr = where === 'g' ? `g_${nm}` : where === 'st' ? `st_${nm}` : where === 'gs.f' ? `gs_${nm}.f` : `m_${nm}[1]`;
      const set = `i = ${iv}; j = ${jv};`;
      const lab = (what: string) => JSON.stringify(`${arr}[${idx}] ${what} (i=${iv}, j=${jv})`);
      lines.push(`  ${set} P(${lab('load')}, "${fmt}", ${cast}${arr}[${idx}]${f});`);
      lines.push(`  ${set} ${arr}[${idx}]${f} = 7; P(${lab('store')}, "${fmt}", ${cast}${arr}[(${idx})]${f});`);
      lines.push(`  ${set} ${arr}[${idx}]${f} += 3; P(${lab('+=')}, "${fmt}", ${cast}${arr}[(${idx})]${f});`);
      lines.push(`  ${set} p = (void *)&${arr}[${idx}]; P(${lab('&')}, "%d", (int)((char *)p - (char *)&${arr}[0]));`);
      n += 4;
    }
  const init = Array.from({ length: N }, (_, k) => (nm === 'e' ? `{${k}, ${k * 3 + 1}, ${k}}` : String(k * 3 + 1))).join(', ');
  const src = `#include <stdio.h>
struct E { short a; int b; long long c; };
${ty} g_${nm}[${N}] = {${init}};
static ${ty} st_${nm}[${N}] = {${init}};
struct { int pad; ${ty} f[${N}]; } gs_${nm} = {0, {${init}}};
${ty} m_${nm}[3][${N}] = {{0}, {${init}}, {0}};
volatile int vi, vj;
int i, j;
void *p;
#define P(what, fmt, v) printf("%s: " fmt "\\n", what, v)
int main(void) {
  vi = 0; vj = 0;
${lines.join('\n').replace(/i = (-?\d+); j = (\d+);/g, 'vi = $1; vj = $2; i = vi; j = vj;')}
  return 0;
}
`;
  return { src, n };
}

const resolveInc = fileResolver([], { hosted: true });
const libc = libcSources();
let total = 0,
  bad = 0;
const findings: string[] = [];
for (const t of types)
  for (let sh = 0; sh < shapes.length; sh++)
  for (let w = 0; w < WHERE.length; w++) {
  const { src, n } = program(t, shapes[sh], WHERE[w]);
  const file = join(work, `neg-${t[1]}-${sh}-${w}.c`);
  writeFileSync(file, src);
  const exe = (cc: string, flags: string[]) => {
    execFileSync(cc, [...flags, '-w', file, '-o', `${file}.${cc}`], { stdio: 'pipe' });
    return execFileSync(`${file}.${cc}`, { encoding: 'latin1', timeout: 20000 });
  };
  const ref = exe('gcc', ['-O0', '-fsanitize=undefined,address', '-fno-sanitize-recover=all']);
  const refs = [exe('gcc', ['-O2']), exe(process.env['CLANG'] ?? 'clang', ['-O1'])];
  if (refs.some(r => r !== ref)) {
    console.log(`${t[0]} ${shapes[sh][0]}: gcc -O0, gcc -O2 and clang disagree; skipped`);
    continue;
  }
  const want = ref.split('\n');
  for (const [opt, passes, lvl] of [[0, {}, '-O0'], [1, {}, '-O1'], [1, { reassoc: false }, '-O1 no-reassoc']] as const) {
    let out = '',
      code = 0,
      err = '';
    try {
      const bytes = compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: resolveInc, libc, opt, passes }).bytes;
      code = runWasi(bytes, { args: ['neg'], write: (fd: number, b: Uint8Array) => void (fd === 1 ? (out += Buffer.from(b).toString('latin1')) : (err += Buffer.from(b).toString('latin1'))) }).code;
    } catch (e) {
      findings.push(`${t[0]} ${lvl}: ctk-c: ${String((e as Error).message).split('\n')[0]}`);
      continue;
    }
    const got = out.split('\n');
    for (let k = 0; k < want.length - 1; k++)
      if (want[k] !== got[k]) {
        bad++;
        findings.push(`${lvl} ${t[0]} ${want[k].replace(/: [^:]*$/, '')}: gcc ${want[k].replace(/.*: /, '')}, ctk-c ${got[k] === undefined ? `<nothing: exit ${code}${/trap[^\n]*/.exec(err)?.[0] ? `, ${/trap[^\n]*/.exec(err)![0]}` : ''}>` : got[k].replace(/.*: /, '')}`);
        if (got[k] === undefined) break; // the run stopped here
      }
  }
  total += n;
  }
console.log(`47-neg-index: ctk-c from ${R}: ${types.length} element types, ${total} cases, each at -O0, -O1 and -O1 without reassoc: ${bad} differ from gcc and clang (${work})`);
for (const f of findings) console.log(`  ${f}`);
process.exitCode = bad ? 1 : 0;
