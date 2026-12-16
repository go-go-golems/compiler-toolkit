import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid, type MidPlan } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { World } from '../src/world/world.ts';
import type { Bytecode, Code } from '../src/world/bytecode.ts';
import { header, type NativeSites } from '../src/world/native-abi.ts';
import { nativeFlow } from '../src/world/native-flow.ts';
import { frameLayout } from '../src/world/native-frame.ts';
import { inlineOperator, lowerNative } from '../src/world/native-mid.ts';

const min = -(1n << 62n), max = -min - 1n;
const operators: [string, number][] = [
  ['+', 2], ['-', 2], ['*', 2], ['1+', 1], ['1-', 1], ['-', 1],
  ['<', 2], ['>', 2], ['<=', 2], ['>=', 2], ['=', 2], ['/=', 2], ['ZEROP', 1],
  ['EQ', 2], ['NOT', 1], ['NULL', 1], ['+', 0], ['*', 0], ['+', 3], ['*', 3], ['<', 3],
];

// Synthetic, verified schedules put a resume point immediately after callee
// evaluation. The caller controls each operand and each projection separately.
function calls(w: World): NativeSites {
  const program: Bytecode = { bindings: [], functions: [], literals: [] };
  const span = { file: 'operators', start: 0, end: 1 };
  for (const [owner, [operator, count]] of operators.entries()) {
    const name = w.cl(operator);
    assert.equal(inlineOperator(w, name, count), operator);
    const required = Array.from({ length: count }, () => program.bindings.push({
      owner, name, kind: 'lexical', indirect: false, assigned: false, captured: false,
    }) - 1);
    const instructions: Code['instructions'] = [{ op: 'function', name, span }];
    for (const id of required) instructions.push({ op: 'argument', id, span });
    instructions.push({ op: 'call', direct: name, count, span }, { op: 'done', span });
    program.functions.push({ required, instructions, captures: [], optional: [], allowOtherKeys: false });
  }
  const functions = nativeFlow(program).functions.map(fn => {
    const code = program.functions[fn.id], [operator, arity] = operators[fn.id];
    return { ...fn, layout: frameLayout(code, fn), calls: new Map([[arity + 1, operator]]) };
  });
  return { program, functions };
}

function web(w: World, sites: NativeSites, plan: MidPlan) {
  const unit = lowerNative(sites, w, plan);
  const { exports } = instantiateWeb(wasmBinary(unit));
  const words = new BigInt64Array((exports.memory as { buffer: ArrayBuffer }).buffer);
  return { words, enter(id: number) { (exports['fn' + id] as () => void)(); } };
}

test('inline selection requires the standard symbol and a supported primitive arity', () => {
  const w = new World();
  assert.equal(inlineOperator(w, w.uninterned('+'), 2), undefined);
  for (const [name, n] of [['EQ', 1], ['1+', 2], ['-', 0], ['<', 0], ['/=', 3], ['LIST', 1]] as const)
    assert.equal(inlineOperator(w, w.cl(name), n), undefined);
});

for (const plan of [mid.baseline, mid.standard]) test('guarded calls and exact overflow in ' + plan.name, () => {
  const w = new World(), sites = calls(w);
  const { words, enter } = web(w, sites, plan);
  function run(operator: string, args: bigint[], expected: bigint | undefined,
      guard: { evaluated?: bigint; current?: bigint; original?: boolean } = {}) {
    const id = operators.findIndex(([op, n]) => op === operator && n === args.length);
    const { layout } = sites.functions[id];
    const name = w.cl(operator);
    const current = guard.current ?? name;
    words.fill(0n, 0, layout.words);
    const previous = guard.evaluated;
    if (previous !== undefined) {
      words[header.pc] = 1n;
      words.set([-1n, previous], layout.packets[0].offset);
    }
    words.set([current, guard.original === false ? 0n : 1n], layout.functions.get(name)!);
    sites.program.functions[id].required.forEach((key, i) => words.set([args[i], 1n], layout.args.get(key)!));
    enter(id);
    const message = operator + '(' + args + ')';
    const called = expected !== undefined;
    const stopped = current === 0n && previous === undefined ? 0 : 1 + args.length + Number(called);
    assert.equal(words[header.exit], BigInt(stopped), message);
    assert.equal(words[header.steps], BigInt(stopped) - words[header.pc], message);
    assert.equal(words[header.fast], BigInt(called), message);
    assert.equal(words[header.misses], BigInt(!called && stopped > 0), message);
    if (called) {
      assert.equal(words[layout.packets[0].offset], 1n);
      assert.equal(words[layout.packets[0].offset + 1], expected, message);
    } else if (stopped > 0) {
      [previous ?? current, ...args].forEach((x, i) => assert.equal(words[layout.packets[i].offset + 1], x, message));
      if (previous !== undefined) assert.equal(words[layout.packets[0].offset], -1n);
    }
  }

  // Include both endpoints, their neighbours, both signs around zero and the
  // powers of two straddling the square root of the positive fixnum limit.
  const b = 1n << 31n;
  const xs = [min, min + 1n, -b, 1n - b, -2n, -1n, 0n, 1n, 2n, b - 1n, b, max - 1n, max];
  const tagged = (x: bigint) => x < min || x > max ? undefined : 2n * x;
  const truth = (x: boolean) => x ? w.t : w.nil;
  for (const x of xs) {
    run('1+', [2n * x], tagged(x + 1n));
    run('1-', [2n * x], tagged(x - 1n));
    run('-', [2n * x], tagged(-x));
    run('ZEROP', [2n * x], truth(x === 0n));
    for (const y of xs) {
      const args = [x * 2n, y * 2n];
      run('+', args, tagged(x + y));
      run('-', args, tagged(x - y));
      run('*', args, tagged(x * y));
      run('<', args, truth(x < y));
      run('>', args, truth(x > y));
      run('<=', args, truth(x <= y));
      run('>=', args, truth(x >= y));
      run('=', args, truth(x === y));
      run('/=', args, truth(x !== y));
    }
  }
  run('+', [], 0n);
  run('*', [], 2n);
  run('+', [2n, 4n, 6n], 12n);
  run('*', [-4n, 10n, 6n], -60n);
  run('<', [0n, 2n, 0n], w.nil);
  run('+', [max * 2n, 2n, -2n], undefined); // partial overflow, even though the final result fits
  run('*', [min * 2n, -2n, 0n], undefined);
  run('EQ', [w.t, w.t], w.t);
  run('EQ', [w.t, w.nil], w.nil);
  run('NOT', [0n], w.nil);
  run('NULL', [w.nil], w.t);
  run('ZEROP', [w.nil], undefined);
  run('+', [w.t, 2n], undefined);
  run('=', [2n, w.t], undefined);
  run('+', [2n, 4n], undefined, { current: 0n, original: false });
  run('+', [2n, 4n], undefined, { original: false });
  run('+', [2n, 4n], undefined, { evaluated: w.cl('-') });
  run('+', [2n, 4n], 6n, { evaluated: w.cl('+') });

  for (const invalid of [2n, -1n, 1n << 32n, (1n << 32n) + 1n]) {
    words[header.pc] = invalid;
    words[header.exit] = 0n;
    enter(0);
    assert.equal(words[header.exit], -1n);
  }
});
