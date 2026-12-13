// A separate JDK test. No Java tools are needed to build or use either compiler.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mid, MidControl } from '@go-go-golems/ctk-mid';
import { compileJvmMid } from '@go-go-golems/ctk-jvm';
import { readClass } from '@go-go-golems/ctk-jvm/classfile';
import { importJvm } from '@go-go-golems/ctk-jvm-frontend';

const source = `public final class Input {
  public static int score(int x) { return (x < 0 ? x - 3 : x + 5) * 2; }
  public static int sumTo(int n) {
    int sum = 0;
    while (n > 0) { sum += n; n--; }
    return sum;
  }
  public static int mix(int x, int shift) {
    return score(x) + scramble(x, shift) - bias();
  }
  private static int scramble(int x, int k) {
    return ((x << k) | (x >>> -k)) ^ (x >> k);
  }
  private static int bias() { return -70000; }
}`;
const driver = `public final class Runner {
  public static void main(String[] args) {
    for (String s: args) {
      int x = Integer.parseInt(s), n = x & 15, k = x ^ 33;
      System.out.println(x + " " + Input.score(x) + " " + Imported.score(x)
          + " " + Input.sumTo(n) + " " + Imported.sumTo(n)
          + " " + Input.mix(x,k) + " " + Imported.mix(x,k)
          + " " + Independent.swap(x,k,n) + " " + Independent.retry(x));
    }
  }
}`;

// A cyclic edge assignment, deliberately constructed without a Java input.
function independent() {
  const m = mid.program(), f = m.declare('swap', ['i32', 'i32', 'i32'], ['i32']);
  m.exportFunction('swap', f);
  m.define(f, (b, x, y, n) => {
    const ctl = new MidControl(b);
    const loop = ctl.label('loop', ['i32', 'i32', 'i32']);
    const exit = ctl.label('exit', ['i32', 'i32']);
    ctl.goto(loop, x, y, n);
    const [a, c, count] = ctl.bind(loop);
    b.br(count, loop.block.to(c, a, b['i32.sub'](count, b['i32.const'](1))), exit.block.to(a, c));
    const [left, right] = ctl.bind(exit);
    b.ret(b['i32.sub'](left, right));
  });
  const retry = m.declare('retry', ['i32'], ['i32']);
  m.exportFunction('retry', retry);
  m.define(retry, (b, x) => {
    const exit = b.block('exit');
    // An untaken backedge must still have a valid target and verifier frame.
    b.br(b['i32.sub'](x, x), b.current.to(), exit.to());
    b.at(exit).ret(x);
  });
  return m.finish();
}

function evaluator(p) {
  const ctx = { call: (index, args) => p.ir.run(p.module.names.get(index), args, ctx) };
  return (method, ...args) => p.ir.run(method, args, ctx)[0];
}

const dir = mkdtempSync(join(tmpdir(), 'ctk-jvm-'));
const run = (bin, ...args) => {
  console.log('$', bin, ...args);
  return execFileSync(bin, args, { cwd: dir, encoding: 'utf8' }).trim();
};
function stats(bytes) {
  const c = readClass(bytes);
  console.log(c.name, bytes.length, 'class bytes');
  for (const m of c.methods)
    console.log(m.name + m.descriptor, m.code.length, 'code bytes, stack', m.maxStack, 'locals', m.maxLocals);
}
try {
  console.log(run('java', '--version'));
  console.log(run('javac', '-version'));
  writeFileSync(join(dir, 'Input.java'), source);
  run('javac', '--release', '21', '-g:none', 'Input.java');
  const bytes = readFileSync(join(dir, 'Input.class'));
  const input = importJvm(bytes), standalone = independent();
  const imported = compileJvmMid(input, 'Imported');
  const paired = compileJvmMid(standalone, 'Independent');
  for (const b of [bytes, imported, paired]) stats(b);
  writeFileSync(join(dir, 'Imported.class'), imported);
  writeFileSync(join(dir, 'Independent.class'), paired);
  writeFileSync(join(dir, 'Runner.java'), driver);
  run('javac', '--release', '21', '-g:none', 'Runner.java');
  const inputs = [-2147483648, -2147483646, -2147483645, -1073741822, -1073741821, -4, -1,
    0, 1, 5, 1073741818, 1073741819, 2147483642, 2147483643, 2147483647];
  const results = run('java', '-Xverify:all', '-cp', '.', 'Runner', ...inputs.map(String)).split('\n');
  assert.equal(results.length, inputs.length);
  const midInput = evaluator(input), midOut = evaluator(importJvm(imported));
  const built = evaluator(standalone), round = evaluator(importJvm(paired));
  for (const [i, line] of results.entries()) {
    const [x, score, gotScore, sum, gotSum, mix, gotMix, swap, retry] = line.split(' ').map(Number);
    const n = x & 15, k = x ^ 33;
    assert.equal(x, inputs[i]);
    console.log('x', x, 'score', score, 'sum', sum, 'mix', mix, 'swap', swap);
    for (const [method, args, want, got] of [
      ['score', [x], score, gotScore], ['sumTo', [n], sum, gotSum], ['mix', [x, k], mix, gotMix],
    ]) {
      assert.equal(got, want, method + ' JVM ' + x);
      assert.equal(midInput(method, ...args), want, method + ' Mid ' + x);
      assert.equal(midOut(method, ...args), want, method + ' re-import ' + x);
    }
    const expected = (n & 1 ? k - x : x - k) | 0;
    assert.equal(retry, x);
    assert.equal(swap, expected);
    assert.equal(built('swap', x, k, n), expected);
    assert.equal(round('swap', x, k, n), expected);
  }
  console.log('PASS', inputs.length, 'inputs each for score, sumTo, mix, swap and retry');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
