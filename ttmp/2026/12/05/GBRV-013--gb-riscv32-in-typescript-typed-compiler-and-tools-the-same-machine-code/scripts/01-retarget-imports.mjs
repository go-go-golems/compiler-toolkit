// 01-retarget-imports.mjs — after `git mv a.js a.ts`, point every import of a.js at a.ts.
//   node 01-retarget-imports.mjs REPO OLD:NEW [OLD:NEW …]     (paths relative to REPO)
// Rewrites the specifiers of `from '…'`, `import('…')` and `import '…'` in compiler/, tests/ and tools/ (.js .mjs .ts)
// that resolve to OLD; prints each change. Comments and other text are left alone.
import fs from 'node:fs';
import path from 'node:path';

const [repo, ...pairs] = process.argv.slice(2);
const map = new Map(pairs.map((p) => p.split(':').map((s) => path.resolve(repo, s))));
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|mjs|ts)$/.test(e.name)) files.push(p);
  }
};
for (const d of ['compiler', 'tests', 'tools']) walk(path.join(repo, d));
let n = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const out = src.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\2/g, (m, pre, q, spec) => {
    const to = map.get(path.resolve(path.dirname(f), spec));
    if (!to) return m;
    let rel = path.relative(path.dirname(f), to);
    if (!rel.startsWith('.')) rel = './' + rel;
    console.log(`${path.relative(repo, f)}: ${spec} -> ${rel}`);
    n++;
    return `${pre}${q}${rel}${q}`;
  });
  if (out !== src) fs.writeFileSync(f, out);
}
console.log(`${n} specifiers changed`);
