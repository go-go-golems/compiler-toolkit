import test from 'node:test';
import assert from 'node:assert/strict';
import { builtins, word } from '../src/builtins.ts';

test('word evaluators preserve precision until the opcode specifies truncation', () => {
  const max = word(-1n), minSigned = 1n << 255n;
  const samples: [string, bigint[], bigint][] = [
    ['add', [max, 1n], 0n], ['sub', [0n, 1n], max], ['mul', [max, max], 1n],
    ['div', [max, 0n], 0n], ['sdiv', [minSigned, max], minSigned],
    ['sdiv', [word(-7n), 2n], word(-3n)], ['smod', [word(-7n), 2n], max],
    ['mod', [1n, 0n], 0n], ['addmod', [max, 1n, 3n], 1n],
    ['mulmod', [max, 2n, 7n], 2n], ['mulmod', [max, max, 0n], 0n],
    ['exp', [max, max], max], ['exp', [0n, 0n], 1n],
    ['slt', [max, 0n], 1n], ['sgt', [0n, max], 1n],
    ['byte', [0n, minSigned], 128n], ['byte', [31n, 257n], 1n],
    ['byte', [max, max], 0n], ['shl', [max, 1n], 0n], ['shr', [256n, max], 0n],
    ['sar', [max, minSigned], max], ['sar', [255n, 1n], 0n],
    ['signextend', [0n, 128n], word(-128n)], ['signextend', [max, 128n], 128n],
  ];
  for (const [name, args, expected] of samples) {
    const op = builtins.get(name)!;
    assert.equal(op.args, args.length, name);
    assert.equal(op.evaluate!(...args), expected, name);
  }
});
