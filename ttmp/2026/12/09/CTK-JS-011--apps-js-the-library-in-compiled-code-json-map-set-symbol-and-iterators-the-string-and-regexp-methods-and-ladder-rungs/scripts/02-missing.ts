// 02-missing.ts — which of the built-ins a census (01-builtin-census.cjs) lists apps/js's built-in table lacks.
//
//   node --conditions=ctk-source 02-missing.ts <census.json>…     (from apps/js, or with the repository's node_modules)
//
// The table is apps/js/src/builtins.ts's BUILTIN_OBJECTS; its object names map to the census's labels (GlobalObject
// globalThis, XConstructor X, XPrototype X.prototype, MathObject Math, Console console, the iterator prototypes
// %…%). Prints, per census, the labels the program uses that the table does not have, with their counts.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { BUILTIN_OBJECTS } from '../../../../../../apps/js/src/builtins.ts';

const label = (name: string): string => {
  if (name === 'GlobalObject') return 'globalThis';
  if (name === 'MathObject') return 'Math';
  if (name === 'Console') return 'console';
  if (name === 'JSONObject') return 'JSON';
  if (name === 'ReflectObject') return 'Reflect';
  if (/^(Array|String|Map|Set|RegExpString)IteratorPrototype$/.test(name)) return `%${name}%`;
  if (name === 'IteratorPrototype') return '%IteratorPrototype%';
  if (name.endsWith('Constructor')) return name.slice(0, -'Constructor'.length);
  if (name.endsWith('Prototype')) return `${name.slice(0, -'Prototype'.length)}.prototype`;
  return name;
};
const have = new Set<string>();
for (const o of BUILTIN_OBJECTS) for (const p of o.props) have.add(`${label(o.name)}.${p.key.startsWith('@@') ? `[Symbol.${p.key.slice(2)}]` : p.key}`);

for (const file of process.argv.slice(2)) {
  const census = JSON.parse(readFileSync(file, 'utf8')) as { calls: Record<string, number> };
  const missing = Object.entries(census.calls).filter(([k]) => !have.has(k));
  console.log(`${basename(file, '.json')}: ${missing.length ? missing.map(([k, n]) => `${k} ${n}`).join(', ') : 'nothing missing'}`);
}
