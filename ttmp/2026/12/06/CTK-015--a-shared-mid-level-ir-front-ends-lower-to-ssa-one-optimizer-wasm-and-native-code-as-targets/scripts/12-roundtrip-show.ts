// 12-roundtrip-show.ts — one function of a module before and after the round trip (Wasm → mid → Wasm), as indented
// instructions: how the structurizer wrote what the original had (loops, back edges, copies, tees).
//
//   node --conditions=ctk-source --stack-size=4000 12-roundtrip-show.ts MODULE.wasm EXPORT|NAME|INDEX
//
// Read-only. Module files are data.

import { readFileSync } from 'node:fs';
import { decode, instrText, roundTrip } from '@go-go-golems/ctk-wasm';
import { WASM2 } from '@go-go-golems/ctk-mid';

const [file, name] = process.argv.slice(2);
if (!file || name === undefined) {
  process.stderr.write('usage: 12-roundtrip-show.ts MODULE.wasm EXPORT|NAME|INDEX\n');
  process.exit(2);
}
const bytes = new Uint8Array(readFileSync(file));
const show = (b: Uint8Array, tag: string) => {
  const m = decode(b, { features: WASM2 });
  const imports = m.imports.filter(i => i.desc.kind === 'func').length;
  // an export's name, a function's name in the name section, or an index
  const ex = m.exports.find(e => e.name === name && e.kind === 'func');
  const named = [...m.names].find(([, n]) => n === name);
  const c = m.codes[(ex ? ex.index : named ? named[0] : Number(name)) - imports];
  console.log(`== ${tag} ${name}: ${c.locals.length} locals, ${c.body.length} instructions`);
  let d = 0;
  for (const i of c.body) {
    if (i.op === 'end' || i.op === 'else') d--;
    console.log('  '.repeat(Math.max(0, d)) + instrText(i));
    if (['block', 'loop', 'if', 'else'].includes(i.op)) d++;
  }
};
show(bytes, 'original');
show(roundTrip(bytes, WASM2).bytes, 'round trip');
