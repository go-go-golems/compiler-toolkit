// bench-args.test.ts — bench/run.ts's options: --simd adds wazero's SIMD engine, except when --engines names a list
// without wazero (timed runs leave wazero out since 2026-12-06).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../bench/run.ts';

test('bench options: --simd adds wazero-compiler+simd unless --engines leaves wazero out', () => {
  assert.ok(parseArgs(['--simd']).engines.includes('wazero-compiler+simd'));
  assert.deepEqual(parseArgs(['--engines', 'native,native-novec', '--simd']).engines, ['native', 'native-novec']);
  assert.deepEqual(parseArgs(['--engines', 'native,wazero-compiler', '--simd']).engines, ['native', 'wazero-compiler', 'wazero-compiler+simd']);
  assert.equal(parseArgs(['--engines', 'native', '--simd']).simd, true);
});
