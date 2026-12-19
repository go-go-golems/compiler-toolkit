// Figure 18.4 — tally's ten ticks across two engines and two nodes: three on the browser's engine on alpha, three on
// the teaching machine on beta, the rest on the browser's engine on alpha again; the two moves fall between ticks.
const S = require('../_svg.js');
const F = require('./_lib.js');
const O = require('book:lib/os9b'), P = require('book:lib/programs-18');
function hops() {
  const w = O.world(), ticks = [], moves = [];
  let p = w.alpha.spawn(P.tally(), { engine: 'native' });
  const tick = () => { const s0 = p.engine === 'machine' ? p.machine.counters.steps : null; const more = w.tick(p); ticks.push({ node: p.node, engine: p.engine, steps: p.engine === 'machine' ? p.machine.counters.steps - s0 : null, more }); return more; };
  for (let i = 0; i < 3; i++) tick();
  let r = w.migrate(p, 'beta', { engine: 'machine' }); moves.push({ after: ticks.length, r }); p = r.proc;
  for (let i = 0; i < 3; i++) tick();
  r = w.migrate(p, 'alpha', { engine: 'native' }); moves.push({ after: ticks.length, r }); p = r.proc;
  while (tick());
  return { w, ticks, moves, out: w.alpha.text() };
}
module.exports = () => {
  const { ticks, moves, out } = hops();
  const X0 = 90, cw = 56, row = { alpha: 40, beta: 110 };
  let b = '';
  for (const [n, y] of Object.entries(row)) b += S.text(16, y + 22, n, 'b') + S.line(X0, y + 36, X0 + ticks.length * cw, y + 36, 'hair', 1);
  ticks.forEach((t, i) => {
    const x = X0 + i * cw, y = row[t.node];
    b += S.rect(x + 2, y, cw - 4, 34, t.engine === 'native' ? 'f-fill2' : 'f-paper');
    b += S.text(x + cw / 2, y + 14, `tick ${i + 1}`, '', 'middle', 'font-size="10"');
    b += S.text(x + cw / 2, y + 28, t.engine === 'native' ? 'host engine' : `${t.steps} steps`, 'mut', 'middle', 'font-size="9"');
  });
  moves.forEach(({ after, r }) => {
    const x = X0 + after * cw, down = r.proc.node === 'beta';
    b += S.line(x, row.alpha - 6, x, row.beta + 42, 'acc', 2);
    b += S.text(x, down ? row.beta + 58 : row.beta + 58, `${r.parts.code ? F.fmt(r.parts.code) + ' B of code, ' : 'no code, '}${r.parts.state} B of state`, 'acc', 'middle', 'font-size="10"');
    b += S.text(x, row.beta + 72, `${F.fmt(r.bytes)} bytes, ${F.fmt(r.time)} µs`, 'acc', 'middle', 'font-size="10"');
  });
  b += S.text(X0, 20, 'grey: the browser\'s engine; white: the teaching machine; red: a move, between two ticks', 'mut', 'start', 'font-size="10"');
  b += S.text(X0 + ticks.length * cw, row.beta + 100, `output on alpha: ${JSON.stringify(out)}`, '', 'end', S.mono + ' font-size="10"');
  return S.svg(680, row.beta + 110, b);
};
module.exports.hops = hops;
if (require.main === module) process.stdout.write(module.exports());
