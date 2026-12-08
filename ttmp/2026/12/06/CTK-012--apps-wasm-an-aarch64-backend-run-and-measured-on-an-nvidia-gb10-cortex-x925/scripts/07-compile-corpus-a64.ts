// 07-compile-corpus-a64.ts — CTK-006's scripts/26-compile-wasm-batch.ts for the AArch64 backend: compile .wasm files
// (ctk-c's GCC torture and c-testsuite modules: untrusted input, only parsed and compiled, never run here) to AArch64
// text, default and checked builds, and assemble each result with aarch64-linux-gnu-as (`as` on an AArch64 machine),
// so that an emitter error (an immediate out of range, a malformed operand) counts as a failure too. Prints only the
// failures (file, backend, first line of the message), then per backend the counts and the distinct messages. At
// most 4 worker processes (--jobs J). Exit code 1 when something fails. Run from a compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file> [--jobs J] [--backends a64,a64-checked] PATH…
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const root = process.cwd();
const backends = opt('--backends', 'a64,a64-checked').split(',');
const AS = process.arch === 'arm64' ? 'as' : 'aarch64-linux-gnu-as';

interface Row { file: string; backend: string; ok: boolean; msg?: string }

if (argv[0] === '--worker') {
  // one file per stdin line; one result line per file and backend, then a 'done' line for the file
  const { compileWasm } = await import(pathToFileURL(resolve(root, 'apps/wasm/src/backend/compile.ts')).href);
  const { createInterface } = await import('node:readline');
  const work = mkdtempSync(join(tmpdir(), 'a64-corpus-'));
  for await (const f of createInterface({ input: process.stdin })) {
    const bytes = new Uint8Array(readFileSync(f));
    for (const b of backends) {
      let row: Row;
      try {
        const { asm } = compileWasm(bytes, { name: f, target: 'a64', checked: b === 'a64-checked' });
        const s = join(work, 'm.s');
        writeFileSync(s, asm);
        const r = spawnSync(AS, [s, '-o', join(work, 'm.o')], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`as: ${(r.stderr || r.error?.message || '').split('\n').find(l => /Error|error/.test(l)) ?? r.stderr}`);
        row = { file: f, backend: b, ok: true };
      } catch (e) {
        row = { file: f, backend: b, ok: false, msg: String((e as Error)?.message ?? e).split('\n')[0] };
      }
      process.stdout.write(JSON.stringify(row) + '\n');
    }
    process.stdout.write(JSON.stringify({ done: f }) + '\n');
  }
  rmSync(work, { recursive: true, force: true });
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
