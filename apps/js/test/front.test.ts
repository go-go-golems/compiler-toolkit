// front.test.ts — apps/js's own front end (CTK-JS-019): the assembler's layout, where scopes put bindings, what is
// refused, and one program of the features that are easiest to get wrong (per-iteration bindings, finally blocks
// under break, continue and return, iterator closing, destructuring, accessors, the TDZ) against node's output
// (fixtures/front/semantics.stdout, printed by node 22.23.5). The corpus, the ladder and test262 check the rest
// (tools/front-check.ts, ladder.ts's front columns, tools/test262.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Assembler, BytecodeLabel as Label, FrontEndError, HostRuntime, analyze, compileSource, parseProgram, printInstr, translate } from '../src/index.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'front');

/** a program's output on ign's interpreter */
function run(text: string): string {
  const { program, refused } = compileSource(text);
  assert.deepEqual(refused.map(r => r.error.message), []);
  const { module, skipped } = translate(program);
  assert.deepEqual(skipped.map(s => s.error.message), []);
  let out = '';
  const write = process.stdout.write;
  process.stdout.write = ((chunk: unknown) => ((out += String(chunk)), true)) as typeof process.stdout.write;
  try {
    new HostRuntime(module).runMain(t => (out += t));
  } finally {
    process.stdout.write = write;
  }
  return out;
}

test('a jump past 255 bytes is laid out with Wide, and lands where it should', () => {
  const asm = new Assembler();
  const end = new Label();
  asm.emit('LdaTrue');
  asm.emit('JumpIfTrue', end);
  for (let i = 0; i < 150; i++) asm.emit('LdaSmi', 100);
  asm.bind(end);
  asm.emit('Return');
  const f = asm.finish({ id: 'f', name: 'f', address: 'src@0', parameterCount: 1, registerCount: 0 });
  const jump = f.instrs[1];
  assert.equal(printInstr(jump), `JumpIfTrue.Wide [${f.instrs[f.instrs.length - 1].offset - jump.offset - 1}]`);
});

test('a binding a closure reads lives in a context slot; the others in registers', () => {
  const a = analyze(parseProgram('let kept = 1, local = 2; const f = () => kept; local++;'));
  const vars = a.root.scope.vars;
  assert.deepEqual(vars.get('kept')!.location, { kind: 'context', slot: 2 });
  assert.equal(vars.get('local')!.location!.kind, 'register');
  assert.equal(a.root.scope.hasContext, true);
});

test('every function is compiled, called or not; what ign cannot run is refused by function, with why', () => {
  const { program, refused } = compileSource('function never() { return 1; }\nfunction gen() { return 1n; }\nconsole.log(1);');
  assert.deepEqual([...program.functions.values()].map(f => f.id), ['main', 'never']);
  assert.equal(refused.length, 1);
  assert.equal(refused[0].fn, 'gen');
  assert.ok(refused[0].error instanceof FrontEndError);
  assert.equal(refused[0].error.what, 'a BigInt literal');
});

test('constants are exact: non-integral numbers, two-byte and long strings', () => {
  assert.equal(run('console.log(1 / 3, 0.1 + 0.2, "✓\u{1F600}", "x".repeat(2000).length, "y" + "z".repeat(1500));'), `${1 / 3} ${0.1 + 0.2} ✓\u{1F600} 2000 y${'z'.repeat(1500)}\n`);
});

test('the semantics program prints what node printed', () => {
  assert.equal(run(readFileSync(join(FIXTURES, 'semantics.js'), 'utf8')), readFileSync(join(FIXTURES, 'semantics.stdout'), 'utf8'));
});

test('a plain function joins register values and its caller catches a failed load', () => {
  assert.equal(run(`
    function read(x, useDefault) {
      let value;
      if (useDefault) value = 21;
      else value = x.n;
      return value + value;
    }
    try {
      console.log(read(null, true), read({n: 3}, false));
      read(null, false);
    } catch (e) {
      console.log('caught');
    }
  `), '42 6\ncaught\n');
});

test('identical nested bodies receive stable keys in source order independently of function ids', () => {
  const { program, refused } = compileSource('function a(){return function same(){return 7}} function b(){return function same(){return 7}}');
  assert.deepEqual(refused, []);
  const twins = [...program.functions.values()].filter(f => f.name === 'same');
  assert.equal(twins.length, 2);
  assert.notEqual(twins[0].id, twins[1].id);
  assert.match(twins[0].key, /\.1$/);
  assert.equal(twins[1].key, twins[0].key.slice(0, -1) + '2');
});
