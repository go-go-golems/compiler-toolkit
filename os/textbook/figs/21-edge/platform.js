// Figure 21.4 — the structure of OS-12 (lib/os12.js): who calls whom when a request arrives.
const S = require('../_svg.js');
module.exports = () => {
  let b = '';
  const box = (x, y, w, h, title, sub, cls = 'f-paper') => S.rect(x, y, w, h, cls) + S.text(x + w / 2, y + (sub ? 18 : h / 2 + 4), title, 'b', 'middle') + (sub ? S.text(x + w / 2, y + 33, sub, 'mut', 'middle') : '');
  // tenants and requests
  b += S.text(16, 22, 'tenants', 'lbl mut');
  ['ada', 'bob', 'eve'].forEach((t, i) => { b += box(16, 32 + i * 40, 70, 30, t); });
  b += S.text(16, 168, 'requests arrive', 'mut') + S.text(16, 182, 'over time', 'mut');
  // the runtime process
  b += S.rect(128, 12, 536, 300, 'f-fill', 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="4 3"');
  b += S.text(140, 30, 'one process: OS-12 on the teaching machine', 'lbl mut');
  [0, 1, 2].forEach((i) => { b += S.arrow(86, 47 + i * 40, 139, 47 + i * 40, 'ink', 1); });
  b += box(140, 42, 120, 120, 'admission', 'control', 'f-paper');
  b += S.text(200, 98, 'reserve the cap', 'mut', 'middle') + S.text(200, 112, 'from the budget', 'mut', 'middle') + S.text(200, 132, 'or reject', 'acc', 'middle');
  b += S.arrow(200, 162, 200, 196, 'acc', 1.4) + S.text(208, 186, 'rejected', 'acc');
  b += S.arrow(260, 80, 296, 80, 'ink', 1.2);
  b += box(296, 50, 92, 60, 'queue', 'admitted, waiting');
  b += S.arrow(388, 80, 424, 80, 'ink', 1.2);
  b += box(424, 42, 104, 76, 'dispatcher', 'idle instance, or');
  b += S.text(476, 90, 'a new one: cold', 'mut', 'middle') + S.text(476, 104, 'or from snapshot', 'mut', 'middle');
  // instance pool
  b += S.rect(140, 214, 512, 86, 'f-paper');
  b += S.text(152, 232, 'instance pool (at most 6)', 'lbl mut');
  const inst = [['ada #3', 'busy'], ['ada #4', 'busy'], ['eve #5', 'busy'], ['bob #2', 'idle'], ['ada #1', 'idle']];
  inst.forEach(([n, st], i) => { const x = 152 + i * 98; b += S.rect(x, 242, 88, 46, st === 'busy' ? 'f-fill2' : 'f-paper', st === 'idle' ? 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="3 2"' : ''); b += S.text(x + 44, 260, n, 'b', 'middle') + S.text(x + 44, 277, st, 'mut', 'middle'); });
  b += S.arrow(476, 118, 476, 212, 'ink', 1.2);
  b += S.text(484, 140, 'run busy instances', 'mut') + S.text(484, 154, 'round-robin, 1,000', 'mut') + S.text(484, 168, 'steps per quantum', 'mut');
  // deploy side
  b += box(548, 42, 104, 76, 'deploy', 'once per function');
  b += S.text(600, 90, 'decode, validate,', 'mut', 'middle') + S.text(600, 104, 'pre-initialize', 'mut', 'middle');
  b += S.arrow(548, 80, 528, 80, 'ink', 1);
  b += S.text(276, 176, 'a finished instance is reset and kept idle;', 'mut') + S.text(276, 190, 'an idle one is reclaimed after the keep-alive', 'mut');
  return S.svg(680, 322, b);
};
if (require.main === module) process.stdout.write(module.exports());
