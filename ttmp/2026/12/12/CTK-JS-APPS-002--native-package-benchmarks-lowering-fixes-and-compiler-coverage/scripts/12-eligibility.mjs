// The first untyped whole-program pass reports unsupported functions before Mid is built.
import { readFileSync, writeFileSync } from 'node:fs';
import { compileSource, translate, speculateWhole } from '@go-go-golems/ctk-js';
const source = readFileSync(new URL('work/frontend.js', import.meta.url), 'utf8');
const { program } = compileSource(source);
const { module } = translate(program);
const byId = new Map([...program.functions.values()].map(f => [f.id, f]));
const { rejected } = speculateWhole(module, { types: false });
const reasons = {};
for (const [fn, why] of rejected) {
  const address = byId.get(fn).address;
  const reason = why.replace(/^.*?@\d+ [^:]+: /, '');
    const group = reasons[reason] ??= [];
  const entry = { fn, address, why };
  if (address.startsWith('class@')) {
    const pos = Number(address.slice(6));
    entry.line = source.slice(0, pos).split('\n').length;
    entry.definition = source.split('\n')[entry.line - 1].trim();
  }
  group.push(entry);
}
console.log(JSON.stringify(reasons));
writeFileSync(new URL('../sources/native-eligibility.json', import.meta.url),
  JSON.stringify({ functions: module.fns.length, rejected: rejected.size, reasons }, null, 2) + '\n');
