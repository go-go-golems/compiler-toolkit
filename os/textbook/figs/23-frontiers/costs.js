// Figure 23.2 — bytes each mechanism moves on the shared workload, on a logarithmic scale: the system call's copy-in,
// the extension's emit (copy-in), the cold start's data segment, the microkernel's messages, and, only when exercised,
// the migration's image and the checkpoint's records. Measured by lib/atlas23.js.
const S = require('../_svg.js');
const A = require('book:lib/atlas23');
function items() {
  const m = (os) => A.measure(os), e = (os) => A.exercise(os);
  const one = (os, what, r, n) => [os, what, { ok: r.ok, bytes: n(r) }];
  return [
    one('OS-1', 'write: copy-in of the buffer', m('OS-1'), (r) => r.bytes),
    one('OS-6', 'emit: copy-in from the scratch area', m('OS-6'), (r) => r.bytes),
    one('OS-12', 'cold start: the data segment copied in', m('OS-12'), (r) => r.extra['bytes instantiated']),
    one('OS-4', 'two messages, copied in and out', m('OS-4'), (r) => r.bytes),
    one('OS-9', 'migration: the image sent', e('OS-9'), (r) => r.moved),
    one('OS-11', 'one checkpoint: the records written', e('OS-11'), (r) => r.moved),
  ].filter(([, , r]) => r.ok);
}
module.exports = () => {
  const I = items(), x0 = 300, w = 340, y0 = 34, rh = 26, X = (v) => x0 + (Math.log10(v) / 4) * w;
  let b = S.text(x0, y0 - 18, 'bytes (logarithmic scale)', 'lbl mut');
  for (const e of [0, 1, 2, 3, 4]) b += S.line(X(10 ** e), y0 - 6, X(10 ** e), y0 + I.length * rh, 'hair', 1) + S.text(X(10 ** e), y0 + I.length * rh + 14, (10 ** e).toLocaleString('en-US'), 'mut', 'middle');
  I.forEach(([os, what, r], i) => {
    const y = y0 + i * rh, big = r.bytes > 100;
    b += S.text(16, y + 15, os, 'b') + S.text(66, y + 15, what, 'mut');
    b += S.rect(x0, y + 4, X(r.bytes) - x0, rh - 9, big ? 'f-acc' : 'f-ink', 'stroke="none"') + S.text(X(r.bytes) + 6, y + 15, r.bytes.toLocaleString('en-US'), big ? 'acc' : '');
  });
  return S.svg(680, y0 + I.length * rh + 24, b);
};
module.exports.items = items;
if (require.main === module) process.stdout.write(module.exports());
