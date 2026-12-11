// per results file: label, cpu, workloads, builds, rounds, measured seconds, per-workload seconds (min/median/max)
const fs = require('fs'), path = require('path');
const dir = process.argv[2], since = Date.parse(process.argv[3]);
const rows = [];
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const p = path.join(dir, f);
  if (fs.statSync(p).mtimeMs < since) continue;
  let r; try { r = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { continue; }
  if (!r.cells || !r.rounds) continue;
  const secs = r.rounds.reduce((n, x) => n + x.seconds, 0);
  const k = r.config.calls ? r.config.calls + r.config.warmup : 1;
  const per = {};
  for (const c of r.cells) if (c.unit === 'ns') per[c.workload] = (per[c.workload] ?? 0) + c.samples.reduce((a, b) => a + b, 0) * k / 1e9;
  const v = Object.values(per).sort((a, b) => a - b);
  rows.push([f.replace(/\.json$/, ''), r.timing?.cpu, r.config.workloads.length, r.config.builds.length, r.config.rounds, Math.round(secs), v.length ? v[0].toFixed(1) : '-', v.length ? v[v.length >> 1].toFixed(1) : '-', v.length ? v[v.length - 1].toFixed(1) : '-', Object.entries(per).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([w,s])=>`${w}:${s.toFixed(0)}`).join(' ')].join('\t'));
}
console.log(['label', 'cpu', 'workloads', 'builds', 'rounds', 'measure_s', 'wl_min_s', 'wl_med_s', 'wl_max_s', 'largest'].join('\t'));
console.log(rows.sort().join('\n'));
