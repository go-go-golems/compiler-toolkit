// Figure 13.1 — the two arrangements of the pipeline system (lib/programs-13.js, n = 20), drawn from lib/os7.js:
// left, OS-7: one module and one linear memory, with the kernel's queues and each process's region in it, and send
// and recv as calls inside the module; right, an instance per process (OS-1's isolation with OS-4's messages): one instance and one memory per process, the
// queues in the host, and every send and recv a crossing (red). Counts from a run of each.
const S = require('../_svg.js');
const O = require('book:lib/os7');
const P = require('book:lib/programs-13');
module.exports = () => {
  const one = new O.Monolingual(P.pipeline(20)).run(), many = new O.Monolingual(P.pipeline(20), { arrangement: 'many' }).run();
  let b = S.text(16, 18, 'OS-7: one module, one memory', 'lbl mut') + S.text(356, 18, 'an instance per process', 'lbl mut');
  // left: the module's code and its memory
  b += S.rect(16, 30, 316, 92, 'f-paper') + S.text(24, 46, 'one module', 'b');
  const fns = [['p_gen', 'gen'], ['k_send, k_recv', 'kernel'], ['p_sum', 'sum'], ['print', 'library']];
  fns.forEach(([f, who], i) => { const x = 24 + i * 76; b += S.rect(x, 54, 70, 30, who === 'kernel' ? 'f-fill2' : 'f-fill') + S.text(x + 35, 68, f, '', 'middle', S.mono + ' font-size="9.5"') + S.text(x + 35, 80, who, 'mut', 'middle', 'font-size="9.5"'); });
  b += S.arrow(64, 96, 126, 96, 'ink', 1.2) + S.text(95, 112, 'send: a call', 'mut', 'middle') + S.arrow(146, 96, 206, 96, 'ink', 1.2) + S.text(176, 112, '', 'mut', 'middle') + S.text(206, 112, 'recv: a call', 'mut', 'middle');
  const mem = [['queues', 0, O.KERNEL, 'f-fill2'], ['gen', O.regionOf(0), O.regionOf(1), 'f-fill'], ['sum', O.regionOf(1), O.regionOf(2), 'f-fill'], ['unused', O.regionOf(2), 65536, 'f-paper']];
  const MX = (a) => 16 + (a / 65536) * 316;
  b += S.text(16, 142, 'its linear memory, 0 … 65,535', 'mut');
  for (const [n, lo, hi, cls] of mem) b += S.rect(MX(lo), 150, MX(hi) - MX(lo), 26, cls) + S.text((MX(lo) + MX(hi)) / 2, 167, n, '', 'middle', 'font-size="9.5"');
  b += S.text(16, 194, `${one.counters.crossings} crossings: two calls of a process,`, '') + S.text(16, 208, 'five of putc; messages cross nothing', 'mut');
  b += S.text(16, 226, `${one.counters.steps.toLocaleString('en-US')} steps, every array access checked`, '');
  // right: two instances and the host kernel
  for (const [i, n] of [[0, 'gen'], [1, 'sum']]) {
    const x = 356 + i * 162;
    b += S.rect(x, 30, 150, 76, 'f-paper') + S.text(x + 8, 46, `instance: ${n}`, 'b') + S.rect(x + 8, 54, 134, 18, 'f-fill') + S.text(x + 75, 67, `p_${n}, print`, '', 'middle', S.mono + ' font-size="9.5"');
    b += S.rect(x + 8, 78, 134, 20, 'f-paper') + S.rect(x + 8 + (O.regionOf(i) / 65536) * 134, 78, (4096 / 65536) * 134, 20, 'f-fill') + S.text(x + 138, 92, 'its own memory', 'mut', 'end', 'font-size="9.5"');
  }
  b += S.rect(356, 150, 312, 30, 'f-fill2') + S.text(512, 169, 'host kernel: the queues, in JavaScript', '', 'middle');
  b += S.arrow(431, 106, 431, 150, 'acc', 1.4) + S.text(437, 132, 'send', 'acc') + S.arrow(593, 150, 593, 106, 'acc', 1.4) + S.text(599, 132, 'recv', 'acc');
  b += S.text(356, 194, `${many.counters.crossings} crossings: the same seven, and 40`, '') + S.text(356, 208, 'for the 20 sends and 20 receives', 'acc');
  b += S.text(356, 226, `${many.counters.steps.toLocaleString('en-US')} steps, no array access checked`, '');
  b += S.line(344, 10, 344, 232, 'hair', 1);
  return S.svg(680, 236, b);
};
if (require.main === module) process.stdout.write(module.exports());
