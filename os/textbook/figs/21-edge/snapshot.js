// Figure 21.2 — the first 4,096 bytes of ada's linear memory, 64 bytes to a row, on a fresh instance of the original
// module (left) and after init (right). Dark cells are non-zero bytes; the bytes init wrote are red.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine');
const P = require('book:lib/programs-21'), { preinit } = require('book:lib/os12');
function memories() {
  const fresh = new Machine(decode(wat(P.crc)), { os: { getc: () => -1, putc: () => {} } }).memory;
  const pre = preinit(P.crc);
  return { fresh, after: pre.image, segments: pre.segments };
}
module.exports = () => {
  const { fresh, after, segments } = memories(), c = 4, cols = 64, rows = 64;
  let b = '';
  const grid = (mem, x0, y0, title, hot) => {
    let g = S.text(x0, y0 - 10, title, 'lbl mut') + S.rect(x0, y0, cols * c, rows * c, 'f-paper');
    for (let r = 0; r < rows; r++) {
      let k = 0;
      while (k < cols) {
        const a = r * cols + k; if (!mem[a]) { k++; continue; }
        let e = k; while (e < cols && mem[r * cols + e]) e++;
        const red = hot && hot(a);
        g += S.rect(x0 + k * c, y0 + r * c, (e - k) * c, c, red ? 'f-acc' : 'f-ink', 'stroke="none"'); k = e;
      }
      if (r % 16 === 0) g += S.text(x0 - 6, y0 + r * c + 4, (r * cols).toLocaleString('en-US'), 'mut', 'end');
    }
    return g + S.text(x0 - 6, y0 + rows * c, '4,095', 'mut', 'end');
  };
  const y0 = 30;
  b += grid(fresh, 64, y0, 'fresh instance of the original module');
  b += grid(after, 400, y0, 'after init: the pre-initialized state', (a) => a >= 1024 && fresh[a] === 0);
  const ys = y0 + rows * c + 22;
  b += S.text(64, ys, `non-zero bytes: ${fresh.reduce((n, v) => n + (v ? 1 : 0), 0)}`, 'mut');
  b += S.text(400, ys, `data segments: ${segments.map((s) => `${s.bytes.length.toLocaleString('en-US')} bytes at ${s.at.toLocaleString('en-US')}`).join(', ')}`, 'acc');
  b += S.text(400, ys + 16, `${segments.reduce((n, s) => n + s.bytes.length, 0).toLocaleString('en-US')} bytes in all; the rest of the 65,536-byte page is zero`, 'mut');
  return S.svg(680, ys + 26, b);
};
module.exports.memories = memories;
if (require.main === module) process.stdout.write(module.exports());
