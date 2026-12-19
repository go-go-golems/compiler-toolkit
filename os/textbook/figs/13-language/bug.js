// Figure 13.4 — snoop reads index −1024 of its 4-element array, three ways, from traced runs of lib/os7.js: OS-7 with
// the correct compiler (the bounds check stops it), OS-7 with the signed-comparison bug (the load lands in vault's
// region and reads its secret, red), and an instance per process in its default build without bounds checks (the same address, in snoop's own memory).
const S = require('../_svg.js');
const O = require('book:lib/os7');
const P = require('book:lib/programs-13');
function runs() {
  return [['OS-7, correct compiler', { arrangement: 'one' }], ['OS-7, signed-comparison bug', { arrangement: 'one', bug: 'signed' }], ['an instance per process, no bounds checks (its default)', { arrangement: 'many' }]].map(([title, opts]) => {
    const k = new O.Monolingual(P.snoop, opts), r = k.run(undefined, { trace: true });
    const load = k.events.filter((e) => e.proc === 'snoop' && e.mem && e.mem.kind === 'load').pop();
    return { title, opts, r, load, trap: k.events.find((e) => e.trap) };
  });
}
module.exports = () => {
  const rs = runs(), MX = (a) => 120 + (a / 20480) * 520;
  let b = S.text(16, 18, 'snoop: print(a[0 − 1024])', 'lbl mut');
  rs.forEach((x, i) => {
    const y = 40 + i * 74, own = x.opts.arrangement === 'many';
    b += S.text(16, y + 4, x.title, 'b');
    const segs = own ? [['queues', 0, 8192, 'f-fill2'], ['(vault is not here)', 8192, 12288, 'f-paper'], ['snoop', 12288, 16384, 'f-fill']] : [['queues', 0, 8192, 'f-fill2'], ['vault', 8192, 12288, 'f-fill'], ['snoop', 12288, 16384, 'f-fill']];
    for (const [n, lo, hi, cls] of segs) b += S.rect(MX(lo), y + 12, MX(hi) - MX(lo), 22, cls) + S.text((MX(lo) + MX(hi)) / 2, y + 27, n, n === 'vault' ? 'b' : 'mut', 'middle', 'font-size="9.5"');
    b += S.text(MX(0), y + 48, '0', 'mut', 'middle', 'font-size="9.5"') + S.text(MX(8192), y + 48, '8192', 'mut', 'middle', 'font-size="9.5"') + S.text(MX(12288), y + 48, '12288', 'mut', 'middle', 'font-size="9.5"');
    if (x.load) { const ax = MX(x.load.mem.at), hot = !own; b += S.path(`M${S.r(MX(12288) + 10)},${y + 12} C${S.r(MX(12288) - 30)},${y - 6} ${S.r(ax + 30)},${y - 6} ${S.r(ax + 2)},${y + 10}`, hot ? 'acc' : 'ink', 1.4, `fill="none" marker-end="url(#${hot ? 'ara' : 'ar'})"`); }
    const say = x.trap ? `the check fails: ${x.trap.trap}; nothing printed` : `load at ${x.load.mem.at}: prints ${x.r.output.trim()}`;
    b += S.text(664, y + 4, say, x.trap ? '' : own ? 'mut' : 'acc', 'end');
  });
  return S.svg(680, 40 + rs.length * 74, b);
};
module.exports.runs = runs;
if (require.main === module) process.stdout.write(module.exports());
