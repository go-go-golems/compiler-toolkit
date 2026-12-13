// Observe actual operations on our inputs. A host feature test can take another path on native.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compileSource, translate, HostRuntime, BUILTIN_OBJECTS } from '@go-go-golems/ctk-js';

const read = path => readFileSync(path, 'utf8');
const packages = process.argv[2];
const image = new Map(BUILTIN_OBJECTS.map(o => [o.name, o.props]));
const globals = new Set(image.get('GlobalObject').map(p => p.key));
const missing = new Map();
for (const name of ['Object', 'Function', 'String', 'Number', 'Boolean', 'RegExp', 'Date', 'Array', 'Symbol',
  'Math', 'JSON', 'Map', 'Set', 'Uint16Array', 'Uint8Array', 'Uint32Array', 'DataView', 'BigInt']) {
  const value = globalThis[name];
  const object = image.get('GlobalObject').find(p => p.key === name)?.value.object;
  for (const [host, id, label] of [[value, object, name], [value.prototype, name + 'Prototype', name + '.prototype']]) {
    if (!host) continue;
    const keys = new Set(image.get(id)?.map(p => p.key));
    for (const key of Object.getOwnPropertyNames(host)) {
      const fn = Object.getOwnPropertyDescriptor(host, key).value;
      if (typeof fn === 'function' && key !== 'constructor' && !keys.has(key)) missing.set(fn, label + '.' + key);
    }
  }
}

function observe(name) {
  const self = name === 'frontend';
  const source = read(self ? join(import.meta.dirname, 'work/frontend.js') : join(packages, 'work', name + '.js'));
  const ref = JSON.parse(read(self ? join(import.meta.dirname, '../sources/self.json') : join(packages, '../sources', name + '.node.json')));
  assert.equal(createHash('sha256').update(source).digest('hex'), ref.sha256);
  const { module, skipped } = translate(compileSource(source).program);
  assert.equal(skipped.length, 0);
  const data = { functions: module.fns.length, resumable: 0, complexClasses: 0, templates: 0, used: {} };
  for (const f of module.fns) {
    if (f.meta.resumeKind) data.resumable++;
    data.complexClasses += f.values('class_builder').filter(v => !v.attrs.baseMethods).length;
    data.templates += f.values('template_object').length;
  }
  const hit = key => { data.used[key] = (data.used[key] ?? 0) + 1; };
  class Observe extends HostRuntime {
    globalGet(k, inside) {
      if (!globals.has(k) && k !== 'publish') hit((inside ? 'typeof ' : 'global ') + k);
      return super.globalGet(k, inside);
    }
    call(c, r, a) {
      if (missing.has(c)) hit('method ' + missing.get(c));
      if (c?.name === 'classBuilder') hit('class builder');
      return super.call(c, r, a);
    }
    generator(f, ...a) { hit('generator ' + f); return super.generator(f, ...a); }
    invokeAsync(f, ...a) { hit('async ' + f); return super.invokeAsync(f, ...a); }
  }
  let out = '', compile;
  const host = { console: { log(...args) { out += args.join(' ') + '\n'; } }, publish(f) { compile = f; } };
  new Observe(module, Object.assign(Object.create(globalThis), host)).main();
  if (self) {
    const app = compile(read(join(packages, 'work/mustache.js')));
    assert.equal(app.refused.length, 0);
    data.compiled = app.program.functions.size;
  } else assert.equal(out, ref.stdout);
  console.log(name, JSON.stringify(data));
  return data;
}
const results = {};
for (const name of ['markdown', 'frontend', 'typescript']) results[name] = observe(name);
writeFileSync(join(import.meta.dirname, '../sources/blockers.json'), JSON.stringify(results, null, 2) + '\n');
