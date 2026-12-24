// Is the code of the seven programs the same as before this ticket? WebAssembly, section by section, optimized.
import * as before from '../sources/before/index.ts';
import * as now from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { load } from '../../../../../../apps/prolog/test/reference.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const NAMES = ['custom', 'type', 'import', 'function', 'table', 'memory', 'global', 'export', 'start', 'element', 'code', 'data'];
function sections(w: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 8; i < w.length;) {
    const id = w[i++]; let size = 0;
    for (let shift = 0; ; shift += 7) { const b = w[i++]; size |= (b & 127) << shift; if (b < 128) break; }
    out.set(NAMES[id] ?? String(id), Buffer.from(w.subarray(i, i + size)).toString('hex'));
    i += size;
  }
  return out;
}
for (const [name, { p, q }] of Object.entries(PROGRAMS)) {
  const { clauses, goals } = load(p, q), plain = clauses.map(c => ({ head: c.head, body: c.body }));
  const [a, b] = [before, now].map((m: any) => { const c = m.compile(plain, goals); m.optimize(c); return sections(wasmBinary(c.program)); });
  const differ = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
  console.log(name.padEnd(8), 'code', a.get('code')!.length / 2, 'bytes; sections that differ:', differ.map(k => `${k} (${(a.get(k)?.length ?? 0) / 2} -> ${(b.get(k)?.length ?? 0) / 2})`).join(', ') || 'none');
}
