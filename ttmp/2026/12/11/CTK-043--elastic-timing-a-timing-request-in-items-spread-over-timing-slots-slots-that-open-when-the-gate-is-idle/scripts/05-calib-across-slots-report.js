// 05-calib-across-slots-report.js — CTK-043 calibration C2's table (scripts/04-calib-across-slots.sh): for each cell of
// the probe set, its median on each timing CPU (the median of the medians of the repetitions that ran there) against
// its median over all of them, and the clock of each CPU's rounds. Run on uu:
//   node 05-calib-across-slots-report.js ~/ctk-uu/results/LABEL [C1_DIR]
// With C1_DIR (C1's results, ~/ctk-uu/results/ctk043-c1-group), each cell's median alone on CPU 15 in C1 too.
const fs = require('fs');
const [dir, c1] = process.argv.slice(2);
const med = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const reps = fs.readdirSync(dir).filter(f => /^rep-\d+-(c|js)\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8')));
const cpus = [...new Set(reps.map(r => r.timing.cpu))].sort((a, b) => b - a);
const alone = c1 ? ['c', 'js'].flatMap(s => JSON.parse(fs.readFileSync(`${c1}/${s}-alone.json`, 'utf8')).cells) : [];
const L = [`# CTK-043 C2: one probe set on every timing slot`, '', `${reps.length / 2} repetitions; CPUs ${cpus.join(', ')}`, ''];
L.push(`| cell | all (ms) | ${cpus.map(c => `CPU ${c}`).join(' | ')} |${c1 ? ' C1 alone/all |' : ''}`, `|---|---:|${cpus.map(() => '---:').join('|')}|${c1 ? '---:|' : ''}`);
let worst = 0;
const cells = [...new Set(reps.flatMap(r => r.cells.map(c => `${c.workload}\t${c.build}`)))];
for (const k of cells) {
  const [w, b] = k.split('\t');
  const of = cpu => reps.filter(r => cpu === undefined || r.timing.cpu === cpu).flatMap(r => r.cells.filter(c => c.workload === w && c.build === b).map(c => c.median));
  const all = med(of());
  const per = cpus.map(c => (of(c).length ? med(of(c)) / all : null));
  for (const x of per) if (x !== null) worst = Math.max(worst, Math.abs(x - 1));
  const a = alone.find(c => c.workload === w && c.build === b);
  L.push(`| ${w} ${b} | ${(all / 1e6).toFixed(1)} | ${per.map(x => (x === null ? '' : x.toFixed(3))).join(' | ')} |${c1 ? ` ${a ? (a.median / all).toFixed(3) : ''} |` : ''}`);
}
L.push('', ...cpus.map(c => `- CPU ${c}: clock ${[...new Set(reps.filter(r => r.timing.cpu === c).flatMap(r => r.rounds.map(x => x.clock_mhz)))].sort().join(', ')} MHz`));
L.push('', `largest |CPU / all - 1|: ${(worst * 100).toFixed(1)} %`);
console.log(L.join('\n'));
