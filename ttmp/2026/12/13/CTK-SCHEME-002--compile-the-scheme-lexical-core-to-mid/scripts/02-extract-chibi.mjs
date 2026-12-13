// Offline reproduction. Supply the pinned upstream file as the first argument.
// Write the fixture to stdout and the selection counts to stderr.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const revision = '3e5654a8226770679848c692fc14f228a8c57269';
const bytes = readFileSync(process.argv[2]);
assert.equal(createHash('sha256').update(bytes).digest('hex'),
  '1d712e27d81f7a04c2efefb004d786db512c4855bc6028100990501564810be5');
const lines = [''].concat(bytes.toString('utf8').split('\n'));

// Inclusive line spans, including the definitions and outer forms needed to
// exercise the assertion at each site. No parser for unsupported R7RS syntax.
const sections = [
  ['4.1', 43, 92, [[45, 47], [63], [65], [67], [68], [70], [71, 73], [74, 77], [85, 87], [88, 90]]],
  ['4.2', 94, 394, [[140, 141], [143, 146], [148, 151], [166, 177], [248, 251]]],
  ['5', 632, 696, [[634, 636], [640, 643]]],
  ['6.2', 761, 1069, [[859], [862], [863], [905], [911]]],
  ['6.3', 1071, 1095, [[1073], [1074], [1077], [1078], [1080]]],
];

const site = /^\s*\(test\s/;
const output = [
  ';; Selected unmodified assertion sites and setup from Chibi Scheme.',
  ';; https://github.com/ashinn/chibi-scheme/blob/' + revision + '/tests/r7rs-tests.scm',
  ';; Copyright (c) 2009-2021 Alex Shinn. See COPYING in this directory.',
];
let reviewed = 0, selected = 0;
for (const [name, first, last, spans] of sections) {
  const sites = lines.slice(first, last + 1).filter(line => site.test(line)).length;
  for (const [start, end = start] of spans) {
    const program = lines.slice(start, end + 1);
    assert.equal(program.filter(line => site.test(line)).length, 1);
    const line = start + program.findIndex(line => site.test(line));
    output.push('', ';; L' + line, ...program);
  }
  reviewed += sites;
  selected += spans.length;
  console.error({ name, sites, selected: spans.length, excluded: sites - spans.length });
}
const total = lines.filter(line => site.test(line)).length;
console.error({ total, reviewed, selected, excluded: reviewed - selected, outside: total - reviewed });
console.log(output.join('\n'));
