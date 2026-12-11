// 13-wasm-division-opcount.mjs — CTK-JS-017 integration: counts division, remainder and multiply opcodes in Wasm modules
// (apps/wasm's decoder). Run from the repository root: node --conditions=ctk-source ttmp/…/scripts/13-wasm-division-opcount.mjs A.wasm B.wasm
const { decode } = await import(process.cwd() + '/apps/wasm/src/binary.ts');
const { readFileSync } = await import('node:fs');
for (const p of process.argv.slice(2)) {
  const d = decode(new Uint8Array(readFileSync(p)));
  const n = new Map();
  const walk = x => { if (Array.isArray(x)) return x.forEach(walk); if (x && typeof x === 'object') { if (typeof x.op === 'string') n.set(x.op, (n.get(x.op) ?? 0) + 1); for (const [k, v] of Object.entries(x)) if (k !== 'op' && typeof v === 'object') walk(v); } };
  d.codes.forEach(c => walk(c.body));
  const ks = ['i32.div_u','i32.div_s','i32.rem_u','i32.rem_s','i64.div_u','i64.div_s','i64.rem_u','i64.rem_s','i32.mul','i64.mul','i64.shr_u'];
  console.log(p.split('/').slice(-3).join('/'), ks.map(k => `${k} ${n.get(k) ?? 0}`).join(', '));
}
