// Figure 4.4 — one linear memory shared by three processes (neighbors, stray, hello) after stray has run, in each mode
// of the pass. Computed from lib/proc4.js's region layout: the bytes stray stored to (recorded from the teaching
// machine's events) and the bytes that hold data when the run ends.
const S = require('../_svg.js');
const P = require('book:lib/programs'), P4 = require('book:lib/programs-04'), { Proc4 } = require('book:lib/proc4');
function run(mode) {
  const stores = new Set(); let strayBase = 0, after = null, nstores = 0;
  const k = new Proc4({ programs: { ...P4, hello: P.hello }, layout: 'region', sfi: mode, onStep: (p, e) => {
    if (p.name === 'stray') { strayBase = p.base; if (e.mem && e.mem.kind === 'store') { nstores++; for (let i = 0; i < e.mem.width; i++) stores.add(e.mem.at + i); } }
    if (p.name === 'hello' && !after) after = k.shared.slice(0, 816);   // hello's region as stray left it
  } });
  const r = k.run('neighbors');
  return { r, stores, nstores, strayBase, mem: after || k.shared.slice(0, 816), stride: k.stride, region: k.region };
}
module.exports = () => {
  let b = '';
  const x0 = 40, W = 612, n = 816, X = (a) => x0 + (a / n) * W, rows = [['base', 'mode base: the base added, nothing confined'], ['check', 'mode check: trap unless the address is at most R − E'], ['mask', 'mode mask: the address and R − 1, then the base added']];
  b += S.text(x0, 16, 'the first 816 bytes of the shared memory, when hello starts', 'lbl mut');
  rows.forEach(([mode, title], i) => {
    const R = run(mode), y = 40 + i * 96, h = 22, own = [R.strayBase, R.strayBase + R.region];
    b += S.text(x0, y - 6, title, 'b');
    b += S.text(x0 + W, y - 6, `output ${JSON.stringify(R.r.output)}`, mode === 'base' ? 'acc' : '', 'end', S.mono);
    // regions and gaps
    for (let s = 0; s < 3; s++) { b += S.rect(X(s * R.stride), y, X(R.region) - X(0), h, 'f-paper'); b += S.rect(X(s * R.stride + R.region), y, X(R.stride) - X(R.region), h, 'f-fill', 'stroke="none"'); }
    // runs of bytes: cleared by stray (grey, red outside its region), data (black)
    const kind = (a) => (R.stores.has(a) ? (a >= own[0] && a < own[1] ? 'own' : 'out') : R.mem[a] ? 'data' : '');
    for (let a = 0; a < n;) { const k = kind(a); let e = a; while (e < n && kind(e) === k) e++;
      if (k === 'own') b += S.rect(X(a), y + 2, X(e) - X(a), h - 4, 'f-fill2', 'stroke="none"');
      if (k === 'out') b += S.rect(X(a), y + 2, X(e) - X(a), h - 4, 'f-acc', 'stroke="none"');
      if (k === 'data') b += S.rect(X(a), y + 5, Math.max(1, X(e) - X(a)), h - 10, 'f-ink', 'stroke="none"');
      a = e; }
    const names = ['neighbors', 'stray', 'hello'];
    for (let s = 0; s < 3; s++) b += S.text(X(s * R.stride) + 2, y + h + 14, `${names[s]} ${s * R.stride}–${s * R.stride + R.region - 1}`, 'mut', 'start', 'font-size="10"');
    const st = R.r.table.find((p) => p.name === 'stray');
    b += S.text(x0, y + h + 30, `stray made ${R.nstores} stores to ${R.stores.size} different bytes, ${R.stores.size - [...R.stores].filter((a) => a >= own[0] && a < own[1]).length} of them outside its region, and ${st.reason ? 'trapped' : 'ended with status ' + st.status}`, mode === 'base' ? 'acc' : 'mut', 'start', 'font-size="10"');
  });
  const yl = 40 + 3 * 96 - 18;
  b += S.rect(x0, yl, 10, 10, 'f-ink', 'stroke="none"') + S.text(x0 + 14, yl + 9, 'data', 'mut');
  b += S.rect(x0 + 60, yl, 10, 10, 'f-fill2', 'stroke="none"') + S.text(x0 + 74, yl + 9, 'cleared by stray, inside its region', 'mut');
  b += S.rect(x0 + 270, yl, 10, 10, 'f-acc', 'stroke="none"') + S.text(x0 + 284, yl + 9, 'cleared by stray, outside its region', 'acc');
  b += S.rect(x0 + 490, yl, 10, 10, 'f-fill', 'stroke="none"') + S.text(x0 + 504, yl + 9, '16-byte gap', 'mut');
  return S.svg(680, yl + 18, b);
};
module.exports.run = run;
if (require.main === module) process.stdout.write(module.exports());
