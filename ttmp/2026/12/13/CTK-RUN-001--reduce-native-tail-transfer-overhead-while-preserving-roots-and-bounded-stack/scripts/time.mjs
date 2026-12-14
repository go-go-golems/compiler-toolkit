// Run only via tools/bench/uu.sh and this ticket's bench/timed override.
// Baseline, pool and jump variants lower identical GC-enabled Scheme sources.
// The ordinary-call control is valid only on the four finite inputs below.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { NATIVE_SRC, compileNative } from '@go-go-golems/ctk-run/native';
import { NativeEntries } from '../../../../../../packages/backend/src/common/entries.ts';
import { corpus } from '../../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/scripts/corpus.mjs';
import { lower } from './variants/ordinary.ts';

const probe = process.argv[2] === 'probe';
const dir = mkdtempSync(join(tmpdir(), 'ctk-tail-'));
const source = readFileSync(join(NATIVE_SRC, 'runtime.c'), 'utf8');
const old = readFileSync(new URL('./base.c', import.meta.url), 'utf8');
const planner = NativeEntries.prototype.planJumps;
const variants = { base: old, pool: source, ...(planner && { jump: source }), ordinary: source };

// Instrument only separate one-shot invocations. Count requests, not total
// runtime allocations. The maximum at each live depth includes the pending one.
function instrument(code) {
  const replace = (a, b) => { assert.ok(code.includes(a), a); code = code.replace(a, b); };
  replace('static uint64_t *prepare_tail', `static size_t allocs, requests, words, direct, indirect, depth, peak, largest, growth;
__attribute__((destructor)) static void report(void) {
  fprintf(stderr, "%zu %zu %zu %zu %zu %zu %zu %zu\\n", allocs, requests, words, direct, indirect, peak, largest, growth);
}
static uint64_t *prepare_tail`);
  replace('return prepare_tail(inst_of', 'direct++; return prepare_tail(inst_of');
  replace('return prepare_tail(func, adapter);', 'indirect++; return prepare_tail(func, adapter);');
  replace('request->nslots = n;', `requests++; words += n;
  depth = 1;
  for (tail_request *t = tail_active; t; t = t->outer) depth++;
  if (depth > peak) peak = depth;
  if (n > largest) largest = n;
  request->nslots = n;`);
  if (code.includes('tail_request *larger = malloc'))
    replace('tail_request *larger = malloc', 'allocs++; growth += !!request; tail_request *larger = malloc');
  else replace('tail_request *request = calloc', 'allocs++; tail_request *request = calloc');
  return code;
}

function runtime(tag, code) {
  const path = join(dir, tag);
  mkdirSync(path);
  const host = join(path, 'host');
  writeFileSync(join(path, 'runtime.c'), code);
  execFileSync('cc', ['-O2', '-g', '-I' + NATIVE_SRC, '-fPIC', '-shared', '-o', join(path, 'libctkwasm.so'), join(path, 'runtime.c')]);
  execFileSync('cc', ['-O2', '-g', '-o', host, join(NATIVE_SRC, 'host.c'), '-L' + path, '-lctkwasm', '-ldl', '-Wl,-rpath,' + path]);
  return { host, path };
}
try {
  const builds = Object.entries(variants).map(([variant, code]) =>
    ({ variant, ...runtime(variant, code), counter: runtime(variant + '-count', instrument(code)) }));
  for (const { name, source, expected } of corpus) {
    if (!['fib', 'prime-stream', 'metacircular', 'compile-factorial'].includes(name)) continue;
    const app = compile(source, name);
    const samples = builds.map(({ variant, host, path, counter }) => {
      if (planner) NativeEntries.prototype.planJumps = variant === 'jump' ? planner : () => {};
      const program = variant === 'ordinary' ? lower(app.core) : app.program;
      const so = join(path, name + '.so');
      const { asm } = compileNative(program, so, path);
      const run = (n, instrumented = false) => {
        const input = 'instantiate 0 ' + so + '\n' + 'invoke 0 x6d61696e\n'.repeat(n);
        const start = probe ? 0 : performance.now();
        const { stdout, stderr, status } = spawnSync(instrumented ? counter.host : host, [],
          { input, encoding: 'utf8', maxBuffer: 3 + (n + 1) * 20 + 512 });
        const elapsed = probe ? 0 : performance.now() - start;
        assert.equal(status, 0, stderr);
        const lines = stdout.trim().split('\n');
        assert.equal(lines.shift(), 'ok');
        assert.equal(lines.length, n);
        for (const line of lines) {
          assert.match(line, /^ok [0-9a-f]+$/);
          const value = decode(BigInt.asIntN(64, BigInt('0x' + line.slice(3))));
          assert.equal(typeof value === 'boolean' ? (value ? '#t' : '#f') : String(value), expected);
        }
        if (!instrumented) return elapsed;
        const [allocs, requests, words, direct, indirect, peak, largest, growth] = stderr.trim().split(' ').map(Number);
        assert.equal(requests, direct + indirect);
        return { allocs, requests, words, direct, indirect, peak, largest, growth };
      };
      return { variant, run, stats: run(1, true), calls: (asm.match(/call ctkw_tail_/g) ?? []).length, ms: [] };
    });
    if (probe) {
      for (const { variant, stats, calls } of samples) console.log(JSON.stringify({ name, variant, stats, calls }));
      continue;
    }
    let n = 1;
    for (const s of samples) {
      s.launch = s.run(0);
      while (s.run(n) < 100 * s.launch) n *= 2;
    }
    for (let round = 0; round < samples.length; round++) {
      for (let i = 0; i < samples.length; i++) {
        const s = samples[(i + round) % samples.length];
        s.ms.push(s.run(n));
      }
    }
    for (const { variant, stats, calls, launch, ms } of samples)
      console.log(JSON.stringify({ commit: process.argv[2], name, variant, expected, stats, calls, n, launch, ms }));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
