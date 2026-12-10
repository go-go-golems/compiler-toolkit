// log-log slope of time against size, per pass, over the functions of at least MIN values
import { readFileSync } from 'node:fs';
const [file, minArg] = process.argv.slice(2);
const MIN = Number(minArg ?? 1000);
const r = JSON.parse(readFileSync(file, 'utf8'));
const fit = pts => {
  const xs = pts.map(p => Math.log(p[0])), ys = pts.map(p => Math.log(Math.max(p[1], 0.01)));
  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) (sxy += (xs[i] - mx) * (ys[i] - my)), (sxx += (xs[i] - mx) ** 2);
  return sxy / sxx;
};
const show = (label, groups) => {
  const rows = [];
  for (const [k, pts] of groups) {
    const big = pts.filter(p => p[0] >= MIN);
    if (big.length < 5) continue;
    const total = pts.reduce((a, p) => a + p[1], 0);
    rows.push([k, big.length, fit(big).toFixed(2), Math.round(total)]);
  }
  rows.sort((a, b) => b[3] - a[3]);
  console.log(`${label}: pass, functions >= ${MIN} values, slope of log(ms) on log(values), total ms (all functions)`);
  for (const x of rows.slice(0, 14)) console.log('  ' + x.join('\t'));
};
const by = list => { const m = new Map(); for (const x of list) { if (!m.has(x.pass)) m.set(x.pass, []); m.get(x.pass).push([x.size, x.self]); } return m; };
show('optimizeMid', by(r.optPerFn));
show('compileMid (toolkit passes)', by(r.backendPerFn));
const m = new Map();
for (const f of r.fns) for (const [k, v] of Object.entries(f)) if (k.startsWith('ra.') || k.startsWith('x64.')) { if (!m.has(k)) m.set(k, []); m.get(k).push([f.values, v]); }
show('allocate+emit steps', m);
