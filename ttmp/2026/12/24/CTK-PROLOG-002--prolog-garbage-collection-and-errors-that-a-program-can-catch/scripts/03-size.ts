// The seven programs before the ticket (sources/versions/before) and now: bytes of optimized WebAssembly,
// where they come from, and the tables of live words.
//   node --conditions=ctk-source --stack-size=4000 scripts/03-size.ts
import * as base from '../sources/versions/before/index.ts';
import * as proto from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { load } from '../../../../../../apps/prolog/test/reference.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

/** bytes of the body of each function, by its name */
function bodies(w: Uint8Array, names: readonly string[]): Map<string, number> {
  const out = new Map<string, number>(); let i = 8;
  const leb = () => { let n = 0; for (let s = 0; ; s += 7) { const b = w[i++]; n |= (b & 127) << s; if (b < 128) return n; } };
  while (i < w.length) {
    const id = w[i++], size = leb(), end = i + size;
    if (id === 10) for (let k = 0, n = leb(); k < n; k++) { const size = leb(); out.set(names[k], size); i += size; }
    i = end;
  }
  return out;
}
const goalsToo = process.argv[2] === 'goals', group = (name: string) => /^\$(set|mark|forward|moved|mark_frames|move_frames|collect|collect\/\d+)$/.test(name) ? 'collector' : /^\$(no_room|too_large|copy|throw|full|error|push|fetch|partial|eval|overflow|indicator|row|body|extend)$/.test(name) ? 'errors, goals' : 'program';
console.log(`| Program | Before | Without a collector | With it | its predicates, before | now | collector | errors, goals | slot table | live words |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|`);
for (const [name, { p, q }] of Object.entries(PROGRAMS) as [string, { p: string; q: string }][]) {
  const { clauses, goals } = load(p, q), plain = clauses.map(c => ({ head: c.head, body: c.body })), more = goalsToo ? proto.readProgram('q :- ( true ; call(_) ).').clauses[0].body : [];
  const [a, b, c] = ([[base, {}], [proto, { collect: false }], [proto, {}]] as [any, object][]).map(([m, o]) => { const c = m.compile(plain, [...goals, ...more], o); m.optimize(c); return { c, w: wasmBinary(c.program) as Uint8Array }; });
  const sum = { program: 0, collector: 0, 'errors, goals': 0 } as Record<string, number>;
  for (const [f, size] of bodies(c.w, c.c.names.functions)) sum[group(f)] += size;
  let old = 0; for (const [, size] of bodies(a.w, a.c.names.functions)) old += size;
  const info = c.c.program.module.datas.at(-1).bytes.length, words = new Int32Array(c.c.program.module.datas.at(-1).bytes.slice().buffer), slots = c.c.names.slots.length;
  let listed = 0; for (let s = 0; s < slots; s++) if (words[s]) for (let i = (words[s] - c.c.at.info) / 4 + 1; words[i]; i++) listed++;
  console.log(`| ${name} | ${a.w.length} | ${b.w.length} | ${c.w.length} | ${old} | ${sum.program} | ${sum.collector} | ${sum['errors, goals']} | ${info} | ${listed} for ${slots} slots |`);
}
