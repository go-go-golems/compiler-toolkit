// Run from the root with batch node --conditions=ctk-source .../02-programs.mjs [names...]
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { JS_WORKLOADS, jsSize } from '../../../../../../tools/bench-js/js.ts';
import { programSource } from '../../../../../../tools/bench-js/programs.ts';
import { linkArgs } from '@go-go-golems/ctk-wasm/native';
import { oracle, release } from './oracle.mjs';
import { buildSync } from 'esbuild';

const work = join(import.meta.dirname, 'work');
process.env.TMPDIR = work;
const packages = resolve(import.meta.dirname, '../../../12/CTK-JS-APPS-001--test-markdown-it-preact-ssr-mustache-and-typescript-on-ctk-js/scripts');
const programs = JS_WORKLOADS.filter(w => w.kind === 'program');
const names = ['unicode', ...programs.map(w => w.name), 'mustache', 'preact', 'markdown', 'typescript'];
const sha = buf => createHash('sha256').update(buf).digest('hex');
const host = join(work, 'ctkc-wasi');
const compiler = join(work, 'compiler.so');
const compilerSHA = sha(readFileSync(compiler));
function complete(file, size) {
  // Match the driver's final comment even for very large assemblies.
  const marker = Buffer.from('# ctk-js complete\n');
  if (size < marker.length) return false;
  const fd = openSync(file, 'r');
  const suffix = Buffer.alloc(marker.length);
  try {
    readSync(fd, suffix, 0, suffix.length, size - suffix.length);
    return suffix.equals(marker);
  } finally {
    closeSync(fd);
  }
}
const selected = process.argv.length > 2 ? process.argv.slice(2) : names;
function source(name, dir) {
  if (name === 'unicode') return '//'+ 'a'.repeat(65533) + '🚲\nconsole.log("λ🚲", typeof readStdin);';
  const w = programs.find(w => w.name === name);
  if (w) return programSource(name, jsSize(w, 'ours', true).consts, dir);
  if (!names.includes(name)) throw new Error(name);
  return buildSync({
    entryPoints: ['drivers/' + name + '.js'], absWorkingDir: packages,
    bundle: true, write: false, format: 'iife', platform: 'node',
    define: name === 'typescript' ? { process: 'undefined' } : { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text;
}
for (const name of selected) {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  const js = join(dir, 'input.js'), asm = join(dir, 'program.s'), so = join(dir, 'program.so');
  const rec = { name, compilerSHA, stage: 'input' };
  try {
    writeFileSync(js, source(name, dir));
    rec.sourceBytes = statSync(js).size;
    rec.sha256 = sha(readFileSync(js));
    rec.stage = 'oracle';
    const expected = oracle(js);
    rec.reference = release;
    rec.node = expected.toString();
    rec.stage = 'compile';
    console.log('compile', name, rec.sourceBytes);
    const log = join(dir, 'compiler.log');
    const fds = [openSync(js, 'r'), openSync(asm, 'w'), openSync(log, 'w')];
    let child;
    try {
      child = spawnSync('/usr/bin/time', ['-f', '%M', '-o', 'peak', host, compiler, 'compiler'],
        { cwd: dir, stdio: fds });
    } finally {
      fds.forEach(fd => closeSync(fd));
    }
    if (child.error) throw child.error;
    rec.peakKiB = Number(readFileSync(join(dir, 'peak'), 'utf8').trim().split('\n').pop());
    rec.asmBytes = statSync(asm).size;
    rec.compilerExit = child.status;
    rec.diagnostic = readFileSync(log, 'utf8').trim();
    if (child.status !== 0 || !complete(asm, rec.asmBytes)) throw new Error('compiler failed');
    rec.stage = 'link';
    execFileSync('cc', linkArgs(asm, so, work), { cwd: dir, stdio: 'pipe' });
    rec.soBytes = statSync(so).size;
    rec.stage = 'execute';
    const result = spawnSync(host, [so, name], { cwd: dir });
    rec.targetExit = result.status;
    rec.actual = result.stdout.toString();
    if (result.status !== 0) throw new Error(result.stderr.toString() || result.signal);
    rec.stage = 'compare';
    if (!expected.equals(result.stdout)) throw new Error('output mismatch');
    rec.stage = 'pass';
  } catch (e) {
    rec.error = e.message.slice(-800);
    process.exitCode = 1;
  }
  console.log(name, rec.stage, rec.peakKiB, rec.diagnostic?.slice(-240), rec.error);
  writeFileSync(join(dir, 'result.json'), JSON.stringify(rec, null, 2) + '\n');
}
