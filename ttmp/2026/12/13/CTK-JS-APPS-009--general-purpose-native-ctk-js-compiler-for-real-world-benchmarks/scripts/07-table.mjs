// Compare TJS for the largest array expression with and without the data path.
// No target execution. Some entries reference variables from the containing script.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileSource, parseProgram } from '../../../../../../apps/js/src/front/generate.ts';
import { children } from '../../../../../../apps/js/src/front/scopes.ts';
import { boilerplateOf } from '../../../../../../apps/js/src/source.ts';
import { translate } from '../../../../../../apps/js/src/translate.ts';
import { speculateWhole } from '../../../../../../apps/js/src/whole.ts';
const source = readFileSync(join(import.meta.dirname, 'work/markdown/input.js'), 'utf8');
let table;
function visit(n) {
  if (n.type === 'ArrayExpression' && (!table || n.elements.length > table.elements.length)) table = n;
  for (const child of children(n)) visit(child);
}
visit(parseProgram(source));
const kinds = {};
function count(e) {
  kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  if (e.kind === 'array') e.elements.forEach(count);
}
count(boilerplateOf(table));
const { program } = compileSource('function table(){ return ' + source.slice(table.start, table.end) + '; }');
const { module } = translate(program);
function measure(ics) {
  const { tjs } = speculateWhole(module, { types: false, ics });
  const values = tjs.fn('table').values();
  const calls = {};
  for (const v of values) if (v.kind === 'runtime_call') calls[v.attrs.builtin] = (calls[v.attrs.builtin] ?? 0) + 1;
  return { ics, values: values.length, calls };
}
console.log(JSON.stringify({ offset: table.start, entries: table.elements.length, kinds, expanded: measure(true), data: measure(false) }, null, 2));
