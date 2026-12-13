import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MidControl, writeMid } from '@go-go-golems/ctk-mid';
import { method, importFixture } from './01-import.mjs';
import { emit } from './02-emit.mjs';

const input = `public final class Input {
  public static int score(int x) { return (x < 0 ? x - 3 : x + 5) * 2; }
}`;
const runner = `public final class Runner {
  static int divide(int a, int b) { return a / b; }
  public static void main(String[] args) {
    for (String arg: args) {
      int x = Integer.parseInt(arg);
      System.out.println(x + " " + Input.score(x) + " " + Imported.score(x) + " " + Independent.score(x) + " " + Shared.score(x));
    }
    System.out.println(divide(Integer.MIN_VALUE, -1));
  }
}`;
const inputs = [-2147483648, -2147483646, -2147483645, -1073741822, -1073741821, -4, -1,
  0, 1, 5, 1073741818, 1073741819, 2147483642, 2147483643, 2147483647];
const dir = mkdtempSync(join(tmpdir(), 'ctk-jvm-'));
function run(bin, args) {
  console.log('$', bin, ...args);
  return execFileSync(bin, args, { cwd: dir, encoding: 'utf8' }).trim();
}
try {
  console.log(run('javac', ['-version']));
  console.log(run('java', ['--version']));
  writeFileSync(join(dir, 'Input.java'), input);
  run('javac', ['--release', '21', '-g:none', 'Input.java']);
  const bytes = readFileSync(join(dir, 'Input.class'));
  const imported = importFixture(bytes);
  const independent = method((b, x) => b.ret(b['i32.sub'](b['i32.mul'](x, x), x)));
  const shared = method((b, x) => {
    const ctl = new MidControl(b);
    const body = ctl.label('square', ['i32']);
    ctl.goto(body, x);
    const [arg] = ctl.bind(body);
    b.ret(b['i32.mul'](arg, arg));
  });
  for (const [name, p] of [['Imported', imported], ['Independent', independent], ['Shared', shared]]) {
    console.log(name, JSON.stringify(JSON.parse(writeMid(p.module, p.ir)).fns));
    const out = emit(p, name);
    console.log(JSON.stringify({ name, classBytes: out.bytes.length, codeBytes: out.codeLength,
      maxStack: out.maxStack, maxLocals: out.maxLocals, frames: out.frames }));
    writeFileSync(join(dir, name + '.class'), out.bytes);
  }
  console.log('Input class bytes', bytes.length);
  for (const name of ['Input', 'Imported', 'Independent', 'Shared']) {
    const listing = run('javap', ['-v', '-c', name]);
    console.log(listing.slice(listing.indexOf('  public static int score')));
  }
  writeFileSync(join(dir, 'Runner.java'), runner);
  run('javac', ['--release', '21', '-g:none', 'Runner.java']);
  const lines = run('java', ['-Xverify:all', '-cp', '.', 'Runner', ...inputs.map(String)]).split('\n');
  const jvmDivision = Number(lines.pop());
  assert.equal(lines.length, inputs.length);
  console.log('input, javac, imported Mid, emitted JVM, independent Mid, independent JVM, shared Mid, shared JVM');
  for (const [k, line] of lines.entries()) {
    const [x, ref, got, other, square] = line.split(' ').map(Number);
    assert.equal(x, inputs[k]);
    const [m] = imported.ir.run('score', [x], {});
    const [n] = independent.ir.run('score', [x], {});
    const [s] = shared.ir.run('score', [x], {});
    console.log([x, ref, m, got, n, other, s, square].join(', '));
    assert.equal(s, Math.imul(x, x));
    assert.equal(square, s);
    assert.equal(m, ref);
    assert.equal(got, ref);
    assert.equal(n, Number(BigInt.asIntN(32, BigInt(x) * BigInt(x) - BigInt(x))));
    assert.equal(other, n);
  }
  const div = method((b, x) => b.ret(b['i32.div_s'](x, b['i32.const'](-1))));
  assert.equal(jvmDivision, -2147483648);
  assert.throws(() => div.ir.run('score', [jvmDivision], {}), /integer overflow/);
  console.log('MIN_INT / -1 -> Java', jvmDivision, 'Mid i32.div_s traps on integer overflow');
  console.log('PASS', inputs.length, 'inputs per method');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
