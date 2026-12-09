// 04-interface.ts — what each Wasm module imports and exports (kinds and names), and how many tables it defines:
// whether a function reference can cross its interface.  node --conditions=ctk-source scripts/04-interface.ts A.wasm …
import { readFileSync } from 'node:fs';
import { decode } from '@go-go-golems/ctk-wasm';
import { WASM3 } from '@go-go-golems/ctk-mid';
for (const p of process.argv.slice(2)) {
  const m = decode(new Uint8Array(readFileSync(p)), { features: WASM3 });
  const imp = m.imports.map(i => `${i.desc.kind}`).reduce((a: any, k) => (a[k] = (a[k] ?? 0) + 1, a), {});
  console.log(p.split('/').slice(-3, -1).join('/'), 'imports', JSON.stringify(imp), 'exports', m.exports.map(e => `${e.kind}:${e.name}`).join(' '), 'tables', m.tables.length);
}
