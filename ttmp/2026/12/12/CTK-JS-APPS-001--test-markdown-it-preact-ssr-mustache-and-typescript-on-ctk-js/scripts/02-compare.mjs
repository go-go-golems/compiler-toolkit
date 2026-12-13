// One route per process. Keep the current stage if the process cannot finish.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Console } from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { compileSource, compileWhole, HostRuntime, importProgram, runWhole, translate } from '@go-go-golems/ctk-js';

const [name, route] = process.argv.slice(2);
assert(['mustache', 'preact', 'preact-sync', 'markdown', 'typescript'].includes(name));
assert(['source', 'import'].includes(route));
const root = import.meta.dirname;
const source = readFileSync(join(root, 'work', name + '.js'), 'utf8');
const dir = resolve(root, '../sources');
const expected = JSON.parse(readFileSync(join(dir, name + '.node.json')));
assert.equal(createHash('sha256').update(source).digest('hex'), expected.sha256);
const record = { name, route, sha256: expected.sha256, host: 'unreached', native: 'unreached' };
function checkpoint(stage) {
  record.stage = stage;
  writeFileSync(join(dir, name + '.' + route + '.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(name, route, stage);
}
function compare() {
  checkpoint(route);
  const { program, refused } = route === 'source' ? compileSource(source) :
    { program: importProgram(readFileSync(join(root, 'work', name + '.listing'), 'latin1'), source), refused: [] };
  record.functions = program.functions.size;
  record.refusals = refused.length;
  if (refused.length) record.firstRefusal = String(refused[0].fn) + ': ' + refused[0].error.message;
  checkpoint('translate');
  const { module, skipped } = translate(program);
  record.translated = module.fns.length;
  record.skipped = skipped.length;
  if (skipped.length) record.firstSkip = skipped[0].error.message;
  checkpoint('host');
  let actual = '';
  const sink = new Writable({ write(chunk, _, done) { actual += chunk; done(); } });
  const globals = Object.create(globalThis, { console: { value: new Console(sink) } });
  try {
    new HostRuntime(module, globals).runMain(text => { actual += text; });
    record.host = actual === expected.stdout ? 'match' : 'different';
    if (record.host === 'different') record.hostStdout = actual;
  } catch (e) {
    record.host = 'error';
    record.hostError = String(e);
  }
  if (refused.length || skipped.length) {
    record.native = 'incomplete input';
    return;
  }
  // wholeFunction (apps/js/src/whole.ts:544) refuses every resumable function.
  // Record this preflight separately from actual compileWhole rejections.
  const resumable = module.fns.filter(f => f.meta.resumeKind);
  if (resumable.length) {
    record.native = 'ineligible';
    record.resumable = resumable.length;
    record.firstResumable = [resumable[0].name, resumable[0].meta.resumeKind];
    return;
  }
  checkpoint('compileWhole');
  const p = compileWhole(module);
  record.rejected = p.rejected.size;
  if (p.rejected.size) {
    record.native = 'rejected';
    record.firstRejection = [...p.rejected][0];
    return;
  }
  checkpoint('native');
  const r = runWhole(p, 'native');
  record.exit = r.code;
  record.native = r.code === 0 && r.stdout === expected.stdout ? 'match' : 'different';
  if (record.native === 'different') {
    record.nativeStdout = r.stdout;
    record.nativeStderr = r.stderr;
  }
}

try {
  compare();
  checkpoint('complete');
  if (record.host !== 'match' || record.native !== 'match') process.exitCode = 1;
} catch (e) {
  record.error = String(e);
  checkpoint(record.stage);
  console.error(e);
  process.exitCode = 1;
}
console.log(JSON.stringify(record));
