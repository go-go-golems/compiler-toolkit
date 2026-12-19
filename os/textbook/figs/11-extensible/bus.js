// Figure 11.4 — where the filter runs, as two sequence diagrams of the same two messages of the OS-4 run: cat nothing's
// get request (message 2) and the file server's error reply (message 7). Left: the watcher filters (every message is
// copied to it). Right: the kernel runs the filter and copies only what it accepts. The totals for the whole run are
// OS-4's own counters, from lib/filter11.js bus().
const S = require('../_svg.js');
const F = require('book:lib/filter11');
const FILTER = 'to == files && op == error';
module.exports = () => {
  const f = F.parse(FILTER), base = F.bus({ mode: 'record' }), user = F.bus({ mode: 'user', f }), kern = F.bus({ mode: 'kernel', f });
  const v = base.views, msgs = [2, 7].map((i) => ({ i, view: v[i], bytes: v[i].len + 4, tap: 16 + v[i].len, ok: F.reference(f, v[i]) }));
  const panel = (x0, title, inKernel, run) => {
    const lanes = ['cat nothing', 'kernel', 'files', 'watcher'], LX = (j) => x0 + 30 + j * 84, top = 44;
    let b = S.text(x0, 18, title, 'lbl mut');
    lanes.forEach((n, j) => { b += S.text(LX(j), top - 8, n, j === 1 ? 'b' : '', 'middle') + S.line(LX(j), top, LX(j), top + 206, j === 1 ? 'ink' : 'hair', j === 1 ? 1.2 : 1); });
    let y = top + 20;
    const arrow = (a, c, text, cls = 'ink') => { b += S.arrow(LX(a), y, LX(c), y, cls, 1.2) + S.text((LX(a) + LX(c)) / 2, y - 4, text, cls === 'ink' ? '' : cls.split(' ')[0], 'middle'); y += 24; };
    // message 2: cat nothing → kernel → files
    arrow(0, 1, `get "nothing": ${msgs[0].bytes} B`);
    const box = (j, text, hot) => { b += S.rect(LX(j) - 30, y - 14, 60, 18, hot ? 'f-sel acc' : 'f-fill', hot ? 'stroke-width="1"' : '') + S.text(LX(j), y - 1, text, hot ? 'acc' : '', 'middle'); y += 24; };
    if (inKernel) box(1, 'filter: 0', false);
    else { arrow(1, 3, `copy ${msgs[0].tap} B`, 'mut'); box(3, 'filter: 0', false); }
    arrow(1, 2, `get: ${msgs[0].bytes} B`);
    // message 7: files → kernel → cat nothing, and to the watcher
    arrow(2, 1, `error: ${msgs[1].bytes} B`);
    if (inKernel) box(1, 'filter: 1', true);
    arrow(1, 3, `copy ${msgs[1].tap} B`, 'acc');
    if (!inKernel) box(3, 'filter: 1', true);
    arrow(1, 0, `error: ${msgs[1].bytes} B`);
    const c = run.run.counters, c0 = base.run.counters, mon = run.kernel.procs.find((p) => p.name === 'monitor');
    const yy = top + 226;
    b += S.text(x0, yy, `whole run: ${mon.stats.received} ${mon.stats.received === 1 ? 'copy' : 'copies'} to the watcher, ${mon.stats.bytes} bytes`, inKernel ? 'acc' : '');
    const ds = c.switches - c0.switches;
    b += S.text(x0, yy + 15, `${ds} more ${ds === 1 ? 'switch' : 'switches'}, ${c.crossings - c0.crossings + (run.tap.filter ? run.tap.runs : 0)} more crossings than without a watcher`, 'mut');
    return b;
  };
  let b = panel(16, 'the watcher filters', false, user) + panel(356, 'the kernel filters', true, kern);
  b += S.line(346, 10, 346, 292, 'hair', 1);
  return S.svg(680, 292, b);
};
if (require.main === module) process.stdout.write(module.exports());
