import assert from 'node:assert/strict';
import test from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compile } from '../src/index.ts';
import { transfer, bases, modes } from './transfer.ts';

const { program, decode } = compile(transfer);
const mid = instantiate(program);
const W = (globalThis as unknown as { WebAssembly: {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object) => { exports: { run: (...args: bigint[]) => unknown[] } };
} }).WebAssembly;
const wasm = new W.Instance(new W.Module(wasmBinary(program)));

for (const mode of modes) {
  test('nested cleanup and pending result, mode ' + mode, () => {
    for (const base of bases) {
      const outer = base + 10n, inner = outer + 100n;
      const results = [
        [inner, 8n], [inner, 9n], [71n, outer], [], [0n],
        [inner, -4n, 3n, 2n, 1n], [-31n, inner, 5n], [77n], [], [50n],
      ];
      const observed = [2n, 6n, 8n, 9n].includes(mode) ? outer : -outer;
      const expected = {
        values: results[Number(mode)],
        specials: { '*scale*': 0n, '*inner*': inner, '*observed*': observed, '*calls*': 1n },
      };
      assert.deepEqual(decode(mid.invoke('run', [mode, base])), expected);
      assert.deepEqual(decode(wasm.exports.run(mode, base)), expected);
    }
  });
}

test('recursive activations retain arguments and restore each binding through a transfer', () => {
  const { program, decode } = compile({
    entry: 'entry', specials: { '*n*': 77, '*sum*': 0 },
    functions: [
      { name: 'entry', params: ['n'], body: ['catch', ':finish', ['call', 'recur', 'n']] },
      { name: 'recur', params: ['n'], body:
        ['let', ['*n*', 'n'],
          ['unwind-protect',
            ['if', ['=', 'n', 0], ['throw', ':finish', ['values', 'n']], ['call', 'recur', ['-', 'n', 1]]],
            ['setq', '*sum*', ['+', '*sum*', '*n*']]]] },
    ],
  });
  const instance = instantiate(program);
  const top = instance.stackPointer!.value;
  for (const n of [0n, 1n, 4n]) {
    assert.deepEqual(decode(instance.invoke('run', [n])), {
      values: [0n], specials: { '*n*': 77n, '*sum*': n * (n + 1n) / 2n },
    });
    assert.equal(instance.stackPointer!.value, top);
  }
});

test('fixed arities are checked while lowering', () => {
  assert.throws(() => compile({
    entry: 'bad', specials: {},
    functions: [{ name: 'bad', params: [], body: ['call', 'bad', 1] }],
  }), /bad expects 0 arguments/);
});
