// 03-access-counts.mjs OUT_DIR — how many property accesses one unit of work of each kernel executes, by kind, from two
// training profiles of the kernel at two sizes (ign interpreter: per-slot counts; the difference divided by the
// difference of the sizes leaves out the setup). The kinds are those CTK-JS-018's design splits differently:
// monomorphic and polymorphic own-field loads, loads found on a prototype (a constant method or not), loads of an
// absent property, stores of an existing field, stores that add one (a transition), keyed loads and stores, and calls
// (with their targets). Also each map path's in-object question: the receivers' roots and how many keys they have.
//   node 03-access-counts.mjs OUT_DIR      (run from the repository root; makes OUT_DIR/<k>-<n>.prof.json)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const js = `${process.cwd()}/apps/js`;
const kernels = { sched: [2000, 4000], props: [2000, 4000], nbody: [200, 400], closures: [2000, 4000] };
const prof = (k, n) => {
  const file = `${out}/${k}-${n}.js`, p = `${out}/${k}-${n}.prof.json`;
  if (!existsSync(p)) {
    writeFileSync(file, `const N = ${n};\n${readFileSync(`${js}/bench/${k}.js`, 'utf8')}`);
    execFileSync('node', ['--conditions=ctk-source', '--stack-size=4000', 'src/cli.ts', 'profile', file, '-o', p], { cwd: js, stdio: 'ignore' });
  }
  return JSON.parse(readFileSync(p, 'utf8'));
};
const lines = [];
const say = s => { lines.push(s); console.log(s); };
for (const [k, [n1, n2]] of Object.entries(kernels)) {
  const a = prof(k, n1), b = prof(k, n2);
  const per = (fk, slot) => ((b.functions[fk]?.slots[slot]?.count ?? 0) - (a.functions[fk]?.slots[slot]?.count ?? 0)) / (n2 - n1);
  const cat = new Map();
  const add = (c, x) => cat.set(c, (cat.get(c) ?? 0) + x);
  const sites = [];
  for (const [fk, f] of Object.entries(b.functions)) for (const [slot, s] of Object.entries(f.slots)) {
    const u = per(fk, slot);
    if (u <= 0) continue;
    const maps = (s.receivers ?? []).filter(r => r.map !== undefined).length;
    const poly = s.megamorphic ? 'megamorphic' : maps > 1 ? `poly${maps}` : 'mono';
    let c = null;
    if (s.kind === 'load') {
      const hs = s.holders ?? [];
      c = hs.includes('absent') ? 'load absent' : hs.some(h => h !== 'own') ? `load prototype${s.constant ? ' constant' : ''}` : 'load own';
      c += ` ${poly}`;
    } else if (s.kind === 'store' || s.kind === 'define') c = `${s.kind} ${poly}`;
    else if (s.kind === 'keyed-load' || s.kind === 'keyed-store') c = `${s.kind}${s.outOfBounds ? ' out-of-bounds' : ''}${s.hole ? ' hole' : ''}`;
    else if (s.kind === 'call' || s.kind === 'construct') c = `${s.kind} ${s.megamorphic ? 'megamorphic' : `${(s.targets ?? []).length} target(s)`}`;
    else if (s.kind === 'global-load') c = 'global-load';
    if (!c) continue;
    add(c, u);
    sites.push(`  ${u.toFixed(2).padStart(6)}  ${fk.split('#')[0]} slot ${slot} ${s.kind} ${s.key ?? ''} ${poly} ${(s.receivers ?? []).map(r => r.map ?? r.primitive).join(',')} ${s.holders ? `holders ${s.holders.join(',')}` : ''}${s.constant ? ' constant' : ''}${s.results ? ` results ${s.results.join(',')}` : ''}${s.operands ? ` operands ${s.operands.join(',')}` : ''}`);
  }
  const total = [...cat].filter(([c]) => /^(load|store|define)/.test(c)).reduce((x, [, u]) => x + u, 0);
  say(`## ${k}: per unit (profiles at N = ${n1} and ${n2}), named accesses ${total.toFixed(2)}`);
  for (const [c, u] of [...cat].sort((x, y) => y[1] - x[1])) say(`  ${u.toFixed(2).padStart(6)}  ${c}`);
  say(`  sites:`);
  for (const l of sites.sort((x, y) => parseFloat(y) - parseFloat(x))) say(l);
  say(`  maps:`);
  for (const [id, m] of Object.entries(b.maps)) say(`    ${id}: ${m.root} [${m.transitions.map(([key, at]) => (at ? `${key}:${at}` : key)).join(', ')}] ${m.elements}`);
}
writeFileSync(`${process.argv[3] ?? `${out}/access-counts.txt`}`, lines.join('\n') + '\n');
