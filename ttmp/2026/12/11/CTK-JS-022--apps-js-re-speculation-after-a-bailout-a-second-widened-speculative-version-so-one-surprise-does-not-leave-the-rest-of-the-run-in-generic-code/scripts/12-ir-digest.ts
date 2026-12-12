// 12-ir-digest.ts — CTK-JS-022: a digest of an unprofiled whole program's mid IR under the collector's stress options
// (the gate's gc-native files), to tell whether a change of apps/js reaches that build at all. From apps/js of the
// tree to ask, so that the packages resolve there:
//   cp TICKET/scripts/12-ir-digest.ts test/zz-digest.ts && batch node --conditions=ctk-source test/zz-digest.ts strfast
import { createHash } from 'node:crypto';
import { compileWhole, importProgram, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';
for (const name of process.argv.slice(2)) {
  const c = fixture(`${name}.js`);
  const p = compileWhole(translate(importProgram(c.listing, c.source)).module, { gc: { interval: 1, verify: true } });
  const h = createHash('sha256');
  for (const f of p.ir.fns as any[]) {
    const id = new Map<any, number>();
    const no = (v: any) => { if (!id.has(v)) id.set(v, id.size); return id.get(v); };
    h.update(`fn ${f.name}\n`);
    for (const b of f.blocks) for (const v of b.values()) h.update(`${b.name} ${no(v)} ${v.kind} ${(v.args ?? []).map(no).join(',')} ${JSON.stringify(v.attrs ?? {}, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x))}\n`);
  }
  console.log(`${name}: ${p.ir.fns.length} functions, ${h.digest('hex').slice(0, 16)}`);
}
