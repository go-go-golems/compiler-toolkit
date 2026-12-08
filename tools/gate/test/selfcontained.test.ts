// selfcontained.test.ts — the gate is a tool of its own (CTK-029 design-doc/02 §3): what a repository is (its suites,
// hosts, events, data, campaigns) is in its .gate.d/, and the gate's code imports nothing of the repository it is in.
//
// The rules, checked on every .ts file of the package (not node_modules, out):
//   1. a relative import (`from`, `import()`, `new URL(…, import.meta.url)`) stays inside the package;
//   2. a bare import is a node built-in (`node:…`), or the package's own name (its types, as a .gate.d/ script imports
//      them);
//   3. the gate's own code (not its tests, not the simulation, which models this repository) names no path of this
//      repository in its code: no string that starts a path under apps/, packages/ or ttmp/ (comments are prose and
//      may).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { withoutComments } from '../refs.ts';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = (JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8')) as { name: string }).name;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === 'out') continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(m?ts|m?js)$/.test(n)) out.push(p);
  }
  return out;
}

/** files that hold such an import as data, in a string: the tests of refs.ts and of this scan */
const DATA = ['test/refs.test.ts', 'test/selfcontained.test.ts'];
/** specifiers a file holds as data, in the text of scripts it writes into another repository: the toy's .gate.d/ and
 * ticket scripts import their helper by the toy's own subpath import (CTK-033 D0) */
const DATA_SPECS: Record<string, string[]> = { 'test/toy.test.ts': ['#gate/lib.ts'] };

const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|new URL\(\s*)(['"])([^'"]+)\1/g;

test('the gate imports nothing outside its package: relative imports stay in it, bare ones are node built-ins or itself', () => {
  const bad: string[] = [];
  let n = 0;
  for (const f of files(HERE)) {
    if (DATA.includes(relative(HERE, f))) continue;
    const code = withoutComments(readFileSync(f, 'utf8'));
    for (const m of code.matchAll(SPEC)) {
      const spec = m[2]!;
      n++;
      if (spec.startsWith('.')) {
        const to = relative(HERE, resolve(dirname(f), spec));
        if (to.startsWith('..')) bad.push(`${relative(HERE, f)}: ${spec}`);
      } else if (!spec.startsWith('node:') && spec !== SELF && !/^https?:/.test(spec) && !DATA_SPECS[relative(HERE, f)]?.includes(spec)) bad.push(`${relative(HERE, f)}: ${spec} (not a node built-in)`);
    }
  }
  assert.ok(n > 100, `found ${n} imports: the scan sees them`);
  assert.deepEqual(bad, []);
});

test("the gate's code names no path of this repository (its tests and the simulation may: they are about it)", () => {
  const bad: string[] = [];
  for (const f of files(HERE)) {
    const rel = relative(HERE, f);
    if (rel.startsWith('test/') || rel.startsWith('sim/')) continue;
    const code = withoutComments(readFileSync(f, 'utf8'));
    code.split('\n').forEach((l, i) => {
      if (/['"`](?:\.\.\/)*(?:apps|packages|ttmp)\//.test(l)) bad.push(`${rel}:${i + 1}: ${l.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('the scan catches what it is for', () => {
  const code = withoutComments(`import x from '../../apps/c/src/x.ts';\n// '../apps/y' in a comment\nconst p = 'ttmp/x';`);
  assert.deepEqual([...code.matchAll(SPEC)].map(m => m[2]), ['../../apps/c/src/x.ts']);
  assert.ok(/['"`](?:\.\.\/)*(?:apps|packages|ttmp)\//.test(code.split('\n')[2]!));
  assert.ok(!/['"`](?:\.\.\/)*(?:apps|packages|ttmp)\//.test(code.split('\n')[1]!));
});

test('the gate points at documentation that exists: README sections, user-guide sections, no suites.ts', () => {
  const headings = (f: string) => readFileSync(join(HERE, f), 'utf8').split('\n').filter(l => /^#{1,4} /.test(l)).map(l => l.replace(/^#+ /, ''));
  const readme = headings('README.md');
  const guide = new Set(headings('docs/user-guide.md').map(h => h.split(' ')[0]!.replace(/\.$/, '')));
  const bad: string[] = [];
  for (const f of files(HERE)) {
    const rel = relative(HERE, f);
    // the move out of suites.ts is history there; this test names what it looks for
    if (rel === 'test/same-plans.test.ts' || rel === 'test/selfcontained.test.ts') continue;
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/README\.md, "([^"]+)"/g)) if (!readme.includes(m[1]!.replace(/\n\/\/ /g, ' '))) bad.push(`${rel}: README.md, "${m[1]}": no such section`);
    for (const m of text.matchAll(/user-guide\.md §(\d+(?:\.\d+)?)/g)) if (!guide.has(m[1]!)) bad.push(`${rel}: user-guide.md §${m[1]}: no such section`);
    if (/(?<![\w-])suites\.ts\b/.test(text)) bad.push(`${rel}: names suites.ts, which is gone (.gate.d/)`);
  }
  assert.deepEqual(bad, []);
});
