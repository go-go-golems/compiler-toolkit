// case.test.ts — String.prototype.toUpperCase and toLowerCase (runtime/strmethods.rtq) against the pinned node
// 22.23.5's: the one case table (runtime/case.rtq, generated from that node by tools/gen-case-table.mjs), which the
// regular expressions' Canonicalize reads too (regexp.test.ts checks that side). On WebAssembly every code unit of the
// plane, in strings of 4096 (ß → SS and İ → i̇ among them); on mid's interpreter a sample; on both, short strings
// mixing one-byte and two-byte units and the mappings that change a string's length or width (ÿ → Ÿ, µ → Μ). Not
// mapped, as the table's header says: the final sigma and the supplementary planes.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { captureNode } from '../src/index.ts';
import type { HeapView } from '../src/index.ts';
import { imageModule, onInterpreter, onWasm, place } from './image-harness.ts';
import type { Running } from './image-harness.ts';

const CHECKS = !!process.env['TK_CHECKS'];
const NODE = captureNode();
const SKIP = NODE ? false : 'the pinned node 22.23.5 is not installed (the table is its Unicode)';

const CHUNK = 4096;
const chunks: string[] = [];
for (let from = 0; from < 65536; from += CHUNK) chunks.push(String.fromCharCode(...Array.from({ length: CHUNK }, (_, i) => from + i)));
const mixed = ['', 'abc', 'Hello, World', 'straße', 'İstanbul', 'ÿµ', 'ŉ ǰ ΐ', 'Grünes, 世界! Ωμεγα Жук', 'ﬃ ﬆ ﬓ', 'ǅǈǋ', 'a😀b', 'ſK k K'];

/** node's mappings of the strings, computed by the pinned node */
function expected(strings: string[]): { upper: string[]; lower: string[] } {
  const script = "const s = JSON.parse(require('fs').readFileSync(0, 'utf8')); console.log(JSON.stringify({ upper: s.map(x => x.toUpperCase()), lower: s.map(x => x.toLowerCase()) }));";
  const r = spawnSync(NODE!, ['-e', script], { input: JSON.stringify(strings), encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' }, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`node failed: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** the first unit where two strings differ, for the message */
const firstDifference = (a: string, b: string): string => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const hex = (s: string) => [...s.slice(Math.max(0, i - 1), i + 3)].map(c => c.charCodeAt(0).toString(16)).join(' ');
  return `at ${i}: got ${hex(a)}, node ${hex(b)} (lengths ${a.length}, ${b.length})`;
};

// the interpreter is about a hundred times slower: U+00C0 to U+05BF (Latin-1's letters, Latin Extended, IPA, Greek,
// Cyrillic, Armenian: ß, İ, ſ, ŉ, ǰ, ΐ, և), a quarter of it with TK_CHECKS=1, and the short strings
const sample = String.fromCharCode(...Array.from({ length: CHECKS ? 256 : 1024 }, (_, i) => 0xc0 + i * (CHECKS ? 4 : 1)));
const built = SKIP ? null : imageModule();
for (const [engine, make, units] of [
  ['WebAssembly', onWasm, chunks],
  ['interpreter', onInterpreter, [sample]],
] as const)
  describe(`toUpperCase and toLowerCase on ${engine}`, { skip: SKIP }, () => {
    test(`${units.length === 1 ? `${units[0].length} code units in one string` : `every code unit in ${units.length} strings`}, and ${mixed.length} short strings, as node 22.23.5 maps them`, () => {
      const run: Running = make(built!);
      const strings = [...units, ...mixed];
      const want = expected(strings);
      for (const [k, s] of strings.entries()) {
        for (const [name, dir] of [['upper', want.upper], ['lower', want.lower]] as const) {
          const receiver = place(run, (h: HeapView) => h.string(s));
          const fn = name === 'upper' ? 'StringPrototypeToUpperCase' : 'StringPrototypeToLowerCase';
          // (closure, receiver, new.target, argc, argv): the closure and new.target are not read
          const got = run.heap().readString(run.call(fn, [0n, receiver, 0n, 0, 0]) as bigint);
          if (got !== dir[k]) assert.fail(`to${name === 'upper' ? 'Upper' : 'Lower'}Case of string ${k}: ${firstDifference(got, dir[k])}`);
        }
      }
    });
  });
