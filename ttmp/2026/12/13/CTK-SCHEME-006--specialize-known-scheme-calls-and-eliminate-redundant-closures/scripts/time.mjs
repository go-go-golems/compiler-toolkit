// Run only via the bench/timed override on uu. Measure the existing host
// protocol, including decoding and repeated calls but excluding compilation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';
import { corpus } from './corpus.mjs';

const dir = mkdtempSync(join(tmpdir(), 'ctk-sicp-'));
try {
  const host = buildHost(dir);
  for (const { name, source, expected } of corpus) {
    // Direct recursion, lazy streams, a guest evaluator and a compiler.
    if (!['fib', 'prime-stream', 'metacircular', 'compile-factorial'].includes(name)) continue;
    const so = join(dir, name + '.so');
    compileNative(compile(source, name).program, so, dir);
    const run = n => {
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
    run(1);
    const launch = run(0);
    let n = 1;
    while (run(n) < 100 * launch) n *= 2;
    // Same three-round median protocol as the repository JS comparison.
    const ms = [run(n), run(n), run(n)];
    console.log(JSON.stringify({ commit: process.argv[2], name, expected, n, launch, ms }));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
