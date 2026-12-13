// Run once under Node to build the standalone compiler.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileSource, translate, compileWhole } from '@go-go-golems/ctk-js';
import { compileToSo } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { bundle } from './bundle.mjs';

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const source = await bundle(readFileSync(join(import.meta.dirname, 'entry.js'), 'utf8'));
writeFileSync(join(out, 'compiler.js'), source);
const { program, refused } = compileSource(source);
const { module, skipped } = translate(program);
const record = {
  functions: program.functions.size,
  translated: module.fns.length,
  diagnostics: [...refused, ...skipped].map(r => [r.fn, r.error.message]),
};
console.log(record);
// Two equal spaces below the signed 2 GiB limit, leaving 32 MiB for static data.
const p = compileWhole(module, { ics: false, stdin: true, gc: { semispace: 1008 * 1024 * 1024 } });
record.diagnostics.push(...p.rejected);
record.compiled = p.compiled.length;
console.log(record);
writeFileSync(join(out, 'names.json'), JSON.stringify(Object.fromEntries(p.shell.names)));
buildWasiHost(out);
compileToSo({ module: p.shell, ir: p.ir }, join(out, 'compiler.so'), out, { opt: false, importsThrow: false });
record.buildPeakKiB = process.resourceUsage().maxRSS;
writeFileSync(join(out, 'build.json'), JSON.stringify(record, null, 2) + '\n');
console.log(record);
