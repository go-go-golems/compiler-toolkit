// Figure 3.3 — the whole run of cat under OS-1's POSIX personality, one row per crossing, from a real run on the
// teaching machine: the call and its result, the bytes it copied in or out, the running totals and the descriptor table.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat');
const { OS1 } = require('book:lib/os1');
const P3 = require('book:lib/programs-03');

module.exports = () => {
  const r = new OS1().spawn(wat(P3.cat()), { personality: 'posix' });
  const rows = [{ name: '_start', args: [], result: null, in: null, out: null, crossings: 1, copied: 0, table: ['stdin (console)', 'stdout (console)', 'stderr (console)'], fromKernel: true }, ...r.calls];
  const gx = 40, kx = 330, y0 = 46, rh = 25;
  const C = { inn: 396, out: 446, cross: 504, copied: 566, table: 612 };
  let b = '';
  b += S.text(gx, 18, 'guest: cat', 'lbl mut', 'middle');
  b += S.text(kx, 18, 'kernel: OS-1', 'lbl mut', 'middle');
  b += S.text(C.inn, 18, 'in', 'lbl mut', 'end'); b += S.text(C.out, 18, 'out', 'lbl mut', 'end');
  b += S.text(C.cross, 18, 'crossings', 'lbl mut', 'end'); b += S.text(C.copied, 18, 'copied', 'lbl mut', 'end');
  b += S.text(C.table, 18, 'fds', 'lbl mut');
  b += S.line(gx, 26, gx, y0 + (rows.length - 1) * rh + 8, 'mut', 1) + S.line(kx, 26, kx, y0 + (rows.length - 1) * rh + 8, 'mut', 1);
  rows.forEach((c, k) => {
    const y = y0 + k * rh, open3 = c.table.length > 3 && c.table[3];
    const label = c.fromKernel ? '_start()' : `${c.name}(${c.args.join(', ')}) → ${c.result}`;
    if (c.fromKernel) b += S.arrow(kx - 2, y, gx + 2, y, 'ink', 1);
    else b += S.arrow(gx + 2, y, kx - 2, y, 'ink', 1);
    b += S.text((gx + kx) / 2, y - 5, label, '', 'middle', S.mono + ' font-size="10.5"');
    b += S.text(C.inn, y + 3, c.in ? c.in.bytes.length : '', '', 'end', S.mono);
    b += S.text(C.out, y + 3, c.out ? c.out.bytes.length : '', '', 'end', S.mono);
    b += S.text(C.cross, y + 3, c.crossings, '', 'end', S.mono);
    b += S.text(C.copied, y + 3, c.copied, '', 'end', S.mono);
    for (let i = 0; i < 4; i++) {
      const x = C.table + i * 15, live = i < 3 || open3;
      b += S.rect(x, y - 8, 13, 13, i === 3 && open3 ? 'f-sel acc' : live ? 'f-fill2' : 'f-paper', i === 3 && open3 ? 'stroke-width="1"' : '');
      b += S.text(x + 6.5, y + 2, i, i === 3 && open3 ? 'acc' : live ? '' : 'mut', 'middle', 'font-size="9"');
    }
  });
  const H = y0 + rows.length * rh;
  b += S.text(gx, H + 8, `${r.counters.crossings} crossings, ${r.counters.copied} bytes copied (${r.calls[0].in.bytes.length} of the path, ${r.output.length} out by read, ${r.output.length} in by write), ${r.counters.steps} steps`, 'mut');
  return S.svg(680, H + 18, b);
};
if (require.main === module) process.stdout.write(module.exports());
