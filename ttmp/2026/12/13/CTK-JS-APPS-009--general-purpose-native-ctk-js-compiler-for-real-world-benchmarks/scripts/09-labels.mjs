// Reconstruct the input order without generating bytecode or compiling the bundle.
// Valid for this receipt with zero source refusals. Lowering rejects reserve an index.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProgram } from '../../../../../../apps/js/src/front/generate.ts';
import { outlineInitializers } from '../../../../../../apps/js/src/front/outline.ts';
import { lowerClasses } from '../../../../../../apps/js/src/front/classes.ts';
import { analyze } from '../../../../../../apps/js/src/front/scopes.ts';
const dir = join(import.meta.dirname, 'work/typescript');
const text = readFileSync(join(dir, 'input.js'), 'utf8');
const log = readFileSync(join(dir, 'compiler.log'), 'utf8');
const analysis = analyze(lowerClasses(outlineInitializers(parseProgram(text))));
const fns = Array.from(analysis.fnOf.values());
if (/^source /m.test(log) || !log.startsWith('compiling ' + fns.length + ' functions')) throw Error('declaration order not verified');
// The root is the first emitted symbol in program.s. Use f717 from this exact compiler.
for (const arg of process.argv.slice(2)) {
  const fn = fns[Number(arg) - 717];
  const {start, end} = fn.node;
  console.log(JSON.stringify({ label: arg, name: fn.name, parent: fn.parent?.name,
    start, end, line: text.slice(0, start).split('\n').length, header: text.slice(start, Math.min(end, start + 100)) }));
}
