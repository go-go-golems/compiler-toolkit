// Record the actual functions for this exact workload, including callbacks
// reached through native builtins and constructors. No generated values cross
// the boundary from this training execution to the native execution.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compileSource, translate, HostRuntime, speculateWhole } from '@go-go-golems/ctk-js';

const packages = process.argv[2];
const source = readFileSync(join(packages, 'work/typescript.js'), 'utf8');
const ref = JSON.parse(readFileSync(join(packages, '../sources/typescript.node.json')));
assert.equal(createHash('sha256').update(source).digest('hex'), ref.sha256);
const { program, refused } = compileSource(source);
assert.equal(refused.length, 0);
const { module, skipped } = translate(program);
assert.equal(skipped.length, 0);
let out = '';
const host = new HostRuntime(module, Object.assign(Object.create(globalThis), {
  console: { log(...args) { out += args.join(' ') + '\n'; } }
}));
host.main();
assert.equal(out, ref.stdout);
const entered = [...host.calls.keys()];
const record = { sha256: ref.sha256, functions: module.fns.length, entered: entered.length,
  resumable: [], classes: [], templates: [], rejected: [], names: entered };
const lines = source.split('\n');
for (const f of [...module.fns]) {
  if (!host.calls.has(f.name)) {
    module.remove(f.name);
    continue;
  }
  if (f.meta.resumeKind) record.resumable.push(f.name);
  if (f.values('template_object').length) record.templates.push(f.name);
  if (f.values('class_builder').some(v => !v.attrs.publicMethods)) {
    const pos = Number([...program.functions.values()].find(g => g.id === f.name).address.slice(6));
    const line = source.slice(0, pos).split('\n').length;
    record.classes.push({ name: f.name, line, text: lines[line - 1].trim() });
  }
}
console.log({ ...record, names: undefined });
// Preserve the original diagnostic (pre-fix refusals) on replay.
const archived = JSON.parse(readFileSync(join(import.meta.dirname, '../sources/entered.json')));
assert.deepEqual(entered, archived.names);
mkdirSync(join(import.meta.dirname, 'work'), { recursive: true });
const save = () => writeFileSync(join(import.meta.dirname, 'work/entered.json'), JSON.stringify(record, null, 2) + '\n');
save();
const { rejected } = speculateWhole(module, { types: false });
record.rejected = [...rejected];
console.log(record.rejected);
save();
