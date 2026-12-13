// Run with batch node --conditions=ctk-source --cpu-prof --cpu-prof-dir=... 08-observe.mjs
// Only the JS frontend changed between the two revisions. Use the same backend for both.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { streamX64 } from '@go-go-golems/ctk-backend';
import { children } from '../../../../../../apps/js/src/front/scopes.ts';
import { parseProgram } from '../../../../../../apps/js/src/front/generate.ts';

const work = join(import.meta.dirname, 'work');
const src = readFileSync(join(work, 'markdown/input.js'), 'utf8');
let table;
function visit(n) {
  if (n.type === 'ArrayExpression' && (!table || n.elements.length > table.elements.length)) table = n;
  for (const child of children(n)) visit(child);
}
visit(parseProgram(src));
const input = 'function table(){ return ' + src.slice(table.start, table.end) + '; }';
const results = [];
for (const rev of ['3d2384a', 'f513789']) {
  const dir = join(work, rev);
  mkdirSync(dir, { recursive: true });
  const archive = join(dir, 'app.tar');
  execFileSync('git', ['archive', '-o', archive, rev, 'apps/js/src', 'apps/js/runtime', 'apps/js/package.json']);
  execFileSync('tar', ['-xf', archive, '-C', dir]);
  const { compileSource } = await import(join(dir, 'apps/js/src/front/generate.ts'));
  const { streamProgram } = await import(join(dir, 'apps/js/src/whole.ts'));
  const { program } = compileSource(input);
  const done = new Error('table emitted');
  const steps = [];
  // Mark this call in the CPU profile. Do not link or evaluate free variables.
  function emitTable(writer, ir) {
    tk.instrument({ after(e) {
      steps.push({ kind: e.kind, pass: e.name, selfMs: +e.self.toFixed(2) });
    } }, () => tk.stage('streamX64.emit', () => writer.emit(ir), ir));
  }
  try {
    streamProgram(program, (shell, declarations) => {
      let bytes = 0;
      const writer = streamX64(shell, declarations, text => { bytes += Buffer.byteLength(text) + 1; });
      return { emit(ir) {
        if (ir.fns[0].name !== 'table#call') return writer.emit(ir);
        const midValues = ir.fns[0].size;
        bytes = 0;
        emitTable(writer, ir);
        results.push({ rev, midValues, bytes, steps });
        throw done;
      } };
    }, (fn, why) => { throw new Error(fn + ': ' + why); });
    throw new Error('missing table body');
  } catch (e) {
    if (e !== done) throw e;
  }
}
console.log(JSON.stringify({ host: process.version, offset: table.start, results }, null, 2));
