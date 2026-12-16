// All measurements come from tools/bench/uu.sh. The Gate test checks results only.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import { buildRuntime, compileToSo, hostTarget, NATIVE_SRC } from '@go-go-golems/ctk-run/native';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';

const include = [resolve(dirname(process.execPath), '../include/node'), '/usr/include/node', '/usr/local/include/node']
  .find(path => existsSync(resolve(path, 'node_api.h')));
const [revision, label] = process.argv.slice(2);
const now = revision ? () => performance.now() : () => 0;
const root = mkdtempSync(resolve(tmpdir(), 'cl16-transport-'));

function build(width) {
  const program = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] });
  const sig = Array(width).fill('i64');
  const scalar = program.declare('scalar', sig, sig);
  const memory = program.declare('memory', [], []);
  const increment = (b, word) => b['i64.add'](word, b['i64.const'](2n));
  program.define(scalar, (b, ...args) => b.ret(...args.map(a => increment(b, a))));
  program.define(memory, b => {
    const zero = b['i32.const'](0);
    for (let i = 0; i < width; i++) {
      const at = { offset: 8 * i, align: 3 };
      b['i64.store'](zero, increment(b, b['i64.load'](zero, at)), at);
    }
    b.ret();
  });
  program.exportFunction('scalar', scalar);
  program.exportFunction('memory', memory);
  const unit = program.finish();
  unit.ir.apply(tk.std.verifySSA);
  unit.ir.apply(verifyMid);
  return { unit, sig: { params: sig, results: sig } };
}

function sample(width) {
  const { unit, sig } = build(width);
  const module = resolve(root, 'probe-' + width + '.so');
  const addon = resolve(root, 'probe-' + width + '.node');
  compileToSo({ module: unit.module, ir: unit.ir.clone() }, module, root, { target: hostTarget(), verify: true });
  execFileSync('cc', ['-shared', '-fPIC', '-O2', '-Wall', '-I', include, '-I', NATIVE_SRC,
    fileURLToPath(new URL('./01-transport.c', import.meta.url)), module, '-o', addon], { stdio: 'inherit' });
  const host = createRequire(import.meta.url)(addon);
  const pipe = nativeInstance(unit, root);
  try {
    const ways = {
      scalar: words => words.set(pipe.invoke('scalar', Array.from(words), sig)),
      lanes: host.lanes, memory: host.memory,
    };
    assert.throws(() => host.memory(new BigInt64Array(width + 1)), /wrong word count/);
    function run(mode, count, round) {
      const body = ways[mode];
      const storage = new BigInt64Array(width + 2).fill(-9n);
      const words = storage.subarray(1, width + 1);
      for (let i = 0; i < width; i++) words[i] = BigInt(-2 * i);
      const start = now();
      for (let i = 0; i < count; ++i) body(words);
      const ms = now() - start;
      assert.equal(storage[0], -9n);
      assert.equal(storage[width + 1], -9n);
      for (let i = 0; i < width; i++) assert.equal(words[i], BigInt(2 * (count - i)));
      if (round >= 0) console.log(JSON.stringify({ revision, label, arch: process.arch, node: process.version,
        width, mode, round, count, ms, ns: ms * 1e6 / count, checksum: String(words[width - 1]) }));
    }
    // 4,864 crossings = RET4's measured class edit batch. Balance every
    // possible ordering of three transports once. Warm each mode once.
    const count = revision ? 4864 : width + 1;
    for (const mode in ways) run(mode, count, -1);
    const orders = ['slm', 'sml', 'lms', 'lsm', 'msl', 'mls'];
    for (const [round, order] of orders.entries())
      for (const key of order) run(({ s: 'scalar', l: 'lanes', m: 'memory' })[key], count, round);
  } finally { pipe.close(); }
}

try {
  buildRuntime(root);
  // Primary, the pair returned by the counter, and the four live words
  // when the counter suspends in its notification callback.
  for (const width of [1, 2, 4]) sample(width);
} finally { rmSync(root, { recursive: true, force: true }); }
