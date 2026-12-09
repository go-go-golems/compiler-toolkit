// 02-count-polls.ts — for each Wasm module, what the translation puts after calls: direct calls, those marked `eh`
// (followed by a pending-exception poll), call_indirects, and the `exn.pending` values (polls plus dispatch reads), and
// whether the module uses exception handling at all (throw, rethrow, throw_ref, tags).
//   node --conditions=ctk-source scripts/02-count-polls.ts A.wasm B.wasm …
import { readFileSync } from 'node:fs';
import { decode, validate, translate } from '@go-go-golems/ctk-wasm';
import { WASM3, usesExceptionHandling, importCount } from '@go-go-golems/ctk-mid';

for (const path of process.argv.slice(2)) {
  const m = decode(new Uint8Array(readFileSync(path)), { features: WASM3 });
  validate(m, WASM3);
  const ir = translate(m, WASM3);
  let calls = 0, eh = 0, indirect = 0, pending = 0;
  for (const f of ir.fns as any[])
    for (const v of f.values() as any[]) {
      if (v.kind === 'call') { calls++; if (v.attrs.eh) eh++; }
      else if (v.kind === 'call_indirect') indirect++;
      else if (v.kind === 'exn.pending') pending++;
    }
  const imports = importCount(m, 'func');
  const throws = m.codes.reduce((n, c) => n + c.body.filter(i => i.op === 'throw' || i.op === 'rethrow' || i.op === 'throw_ref').length, 0);
  console.log(`${path.split('/').slice(-3).join('/')}: ${ir.fns.length} functions, ${imports} imported; tags ${m.tags.length}, throws ${throws}, uses EH ${usesExceptionHandling(m)}; calls ${calls} (eh ${eh}), call_indirect ${indirect}, exn.pending ${pending}`);
}
