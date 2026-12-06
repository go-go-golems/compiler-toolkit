// 05-bench-native.ts — the 13 benchmarks through apps/wasm's x86-64 backend: ctk-c's module and clang's (the bench's
// own flags) each compiled to assembler text and a shared object (compileToSo, linked with the runtime by cc), loaded
// by a small driver (05-native-driver.c) that prints bench_run(n) once. Compares the checksums, and from the .s
// counts the instructions of each module and of its innermost loops (natural loops of each function's control-flow
// graph, see loops()). Nothing is timed.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--n interp|full] [--keep DIR] [names…]
//   node --conditions=ctk-source --stack-size=4000 <this file> --asm DIR [names…]   (recount a kept run's .s files)

import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../../../../../../apps/c/src/index.ts';
import { fileResolver } from '../../../../../../apps/c/src/resolve.ts';
import { buildRuntime, compileToSo } from '../../../../../../apps/wasm/src/native/build.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';
import { benchmarks } from '../../../../../../apps/wasm/bench/benchmarks.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const src = join(repo, 'apps/wasm/bench/src');
const argv = process.argv.slice(2);
const opt = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
const which = opt('--n') ?? 'full';
const keep = opt('--keep');
const names = argv.filter((a, i) => !a.startsWith('-') && !['--n', '--keep', '--asm'].includes(argv[i - 1]));

/** instruction lines of a function body in the backend's .s (labels, directives and blank lines are not) */
const isInstr = (l: string) => /^\s+[a-z]/.test(l) && !/^\s+\./.test(l);

/**
 * the static instruction count of the module's code, and of each innermost loop. Loops are natural loops of each
 * function's control-flow graph, built from the .s: basic blocks (split at labels and after jumps and returns),
 * dominators, back edges (a branch to a block that dominates it); a loop's body is its header and every block that
 * reaches a back edge without passing the header. So a loop closed through a jump block placed elsewhere is found,
 * and exit paths placed between a label and its back branch are not counted. A loop is innermost when no other
 * loop's header is in its body.
 */
function loops(asm: string): { total: number; inner: number[] } {
  const lines = asm.split('\n');
  const end = lines.findIndex(l => l.startsWith('__ctkw_text_end'));
  const text = lines.slice(0, end < 0 ? lines.length : end);
  const total = text.filter(isInstr).length;
  const inner: number[] = [];
  // one function per global label (__ctkw_f3:, bench_run:, …); local labels are .L…
  const starts = text.flatMap((l, i) => (/^[A-Za-z_]\w*:/.test(l) ? [i] : []));
  starts.forEach((s0, k) => {
    const body = text.slice(s0 + 1, k + 1 < starts.length ? starts[k + 1] : text.length);
    interface Block { labels: string[]; n: number; jump: string | null; cond: boolean; stop: boolean }
    const blocks: Block[] = [];
    let cur: Block = { labels: [], n: 0, jump: null, cond: false, stop: false };
    const close = () => {
      blocks.push(cur);
      cur = { labels: [], n: 0, jump: null, cond: false, stop: false };
    };
    for (const l of body) {
      const lab = /^(\.L[\w.]+):/.exec(l);
      if (lab) {
        if (cur.n || cur.labels.length) close();
        cur.labels.push(lab[1]);
        continue;
      }
      if (!isInstr(l)) continue;
      cur.n++;
      const j = /^\s+(j[a-z]*)\s+(\S+)\s*$/.exec(l);
      if (j) {
        cur.jump = j[2];
        cur.cond = j[1] !== 'jmp';
        close();
      } else if (/^\s+(ret|ud2)\b/.test(l)) {
        cur.stop = true;
        close();
      }
    }
    if (cur.n || cur.labels.length) close();
    if (!blocks.length) return;
    const at = new Map<string, number>();
    blocks.forEach((b, i) => b.labels.forEach(x => at.set(x, i)));
    const succ = blocks.map((b, i) => {
      const out: number[] = [];
      if (b.jump !== null && at.has(b.jump)) out.push(at.get(b.jump)!);
      if (!b.stop && (b.jump === null || b.cond) && i + 1 < blocks.length) out.push(i + 1);
      return out;
    });
    const pred = blocks.map(() => [] as number[]);
    succ.forEach((ss, i) => ss.forEach(t => pred[t].push(i)));
    // dominators, iteratively (sets of block indices; functions are small)
    const all = new Set(blocks.map((_, i) => i));
    const dom: Set<number>[] = blocks.map((_, i) => (i === 0 ? new Set([0]) : new Set(all)));
    for (let changed = true; changed; ) {
      changed = false;
      for (let i = 1; i < blocks.length; i++) {
        const ps = pred[i];
        const next = new Set<number>(ps.length ? [...dom[ps[0]]].filter(x => ps.every(p => dom[p].has(x))) : []);
        next.add(i);
        if (next.size !== dom[i].size) {
          dom[i] = next;
          changed = true;
        }
      }
    }
    const bodies = new Map<number, Set<number>>();
    succ.forEach((ss, n) =>
      ss.forEach(h => {
        if (!dom[n].has(h)) return; // not a back edge
        const loop = bodies.get(h) ?? new Set([h]);
        const work = [n];
        while (work.length) {
          const x = work.pop()!;
          if (loop.has(x)) continue;
          loop.add(x);
          work.push(...pred[x]);
        }
        bodies.set(h, loop);
      }),
    );
    for (const [h, loop] of bodies)
      if (![...bodies.keys()].some(h2 => h2 !== h && loop.has(h2))) inner.push([...loop].reduce((a, i) => a + blocks[i].n, 0));
  });
  return { total, inner: inner.sort((x, y) => x - y) };
}

// --asm DIR: only count, in the .s files an earlier run kept (--keep DIR); nothing is compiled or run
const asmDir = opt('--asm');
if (asmDir) {
  console.log('benchmark      .s instrs ctk-c/clang  innermost loops ctk-c | clang');
  for (const b of benchmarks) {
    if (names.length && !names.includes(b.name)) continue;
    const [o, t] = ['ctk', 'clang'].map(tag => loops(readFileSync(join(asmDir, `${b.name}.${tag}.s`), 'utf8')));
    console.log(`${b.name.padEnd(14)} ${`${o.total}/${t.total}`.padStart(21)}  [${o.inner.join(' ')}] | [${t.inner.join(' ')}]`);
  }
  process.exit(0);
}

const work = keep ?? mkdtempSync(join(tmpdir(), 'ctk-c-native-'));
mkdirSync(work, { recursive: true });
const lib = buildRuntime(join(work, 'lib'));
const driver = join(work, 'driver');
execFileSync(process.env['CC'] ?? 'cc', ['-O2', '-o', driver, join(here, '05-native-driver.c'), '-ldl'], { stdio: 'inherit' });
const lld = findRustLld();

let bad = 0;
const rows: string[] = [];
console.log('benchmark      n            ctk-c native          clang native          .s instrs ctk-c/clang  innermost loops ctk-c | clang');
for (const b of benchmarks) {
  if (names.length && !names.includes(b.name)) continue;
  const n = which === 'interp' ? b.nInterp : b.n;
  const file = join(src, `${b.name}.c`);
  const ours = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) }).bytes;
  const obj = join(work, `${b.name}.o`),
    cw = join(work, `${b.name}.clang.wasm`);
  execFileSync(process.env['CLANG'] ?? 'clang', ['--target=wasm32', '-O2', '-nostdlib', '-c', file, '-o', obj], { stdio: 'pipe' });
  execFileSync(lld, ['-flavor', 'wasm', '--no-entry', '--export=bench_run', '-o', cw, obj], { stdio: 'pipe' });
  const theirs = new Uint8Array(readFileSync(cw));
  const res: { sum: string; total: number; inner: number[] }[] = [];
  for (const [tag, bytes] of [['ctk', ours], ['clang', theirs]] as const) {
    const so = join(work, `${b.name}.${tag}.so`);
    const c = compileToSo(bytes, so, lib, { cExports: true, initSymbol: 'bench_init', name: `${b.name}-${tag}` });
    let sum: string;
    try {
      sum = execFileSync(driver, [so, String(n), b.result], { encoding: 'utf8' }).trim();
    } catch (e) {
      sum = `ERROR ${String((e as Error).message).split('\n')[0]}`;
    }
    res.push({ sum, ...loops(c.asm) });
  }
  const same = res[0].sum === res[1].sum;
  if (!same) bad++;
  const line = `${b.name.padEnd(14)} ${String(n).padEnd(12)} ${res[0].sum.padEnd(21)} ${res[1].sum.padEnd(21)} ${`${res[0].total}/${res[1].total}`.padStart(21)}  [${res[0].inner.join(' ')}] | [${res[1].inner.join(' ')}]${same ? '' : '   DIFF'}`;
  console.log(line);
  rows.push(line);
}
if (!keep) rmSync(work, { recursive: true, force: true });
console.log(bad ? `\n${bad} benchmark(s) differ` : '\nall native checksums equal clang\'s');
process.exitCode = bad ? 1 : 0;
