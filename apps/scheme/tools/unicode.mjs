// Generate the tables consumed by src/characters.ts from Unicode 15.1 UCD.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
function rows(name) {
  const text = readFileSync(join(root, name + '.txt'), 'utf8');
  if (name !== 'UnicodeData' && !text.startsWith('# ' + name + '-15.1.0.txt'))
    throw Error('Expected Unicode 15.1.0 ' + name);
  return text.split('\n').map(line => line.split('#')[0].trim()).filter(Boolean)
    .map(line => line.split(';').map(s => s.trim()));
}
const hex = s => parseInt(s, 16);
const ranges = {};
function span(name, first, last, delta) {
  const a = ranges[name] ??= [];
  if (a.length && a[a.length - 2] + 1 === first && a[a.length - 1] === delta)
    a[a.length - 2] = last;
  else a.push(first, last, delta);
}
for (const fields of rows('UnicodeData')) {
  const code = hex(fields[0]);
  if (fields[6]) span('digit-value', code, code, Number(fields[6]) - code);
  if (fields[12]) span('char-upcase', code, code, hex(fields[12]) - code);
  if (fields[13]) span('char-downcase', code, code, hex(fields[13]) - code);
}
for (const file of ['DerivedCoreProperties', 'PropList']) {
  const names = new Map([['Alphabetic', 'alphabetic'], ['Lowercase', 'lower-case'],
    ['Uppercase', 'upper-case'], ['White_Space', 'whitespace']]);
  for (const [point, property] of rows(file)) {
    if (!names.has(property)) continue;
    const [start, end = start] = point.split('..').map(hex);
    span('char-' + names.get(property) + '?', start, end, 0);
  }
}
const extra = { upcase: {}, downcase: {}, foldcase: {} };
for (const [point, mode, mapping] of rows('CaseFolding')) {
  const code = hex(point);
  if (mode === 'C' || mode === 'S') span('char-foldcase', code, code, hex(mapping) - code);
  if (mode === 'F') extra.foldcase[code] = mapping.split(' ').map(hex);
}
for (const [point, lower, , upper, condition] of rows('SpecialCasing')) {
  if (condition) continue;
  if (lower.includes(' ')) extra.downcase[hex(point)] = lower.split(' ').map(hex);
  if (upper.includes(' ')) extra.upcase[hex(point)] = upper.split(' ').map(hex);
}
const text = ['// Derived from Unicode 15.1.0, copyright 2023 Unicode, Inc.',
  '// Generated with tools/unicode.mjs. See ../UNICODE-LICENSE.txt.',
  'export const ranges: Record<string, number[]> = {'];
for (const [name, entries] of Object.entries(ranges)) {
  text.push("  '" + name + "': [");
  for (let i = 0; i < entries.length; i += 18)
    text.push('    ' + entries.slice(i, i + 18).join(', ') + ',');
  text.push('  ],');
}
text.push('};', 'export const expansions: Record<string, Record<string, number[]>> = {');
for (const [name, entries] of Object.entries(extra)) {
  text.push('  ' + name + ': {');
  for (const [code, seq] of Object.entries(entries)) text.push('    ' + code + ': [' + seq.join(', ') + '],');
  text.push('  },');
}
text.push('};', '');
writeFileSync(new URL('../src/unicode-data.ts', import.meta.url), text.join('\n'));
