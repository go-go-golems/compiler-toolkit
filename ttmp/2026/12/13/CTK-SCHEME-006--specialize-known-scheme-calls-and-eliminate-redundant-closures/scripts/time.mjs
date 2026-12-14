// Run only via the bench/timed override on uu. Measure the existing host
// protocol, including decoding and repeated calls but excluding compilation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, decode, read, expand } from '@go-go-golems/ctk-scheme';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';
import { corpus } from './corpus.mjs';

const variants = { specialized: (source, name) => compile(source, name).program };
if (existsSync(new URL('./variants/', import.meta.url))) {
  const old = await import('./variants/expand.ts');
  const dispatcher = await import('./variants/lower.ts');
  const ordinary = await import('./variants/ordinary.ts');
  variants.original = (s, n) => dispatcher.lower(old.expand(read(s, n)));
  variants.ordinary = (s, n) => ordinary.lower(expand(read(s, n)));
}

const dir = mkdtempSync(join(tmpdir(), 'ctk-sicp-'));
try {
  const host = buildHost(dir);
  for (const { name, source, expected } of corpus) {
    // Direct recursion, lazy streams, a guest evaluator and a compiler.
    if (!['fib', 'prime-stream', 'metacircular', 'compile-factorial'].includes(name)) continue;
    const samples = Object.entries(variants).map(([variant, build]) => {
      const so = join(dir, name + '-' + variant + '.so');
      compileNative(build(source, name), so, dir);
      return { variant, so, ms: [] };
    });
    const run = (so, n) => {
      const input = 'instantiate 0 ' + so + '\n' + 'invoke 0 x6d61696e\n'.repeat(n);
      const start = performance.now();
      const text = execFileSync(host, [], { input, encoding: 'utf8', maxBuffer: 3 + (n + 1) * 20 });
      const elapsed = performance.now() - start;
      const lines = text.trim().split('\n');
      assert.equal(lines.shift(), 'ok');
      assert.equal(lines.length, n);
      for (const line of lines) {
        assert.match(line, /^ok [0-9a-f]+$/);
        const value = decode(BigInt.asIntN(64, BigInt('0x' + line.slice(3))));
        assert.equal(typeof value === 'boolean' ? (value ? '#t' : '#f') : String(value), expected);
      }
      return elapsed;
    };
    // Aim for a launch contribution below 1% of a sample. Each result is
    // "ok " plus at most sixteen hex digits and a newline.
    let n = 1;
    for (const sample of samples) {
      run(sample.so, 1);
      sample.launch = run(sample.so, 0);
      while (run(sample.so, n) < 100 * sample.launch) n *= 2;
    }
    // Use a common batch size. Rotate the variants across the three rounds.
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < samples.length; i++) {
        const s = samples[(i + round) % samples.length];
        s.ms.push(run(s.so, n));
      }
    }
    for (const { variant, launch, ms } of samples)
      console.log(JSON.stringify({ commit: process.argv[2], name, variant, expected, n, launch, ms }));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
