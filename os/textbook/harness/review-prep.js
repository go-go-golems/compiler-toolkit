// harness/review-prep.js — render what a newcomer reviewer needs for some chapters: figure PNGs (harness/_figs) and,
// for every "lab:sketch" link, the sketch at the link's parameters (harness/_sketches/<slug>/). Prints the file lists.
//   node harness/review-prep.js 21-edge 22-verification …
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const B = path.join(__dirname, '..');
for (const slug of process.argv.slice(2)) {
  const md = fs.readFileSync(path.join(B, 'chapters', slug + '.md'), 'utf8');
  execFileSync('node', ['harness/check.js', `chapters/${slug}.md`, '--figs'], { cwd: B, stdio: 'ignore' });
  const figs = fs.readdirSync(path.join(B, 'harness/_figs')).filter((f) => f.startsWith(slug + '-')).sort();
  const out = path.join('harness/_sketches', slug); fs.rmSync(path.join(B, out), { recursive: true, force: true });
  const made = [];
  for (const m of md.matchAll(/lab:sketch\?([^)\s]+)/g)) {
    const q = new URLSearchParams(m[1]); const id = q.get('id'); q.delete('id');
    const args = [`sketches/${id}.js`, '--out', out];
    let step = null;
    for (const [k, v] of q) { if (k === 'step') step = v; else args.push('--param', `${k}=${v}`); }
    if (step !== null) args.push('--steps', String(step));
    try { const r = execFileSync('node', ['harness/run.js', ...args], { cwd: B, encoding: 'utf8' }); made.push(...r.trim().split('\n').map((l) => l.split(/\s+/)[0])); }
    catch (e) { made.push(`FAILED ${id}: ${String(e.stderr || e.message).split('\n')[0]}`); }
  }
  console.log(`${slug}\n  figures: ${figs.join(', ')}\n  sketch frames in ${out}/: ${[...new Set(made)].join(', ')}`);
}
