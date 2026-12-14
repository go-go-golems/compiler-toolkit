// Exercise the trusted checkout's displayed JS, including the commands people try first.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, statSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd, args, input) {
  console.log('$', cmd, ...args);
  return execFileSync(cmd, args, { input, encoding: 'utf8' }).trim();
}
function example(file) {
  const matches = [...readFileSync(file, 'utf8').matchAll(/^```js\n([\s\S]*?)^```/gm)];
  assert(matches.length);
  console.log(matches.length, 'JavaScript blocks');
  console.log(file);
  return run(process.execPath, ['--conditions=ctk-source', '--input-type=module'],
    matches.map(m => m[1]).join('\n'));
}
// Check manifests against the lockfile without reinstalling any dependencies.
run('npm', ['ci', '--dry-run', '--offline', '--ignore-scripts', '--no-audit', '--no-fund']);
const simple = example('README.md');
console.log(simple);
assert.match(simple, /add [^\n]+[\s\S]*const 42[\s\S]*\n42$/);
const intro = example('packages/toolkit/README.md');
console.log(intro);
assert.match(intro, /shl .*mul-pow2/);
const emitted = example('packages/backend/README.md');
console.log(emitted.split('\n')[0], 'and an AArch64 listing');
assert.match(emitted, /^42\n[\s\S]*\bret\b/);
const scheme = ['-s', 'scheme', '-w', 'apps/scheme', '--', 'examples/03-hygiene.scm'];
assert.equal(run('npm', ['run', ...scheme]), '42');
const core = JSON.parse(run('npm', ['run', ...scheme, 'core']));
assert.match(JSON.stringify(core), /tmp/);
console.log('Scheme result 42, Core keys', Object.keys(core));
for (const app of ['automata', 'halide', 'minikanren', 'egraph']) {
  const output = run('npm', ['run', '-s', app === 'egraph' ? 'demo' : 'example', '-w', 'apps/' + app]);
  assert(output.length);
  const expected = {
    automata: /states: \[ 12, 4, 3 \], witness: null/,
    halide: /domain runs 1 plan runs 3/,
    minikanren: /checked[\s\S]*specialized[\s\S]*ground/,
    egraph: /strengthFirst .*cost: 5[\s\S]*cleanupFirst .*cost: 4/,
  };
  assert.match(output, expected[app]);
  console.log(output);
}
const listing = run('node', ['--conditions=ctk-source', 'apps/evm/src/cli.ts', '--listing', '-'],
  '{ mstore(0, add(40, 2)) return(0, 32) }\n');
console.log(listing);
assert.match(listing, /PUSH1 0x2a[\s\S]*RETURN/);
const baseline = run('node', ['--conditions=ctk-source', 'apps/evm/src/cli.ts', '--baseline', '--listing', '-'],
  '{ mstore(0, add(40, 2)) return(0, 32) }\n');
console.log(baseline);
assert.match(baseline, /ADD[\s\S]*RETURN/);
const out = mkdtempSync(join(tmpdir(), 'ctk-docs-'));
try {
  const binary = join(out, 'hygiene.wasm');
  writeFileSync(binary, execFileSync('npm', ['run', ...scheme, 'wasm']));
  const message = run('npm', ['run', '-s', 'wasm', '-w', 'apps/wasm', '--', 'validate', binary]);
  console.log(message);
  assert.match(message, /^valid: /);
  console.log(run('npm', ['run', 'build', '-w', 'apps/workbench', '--', '--languages', '--out', out]));
  assert(statSync(join(out, 'workbench-languages.html')).size);
} finally {
  rmSync(out, { recursive: true });
}
