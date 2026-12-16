// Figure 18.1 — wc and tally as OS-9b names their code: skeleton and function bodies, each with its SHA-256 and size,
// from lib/os9b.js's splitModule; and what migrating each to a node that has nothing, then the other, sends.
const S = require('../_svg.js');
const F = require('./_lib.js');
const O = require('book:lib/os9b'), P = require('book:lib/programs-18'), { wat } = require('book:lib/wat');
module.exports = () => {
  const mods = [['wc', wat(P.wc())], ['tally', wat(P.tally())]].map(([name, code]) => ({ name, code, sp: O.splitModule(code) }));
  const fname = (m, f) => { const e = m.sp.mod.exports.find((x) => x.kind === 'func' && x.index === f.index); return e ? (e.name === '_start' ? '_start' : e.name) : '$num'; };
  const shared = new Set(mods[0].sp.funcs.map((f) => f.hash).filter((h) => mods[1].sp.funcs.some((g) => g.hash === h)));
  let b = ''; const X = [40, 380], W = 260, pos = {};
  mods.forEach((m, k) => {
    const x = X[k]; b += S.text(x, 18, `${m.name}: a module of ${m.code.length} bytes`, 'b');
    const parts = [{ label: 'skeleton: the module without its code section', hash: m.sp.skeletonHash, size: m.sp.skeleton.length }, ...m.sp.funcs.map((f) => ({ label: `function ${fname(m, f)}`, hash: f.hash, size: f.body.length }))];
    parts.forEach((p, i) => {
      const y = 32 + i * 56, hot = shared.has(p.hash);
      b += S.rect(x, y, W, 44, hot ? 'f-sel acc' : 'f-fill', hot ? 'stroke-width="1.2"' : '');
      b += S.text(x + 10, y + 17, p.label, hot ? 'acc' : '', 'start', 'font-size="10"');
      b += S.text(x + 10, y + 34, `sha256 ${p.hash.slice(0, 8)}…`, hot ? 'acc' : 'mut', 'start', S.mono + ' font-size="10"');
      b += S.text(x + W - 10, y + 34, `${p.size} bytes`, hot ? 'acc' : 'mut', 'end', 'font-size="10"');
      if (hot) pos[k] = y + 22;
    });
  });
  if (pos[0] !== undefined) b += S.line(X[0] + W, pos[0], X[1], pos[1], 'acc', 1.4) + S.text((X[0] + W + X[1]) / 2, Math.min(pos[0], pos[1]) - 6, 'same hash', 'acc', 'middle', 'font-size="10"');
  // what a node with nothing receives for wc, and then for tally
  const w = O.world(); const p = w.alpha.spawn(P.wc()); w.runTo(p, 1000); const r1 = w.migrate(p, 'beta');
  const q = w.alpha.spawn(P.tally()); for (let i = 0; i < 3; i++) w.tick(q); const r2 = w.migrate(q, 'beta');
  const y = 32 + 3 * 56 + 18;
  b += S.text(40, y, `wc to an empty beta: ${r1.missing} of ${r1.hashes} parts sent, ${F.fmt(r1.parts.code)} bytes of code`, '', 'start', 'font-size="10"');
  b += S.text(380, y, `then tally to beta: ${r2.missing} of ${r2.hashes} parts sent, ${F.fmt(r2.parts.code)} bytes of code`, 'acc', 'start', 'font-size="10"');
  return S.svg(680, y + 12, b);
};
if (require.main === module) process.stdout.write(module.exports());
