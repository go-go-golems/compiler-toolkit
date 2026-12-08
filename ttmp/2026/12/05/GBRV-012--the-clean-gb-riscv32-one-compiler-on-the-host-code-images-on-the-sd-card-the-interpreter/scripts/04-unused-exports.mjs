// 04-unused-exports.mjs — the exports of compiler/ that no module of compiler/, tools/ or tests/ imports
// (GBRV-012 Step 9). Static: reads `export function|const|class|let NAME`, `export { A, B as C }` and every
// `import { ... } from '...'` / `import * as NS` (with NS.NAME uses). Run from the repository root.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';

const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(m?js)$/.test(f)) files.push(p); } };
['compiler', 'tools', 'tests'].forEach(walk);
const exportsOf = new Map(); // file -> Set(name)
for (const f of files.filter((f) => f.startsWith('compiler/'))) {
  const s = readFileSync(f, 'utf8'), names = new Set();
  for (const m of s.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of s.matchAll(/^export\s*\{([^}]*)\}/gm))
    for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
  exportsOf.set(resolve(f), names);
}
const used = new Map([...exportsOf.keys()].map((k) => [k, new Set()]));
for (const f of files) {
  const s = readFileSync(f, 'utf8');
  for (const m of s.matchAll(/import\s+([\s\S]*?)\s+from\s+['"](\.[^'"]+)['"]/g)) {
    const target = resolve(dirname(f), m[2]);
    if (!used.has(target)) continue;
    const spec = m[1];
    const ns = spec.match(/\*\s+as\s+([\w$]+)/);
    if (ns) for (const u of s.matchAll(new RegExp(`\\b${ns[1]}\\.([\\w$]+)`, 'g'))) used.get(target).add(u[1]);
    const named = spec.match(/\{([^}]*)\}/);
    if (named) for (const part of named[1].split(',')) { const n = part.trim().split(/\s+as\s+/)[0]; if (n) used.get(target).add(n); }
  }
  // the same module using its own export (export function f; ... f(...)) is not an import: not counted
}
let total = 0;
for (const [file, names] of exportsOf) {
  const unused = [...names].filter((n) => !used.get(file).has(n));
  if (unused.length) { total += unused.length; console.log(`${relative(process.cwd(), file)}: ${unused.join(', ')}`); }
}
console.log(`${total} exports imported by no module`);
