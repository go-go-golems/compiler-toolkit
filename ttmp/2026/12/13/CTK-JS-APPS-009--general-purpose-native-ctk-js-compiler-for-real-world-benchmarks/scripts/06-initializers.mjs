// Inspect the original syntax and the native driver's helper boundaries.
// Run after scripts/02-programs.mjs has prepared these four inputs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProgram } from '../../../../../../apps/js/src/front/generate.ts';
import { children } from '../../../../../../apps/js/src/front/scopes.ts';
import { outlineInitializers } from '../../../../../../apps/js/src/front/outline.ts';

function inspect(program) {
  let hoisted = 0, properties = 0, mostArrays = 0, largestArray = 0, helpers = 0;
  function walk(n, frame) {
    if (n.type.endsWith('FunctionExpression') || n.type === 'FunctionDeclaration') frame = { arrays: 0 };
    if (n.address) helpers++;
    if (n.type === 'BlockStatement') hoisted = Math.max(hoisted, n.body.filter(s => s.type === 'FunctionDeclaration').length);
    if (n.type === 'ObjectExpression') properties = Math.max(properties, n.properties.length);
    if (n.type === 'ArrayExpression') {
      mostArrays = Math.max(mostArrays, ++frame.arrays);
      largestArray = Math.max(largestArray, n.elements.length);
    }
    for (const child of children(n)) walk(child, frame);
  }
  walk(program, { arrays: 0 });
  return { hoisted, properties, mostArrays, largestArray, helpers };
}
const data = [];
for (const name of ['acorn-parse', 'react-ssr', 'markdown', 'typescript']) {
  const ast = parseProgram(readFileSync(join(import.meta.dirname, 'work', name, 'input.js'), 'utf8'));
  data.push({ name, original: inspect(ast), outlined: inspect(outlineInitializers(ast)) });
}
console.log(JSON.stringify(data, null, 2));
