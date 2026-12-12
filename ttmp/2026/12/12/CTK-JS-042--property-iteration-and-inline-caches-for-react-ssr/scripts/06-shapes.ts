// Inspect the values seen by selection, before the iteration rewrite.
import { readFileSync } from 'node:fs';
import { capture, importProgram, translate, readProfile, speculateWhole } from '@go-go-golems/ctk-js';
const pin = process.argv[2];
const file = pin + '/react-ssr6.js';
const { module } = translate(importProgram(capture(file).listing, readFileSync(file,'utf8')));
const profile = readProfile(readFileSync(pin + '/react-ssr.json', 'utf8'));
const { tjs } = speculateWhole(module, { profile });
for (const f of tjs.fns) {
  if (!/pushStartGenericElement|exports.createElement/.test(f.name)) continue;
  console.log(f.name);
  for (const b of f.blocks) {
    const ops = b.values();
    if (!ops.some(v => /^ForIn/.test(String(v.attrs.builtin)) || v.attrs.key === 'call'
      || v.kind === 'keyed_load' || v.attrs.builtin === 'JSGetKeyed')) continue;
    console.log(b.name);
    for (const v of ops) console.log(v.ref, v.kind, v.attrs.builtin ?? v.attrs.key ?? '', v.args.map(x => x.ref).join(','), v.loc?.where);
  }
}
