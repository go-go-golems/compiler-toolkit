// Execute selected OpenJDK jtreg method bodies in static wrappers. No C2 IR
// assertions are run. The original sources stay in the third-party cache.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileJvmMid } from '@go-go-golems/ctk-jvm';
import { importJvm } from '@go-go-golems/ctk-jvm-frontend';

const data = JSON.parse(readFileSync(new URL('./jtreg.json', import.meta.url), 'utf8'));
const cache = join(process.argv[2], 'ctk-jtreg-' + data.revision);
const dir = mkdtempSync(join(tmpdir(), 'ctk-jtreg-'));
const run = (bin, ...args) => execFileSync(bin, args, { cwd: dir, encoding: 'utf8' }).trim();
const lo = -2147483648, hi = 2147483647;
const vectors = [
  [0, 0, 0, 0], [lo, lo, lo, lo], [hi, hi, hi, hi],
  [10, 20, -10, -20], [10, -20, 20, -10], [-10, 20, 10, -20], [-10, -20, 20, 10],
  [lo, hi, 0, -1], [hi, lo, 1, -1], [-1, 31, 32, 33], [1, 32, 33, 31],
  [0x55555555, 33, -1, 0], [0xaaaaaaaa | 0, -1, 1, 2],
];

try {
  console.log('OpenJDK revision', data.revision);
  console.log(run('javac', '-version'));
  const groups = data.files.map(({ name, sha256, count, skip }) => {
    const bytes = readFileSync(join(cache, name + '.java'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, name);
    const text = bytes.toString('utf8');
    const header = text.slice(0, text.indexOf('*/') + 2);
    assert.match(header, /GNU General Public License version 2 only/);
    const methods = [];
    // This is a pin-specific extraction, not a general-purpose Java parser.
    for (const [, method, params, body] of text.matchAll(/^    public (?:static |final )?int (\w+)\(([^)]*)\) *\{([\s\S]*?)^    \}/gm)) {
      if (skip.includes(method)) continue;
      const args = params ? params.split(', ') : [];
      assert.ok(args.every(a => /^int \w+$/.test(a)) && args.length <= 4);
      methods.push({ method, arity: args.length, code: 'public static int ' + method + '(' + params + ') {' + body + '}' });
    }
    assert.equal(methods.length, count, name);
    writeFileSync(join(dir, name + '.java'), header + '\npublic class ' + name + ' {\n' + methods.map(m => m.code).join('\n') + '\n}\n');
    return { name, methods };
  });
  run('javac', '--release', '21', '-g:none', ...groups.map(g => g.name + '.java'));
  const calls = [], checks = [];
  for (const { name, methods } of groups) {
    const input = importJvm(readFileSync(join(dir, name + '.class')));
    const out = 'Ctk' + name, bytes = compileJvmMid(input, out);
    writeFileSync(join(dir, out + '.class'), bytes);
    const again = importJvm(bytes);
    for (const { method, arity } of methods) {
      const expr = '.' + method + '(' + Array.from({ length: arity }, (_, i) => 'v[' + i + ']').join(', ') + ')';
      calls.push('System.out.println(' + name + expr + ' + " " + ' + out + expr + ');');
      checks.push({ name, method, arity, input, again });
    }
  }
  writeFileSync(join(dir, 'Check.java'), 'public class Check { public static void main(String[] args) {\n' +
    'for (int[] v : new int[][]{' + vectors.map(v => '{' + v.join(',') + '}').join(',') + '}) {\n' +
    calls.join('\n') + '\n} } }');
  run('javac', '--release', '21', '-g:none', 'Check.java');
  const results = run('java', '-Xverify:all', '-cp', '.', 'Check').split('\n');
  assert.equal(results.length, checks.length * vectors.length);
  let i = 0;
  for (const v of vectors) {
    for (const { name, method, arity, input, again } of checks) {
      const args = v.slice(0, arity);
      const [want, got] = results[i++].split(' ').map(Number);
      const label = name + '.' + method + '(' + args.join(',') + ')';
      assert.equal(input.ir.run(method, args, {})[0], want, label + ' imported Mid');
      assert.equal(got, want, label + ' emitted class');
      assert.equal(again.ir.run(method, args, {})[0], want, label + ' reimported Mid');
    }
  }
  for (const g of groups) console.log('PASS', g.name, g.methods.length, g.methods.map(m => m.method).join(' '));
  console.log('PASS', checks.length, 'methods x', vectors.length, 'vectors =', results.length, 'method/vector rows');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
