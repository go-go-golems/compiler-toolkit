// Check the next two bootstrap boundaries without invoking the linker.
import { buildSync } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileSource, translate, speculateWhole, HostRuntime, BUILTIN_OBJECTS } from '@go-go-golems/ctk-js';
const result = {};
const start = `
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
const { program } = compileSource("function twice(x) { return x+x; } console.log(twice(21))");
const { module } = translate(program);
`;
for (const [name, body] of Object.entries({
  translation: 'console.log(module.fns.length);',
  assembly: `import { compileWhole } from './whole.ts';
    import { compileMid } from '@go-go-golems/ctk-backend';
    const p = compileWhole(module);
    console.log(compileMid(p.shell, p.ir, { target: "x64" }).asm.length);`
})) {
  const data = result[name] = {};
  let source;
  try {
    const built = buildSync({ stdin: { contents: start + body, resolveDir: resolve('apps/js/src') },
      write: false, conditions: ['ctk-source'], platform: 'browser', bundle: true,
      format: 'iife', target: 'es2019', logLevel: 'silent' });
    source = built.outputFiles[0].text;
    data.bytes = Buffer.byteLength(source);
  } catch (e) {
    if (!e.errors) throw e;
    data.failedToBundle = e.errors.map(x => [x.location?.file, x.location?.line, x.text]);
    continue;
  }
  try {
    const { program, refused } = compileSource(source);
    data.generated = program.functions.size;
    data.refused = refused.length;
    data.firstRefusals = refused.slice(0, 5).map(x => [x.fn, x.error.message]);
    const { module, skipped } = translate(program);
    data.skipped = skipped.length;
    const { rejected } = speculateWhole(module, { types: false });
    data.rejected = rejected.size;
    data.rejectedNames = [...rejected.keys()];
    const globals = new Set(BUILTIN_OBJECTS.find(o => o.name === 'GlobalObject').props.map(p => p.key));
    const reads = new Set();
    class Probe extends HostRuntime {
      globalGet(name, typeOf) {
        if (!typeOf && !globals.has(name)) reads.add(name);
        return super.globalGet(name, typeOf);
      }
    }
    data.reasons = {};
    for (const why of rejected.values()) {
      const reason = why.replace(/^.*?@\d+ [^:]+: /, '');
      data.reasons[reason] = (data.reasons[reason] ?? 0) + 1;
    }
    const log = [];
    const probe = new Probe(module, Object.assign(Object.create(globalThis), {console: {log: n => log.push(n)}}));
    try { probe.main(); }
    finally {
      data.hostLog = log;
      data.hostEntered = probe.calls.size;
      data.enteredRejections = data.rejectedNames.filter(f => probe.calls.has(f));
      data.hostGlobalsOutsideImage = [...reads];
    }
  } catch (e) {
    data.error = String(e);
  }
}
const text = JSON.stringify(result, null, 2) + '\n';
console.log(text);
writeFileSync(new URL('../sources/boundary.json', import.meta.url), text);
