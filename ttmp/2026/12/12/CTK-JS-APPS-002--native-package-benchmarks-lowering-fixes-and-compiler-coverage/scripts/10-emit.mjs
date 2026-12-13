// Transpile the source frontend's local TypeScript dependencies, once in Node
// and once inside CTK. Keep the latter output for the next stage.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { captureNode, compileSource, translate, HostRuntime } from '@go-go-golems/ctk-js';

const work = join(import.meta.dirname, 'work');
const source = resolve('apps/js/src');
const compiler = join(work, 'transpiler.js');
const transpiler = buildSync({
  stdin: { contents: `
    import ts from 'typescript';
    publish((text, fileName) => {
      const r = ts.transpileModule(text, {
        fileName, reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
      });
      return [r.outputText, r.diagnostics.map(d => d.code)];
    });
  `, resolveDir: resolve(process.argv[2]) },
  bundle: true, platform: 'node', format: 'iife', write: false, define: { process: 'undefined' },
}).outputFiles[0].text;
writeFileSync(compiler, transpiler);
const files = ['bytecodes', 'decode', 'listing', 'program', 'source', 'verify',
  'front/assembler', 'front/classes', 'front/generate', 'front/scopes'].map(f => f + '.ts');
const node = captureNode();
assert(node);
const reference = JSON.parse(execFileSync(node, ['-e', `
  const fs = require('node:fs');
  const [compiler, source, ...files] = process.argv.slice(1);
  let emit;
  require('node:vm').compileFunction(fs.readFileSync(compiler, 'utf8'), ['publish'])(fn => { emit = fn; });
  console.log(JSON.stringify(files.map(f => emit(fs.readFileSync(source + '/' + f, 'utf8'), f))));
`, compiler, source, ...files], { encoding: 'utf8' }));

const { program, refused } = compileSource(transpiler);
assert.equal(refused.length, 0);
const { module, skipped } = translate(program);
assert.equal(skipped.length, 0);
let emit;
new HostRuntime(module, Object.assign(Object.create(globalThis), { publish(fn) { emit = fn; } })).main();
console.log('TypeScript running in CTK', module.fns.length);
const outputs = [];
for (const [i, file] of files.entries()) {
  const text = readFileSync(join(source, file), 'utf8');
  const [js, diagnostics] = emit(text, file);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(reference[i][1], []);
  assert(js === reference[i][0], file + ' differs from Node');
  const dest = join(work, 'emitted', file);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, js);
  outputs.push({ file, inputBytes: Buffer.byteLength(text), bytes: Buffer.byteLength(js),
    sha256: createHash('sha256').update(js).digest('hex') });
  console.log(file, 'match', Buffer.byteLength(js));
}
writeFileSync(join(import.meta.dirname, '../sources/emission.json'), JSON.stringify({
  node: execFileSync(node, ['--version'], { encoding: 'utf8' }).trim(), functions: module.fns.length, outputs
}, null, 2) + '\n');
