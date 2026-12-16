import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid, type MidPlan } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { bytecodeCompiler, native, reader, Session, World, type Activation, type NativeLink } from '../src/index.ts';
import { header } from '../src/world/native-abi.ts';
import { inlineOperator } from '../src/world/native-arithmetic.ts';
import { web } from './native-web.ts';

const min = -(1n << 62n), max = -min - 1n;
const operators: [string, number][] = [
  ['+', 2], ['-', 2], ['*', 2], ['1+', 1], ['1-', 1], ['-', 1],
  ['<', 2], ['>', 2], ['<=', 2], ['>=', 2], ['=', 2], ['/=', 2], ['ZEROP', 1],
  ['EQ', 2], ['NOT', 1], ['NULL', 1], ['+', 0], ['*', 0], ['+', 3], ['*', 3], ['<', 3],
  ['+', 1], ['*', 1], ['-', 3], ['=', 3], ['/=', 1],
];

function compile(w: World, source: string, plan: MidPlan, link: NativeLink) {
  const input = reader(w, source);
  try {
    const g = native(link).plan(plan).extend(bytecodeCompiler(w, input.read()!), w);
    const sites = g.get('sites');
    const widths = sites.functions.map(fn => fn.layout.words);
    const target = link(g.get('mid'), widths);
    return { sites, target, words: new BigInt64Array(Math.max(...widths)) };
  } finally { input.close(); }
}

test('inline selection requires the standard symbol and a supported primitive arity', () => {
  const w = new World();
  assert.equal(inlineOperator(w, w.uninterned('+'), 2), undefined);
  for (const [name, n] of [['EQ', 1], ['1+', 2], ['-', 0], ['<', 0], ['/=', 3], ['LIST', 1]] as const)
    assert.equal(inlineOperator(w, w.cl(name), n), undefined);
});

const engines = [[mid.baseline, web], [mid.standard, web], [mid.standard, nativeWindow]] as const;
for (const [plan, link] of engines) test('guarded calls and exact overflow in ' + plan.name + ' ' + link.name, t => {
  const w = new World();
  const lambdas = operators.map(([op, count]) => {
    const args = Array.from({ length: count }, (_, i) => 'x' + i).join(' ');
    return '(lambda (' + args + ') (' + op + ' ' + args + '))';
  });
  const { sites, target, words } = compile(w, '(values ' + lambdas.join(' ') + ')', plan, link);
  t.after(() => target.close());
  // A raw frame lets the test vary the callable obtained before argument
  // evaluation independently of both the current binding and its projection.
  function run(operator: string, args: bigint[], expected: bigint | undefined,
      guard: { evaluated?: bigint; current?: bigint; original?: boolean } = {}) {
    const id = 1 + operators.findIndex(([op, n]) => op === operator && n === args.length);
    const { layout } = sites.functions[id];
    const code = sites.program.functions[id];
    const lookup = code.instructions.findIndex(op => op.op === 'function');
    const call = code.instructions.findIndex(op => op.op === 'call');
    const name = w.cl(operator);
    const current = guard.current ?? name;
    words.fill(0n, 0, layout.words);
    const previous = guard.evaluated;
    if (previous !== undefined) {
      words[header.pc] = BigInt(lookup + 1);
      words.set([-1n, previous], layout.packets[0].offset);
    }
    words.set([current, guard.original === false ? 0n : 1n], layout.functions.get(name)!);
    code.required.forEach((key, i) => {
      words.set([args[i], 1n], layout.args.get(key)!);
      if (previous !== undefined) words[layout.locals.get(key)!] = args[i];
    });
    target.invoke(id, words);
    const message = operator + '(' + args + ')';
    const called = expected !== undefined;
    const unbound = current === 0n && previous === undefined;
    const stopped = unbound ? lookup : call + Number(called);
    assert.equal(words[header.exit], BigInt(stopped), message);
    assert.equal(words[header.steps], BigInt(stopped) - words[header.pc], message);
    assert.equal(words[header.fast], BigInt(called), message);
    assert.equal(words[header.misses], BigInt(!called && !unbound), message);
    if (called) {
      assert.equal(words[layout.packets[0].offset], 1n);
      assert.equal(words[layout.packets[0].offset + 1], expected, message);
    } else if (!unbound) {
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
  run('+', [-14n], -14n);
  run('*', [0n], 0n);
  run('+', [2n, 4n, 6n], 12n);
  run('-', [14n, 4n, 6n], 4n);
  run('*', [-4n, 10n, 6n], -60n);
  run('<', [0n, 2n, 0n], w.nil);
  run('=', [2n, 2n, 4n], w.nil);
  run('/=', [2n], w.t);
  run('/=', [w.t], undefined);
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
  run('+', [2n, 4n], undefined, { evaluated: w.cl('+'), current: 0n, original: false });
  run('+', [2n, 4n], 6n, { evaluated: w.cl('+') });

  for (const invalid of [2n, -1n, 1n << 32n, (1n << 32n) + 1n]) {
    words[header.pc] = invalid;
    words[header.exit] = 0n;
    target.invoke(1, words);
    assert.equal(words[header.exit], -1n);
  }
});

function activation(args: Map<number, bigint>, pc = 0, stack: bigint[][] = []): Activation {
  return { pc, stack, args, locals: [], slots: new Map() };
}

test('ordinary branches publish only the chosen packets and lexical bindings', t => {
  const w = new World();
  const input = reader(w, `(values
    (lambda (x &optional (y (if x 3 7) p))
      (setq x (if p y x))
      (values x y p (if x (values) (values 9 4))))
    (lambda () (values))
    (lambda () (multiple-value-prog1 (service) (values 8 2)))
    (lambda () (values (service) (values 3 5) (values)))
    (lambda (x) (let ((a x) (b 7)) (setq a b) (values a x b))))`);
  t.after(() => input.close());
  const graph = bytecodeCompiler(w, input.read()!);
  const { functions } = graph.get('bytecode');
  const target = native(web).compile(graph, w, { resolve: () => undefined, matches: () => false });
  t.after(() => target.close());
  const { required: [x], optional: [y] } = functions[1];
  const cases: [bigint, bigint | undefined, bigint[]][] = [
    [0n, undefined, [0n, 6n, w.nil, w.nil]], // integer zero is true
    [w.nil, undefined, [w.nil, 14n, w.nil, 18n]],
    [0n, w.nil, [w.nil, w.nil, w.t, 18n]], // explicit NIL skips the default
    [w.nil, 0n, [0n, 0n, w.t, w.nil]],
  ];
  for (const [a, b, expected] of cases) {
    const args = new Map([[x, a]]);
    if (b !== undefined) args.set(y, b);
    const frame = activation(args);
    const req = target.resume(1, frame);
    assert.equal(functions[1].instructions[req.pc].op, 'done');
    assert.deepEqual(frame.stack, [expected]);
    assert.deepEqual(frame.locals.map(id => frame.slots.get(id)), expected.slice(0, 3));
  }
  const empty = activation(new Map());
  target.resume(2, empty);
  assert.deepEqual(empty.stack, [[]]);

  // The incoming result is longer than the static constructors of either
  // receiving lambda. Preserve it by identity unless the source requests one.
  for (const result of [[], [2n, 4n, 6n, w.t, w.nil]]) {
    for (const id of [3, 4]) {
      const code = functions[id].instructions;
      const frame = activation(new Map(), code.findIndex(op => op.op === 'call') + 1, [result]);
      const req = target.resume(id, frame);
      assert.equal(code[req.pc].op, 'done');
      if (id === 3) {
        assert.equal(frame.stack[0], result);
        assert.equal(req.wordsOut, 0);
      } else assert.deepEqual(frame.stack, [[result[0] ?? w.nil, 6n, w.nil]]);
    }
  }
  const grouped = functions[5];
  const saved = activation(new Map([[grouped.required[0], 16n]]));
  const scope = target.resume(5, saved);
  assert.equal(grouped.instructions[scope.pc].op, 'scope');
  const leave = target.resume(5, { ...saved, pc: scope.pc + 1 });
  assert.equal(grouped.instructions[leave.pc].op, 'leave');
  assert.deepEqual(saved.locals.map(id => saved.slots.get(id)), [16n, 14n, 14n]);
  assert.deepEqual(saved.stack, [[14n, 16n, 14n]]);
});

test('kernel entry initializes arguments at done and falls through to the ordinary block when rejected', t => {
  const s = new Session(), w = s.world;
  t.after(() => s.close());
  const input = reader(w, '(defun bounded (x y) (+ (* x x) y))');
  t.after(() => input.close());
  const graph = bytecodeCompiler(w, input.read()!);
  const code = graph.get('bytecode').functions[1];
  const [x, y] = code.required;
  let replaced = false;
  const target = native(nativeWindow).compile(graph, w, {
    resolve: () => undefined, matches: name => !replaced || name !== w.cl('*'),
  });
  t.after(() => target.close());
  for (const [value, success] of [[-6n, true], [max * 2n, false], [w.nil, false], [8n, true], [8n, false]] as const) {
    const frame = activation(new Map([[x, value], [y, 2n]]));
    const req = target.resume(1, frame);
    assert.equal(req.kernel, success ? 1 : -1);
    assert.equal(req.fast, 0);
    assert.equal(req.misses, 0);
    assert.deepEqual(frame.locals, code.required);
    assert.deepEqual([...frame.slots], [[x, value], [y, 2n]]);
    assert.equal(code.instructions[req.pc].op, success ? 'done' : 'block');
    assert.deepEqual(frame.stack, success ? [[value * value / 2n + 2n]] : []);
    if (value === 8n) replaced = true;
  }
});

test('a call miss publishes both the preceding assignment and evaluated operand packets', t => {
  const s = new Session(), w = s.world;
  t.after(() => s.close());
  const input = reader(w, '(lambda (x) (values 11 (+ (setq x 17) x)))');
  t.after(() => input.close());
  const graph = bytecodeCompiler(w, input.read()!);
  const code = graph.get('bytecode').functions[1], [x] = code.required;
  const target = native(web).compile(graph, w, { resolve: () => undefined, matches: () => false });
  t.after(() => target.close());
  const frame = activation(new Map([[x, 2n]]));
  const req = target.resume(1, frame);
  assert.equal(req.misses, 1);
  assert.equal(code.instructions[req.pc].op, 'call');
  assert.equal(frame.slots.get(x), 34n);
  assert.deepEqual(frame.stack, [[22n], [w.symbol(w.cl('+')).function.get()], [34n], [34n]]);
});

test('the widest lambda determines how many complete pages the module needs', t => {
  // N packet positions consume (1 + N) + 2 * (N - 1) lanes for this
  // constructor. Choose the first N whose frame exceeds one page.
  const lanes = 65536 / BigInt64Array.BYTES_PER_ELEMENT;
  const n = Math.floor((lanes - header.size + 1) / 3) + 1;
  const w = new World(), input = reader(w, '(lambda () (values ' + '0 '.repeat(n - 1) + '9))');
  t.after(() => input.close());
  const g = native(web).plan(mid.baseline).extend(bytecodeCompiler(w, input.read()!), w);
  const sites = g.get('sites');
  assert.equal(sites.functions[1].layout.words, header.size + 3 * n - 1);
  const unit = g.get('mid');
  assert.equal(unit.module.mems[0].limits.min, 2);
  const target = web(unit, sites.functions.map(fn => fn.layout.words));
  t.after(() => target.close());
  const { layout } = sites.functions[1];
  const words = new BigInt64Array(layout.words);
  target.invoke(1, words);
  assert.equal(words[layout.packets[0].offset], BigInt(n));
  assert.equal(words[layout.packets[0].offset + n], 18n);
});
