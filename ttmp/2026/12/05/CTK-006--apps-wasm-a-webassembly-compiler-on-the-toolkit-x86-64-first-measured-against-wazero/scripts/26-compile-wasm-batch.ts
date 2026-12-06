// 26-compile-wasm-batch.ts — script 22 with a directory mode: compile .wasm files with apps/wasm's x86-64 backend
// (default and checked builds) and, when the tree has it, the RV32 backend (compileRv32Image). Arguments are files or
// directories (every *.wasm in them); prints only the compiles that throw (file, backend, first line of the message),
// then per backend the counts of ok and throwing compiles, and the distinct messages with their counts. At most 4
// worker processes (--jobs J, default 4), each given the next file when it finishes one; a file that takes over two
// minutes is named. Exit code 1 when something throws. Run from a compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file> [--jobs J] [--backends x64,x64-checked,rv32] PATH…
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const root = process.cwd();
const rv32Path = resolve(root, 'apps/wasm/src/backend/rv32/compile.ts');
let hasRv32 = true;
try {
  statSync(rv32Path);
} catch {
  hasRv32 = false;
}
const backends = opt('--backends', hasRv32 ? 'x64,x64-checked,rv32' : 'x64,x64-checked').split(',');

interface Row { file: string; backend: string; ok: boolean; msg?: string }

if (argv[0] === '--worker') {
  // one file per stdin line; one result line per file and backend, then a 'done' line for the file
  const { compileWasm } = await import(pathToFileURL(resolve(root, 'apps/wasm/src/backend/compile.ts')).href);
  const rv32 = backends.includes('rv32') ? await import(pathToFileURL(rv32Path).href) : null;
  const { createInterface } = await import('node:readline');
  for await (const f of createInterface({ input: process.stdin })) {
    const bytes = new Uint8Array(readFileSync(f));
    for (const b of backends) {
      const run = () =>
        b === 'x64' ? compileWasm(bytes, { name: f }) : b === 'x64-checked' ? compileWasm(bytes, { name: f, checked: true }) : rv32.compileRv32Image(bytes);
      let row: Row;
      try {
        run();
        row = { file: f, backend: b, ok: true };
      } catch (e) {
        row = { file: f, backend: b, ok: false, msg: String((e as Error)?.message ?? e).split('\n')[0] };
      }
      process.stdout.write(JSON.stringify(row) + '\n');
    }
    process.stdout.write(JSON.stringify({ done: f }) + '\n');
  }
  process.exit(0);
}

const paths = argv.filter((a, i) => !a.startsWith('--') && !['--jobs', '--backends'].includes(argv[i - 1]));
const files: string[] = [];
for (const p of paths) {
  if (statSync(p).isDirectory())
    for (const f of readdirSync(p).sort()) {
      if (f.endsWith('.wasm')) files.push(join(p, f));
    }
  else files.push(p);
}
const jobs = Math.max(1, Math.min(4, Number(opt('--jobs', '4')), files.length));
const self = fileURLToPath(import.meta.url);
const rows: Row[] = [];
const queue = [...files];
// a file still compiling after this long is reported (once), so that a hang shows which file it is
const SLOW_MS = 120_000;
await Promise.all(
  Array.from({ length: jobs }, (_, j) => {
    return new Promise<void>((done, fail) => {
      const p = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', self, '--worker', '--backends', backends.join(',')], {
        stdio: ['pipe', 'pipe', 'inherit'],
      });
      let timer: NodeJS.Timeout | undefined;
      const next = () => {
        clearTimeout(timer);
        const f = queue.shift();
        if (f === undefined) return void p.stdin.end();
        timer = setTimeout(() => console.log(`${f}: still compiling after ${SLOW_MS / 1000} s`), SLOW_MS);
        p.stdin.write(f + '\n');
      };
      let buf = '';
      p.stdout.on('data', (d: Buffer) => {
        buf += d.toString();
        let k: number;
        while ((k = buf.indexOf('\n')) >= 0) {
          const r = JSON.parse(buf.slice(0, k));
          buf = buf.slice(k + 1);
          if ('done' in r) {
            next();
            continue;
          }
          rows.push(r);
          if (!r.ok) console.log(`${r.file}  ${r.backend}: THROWS ${r.msg}`);
        }
      });
      p.on('exit', code => (clearTimeout(timer), code === 0 ? done() : fail(new Error(`worker ${j} exited with ${code}`))));
      next();
    });
  }),
);
console.log(`\n${files.length} files`);
let bad = 0;
for (const b of backends) {
  const rs = rows.filter(r => r.backend === b);
  const th = rs.filter(r => !r.ok);
  bad += th.length;
  console.log(`${b}: ${rs.length - th.length} ok, ${th.length} throw`);
  const msgs = new Map<string, number>();
  for (const r of th) {
    // one message per kind: value numbers and a leading function name left out
    const m = r.msg!.replace(/%\d+/g, '%N').replace(/^[\w$.]+: /, '');
    msgs.set(m, (msgs.get(m) ?? 0) + 1);
  }
  for (const [m, n] of [...msgs].sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${m}`);
}
process.exit(bad ? 1 : 0);
