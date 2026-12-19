// Figure 5.4 — the same suspension as Figure 5.1, as Asyncify's instrumented code saved it in the program's own linear
// memory: deep(3) from lib/asyncified-05.js (binaryen's asyncify pass), run on the host's engine, unwound in its
// second getc, and the save area read back. Each frame wrote 8 bytes, innermost first: the call site, then a local.
const S = require('../_svg.js');
const { asyncified, DATA, START, END } = require('book:lib/asyncify-05');
function asyncify() {
  const b = asyncified('deep3'); let ex, k = 0;
  const inst = new WebAssembly.Instance(new WebAssembly.Module(b), { os: { putc() {}, getc: () => {
    if (k++ === 0) return 104;
    const v = new DataView(ex.memory.buffer); v.setInt32(DATA, START, true); v.setInt32(DATA + 4, END, true); ex.asyncify_start_unwind(DATA); return 0; } } });
  ex = inst.exports; ex._start(); ex.asyncify_stop_unwind();
  const v = new DataView(ex.memory.buffer), end = v.getInt32(DATA, true), words = [];
  for (let a = START; a < end; a += 4) words.push(v.getInt32(a, true));
  return { end, words, header: [v.getInt32(DATA, true), v.getInt32(DATA + 4, true)] };
}
module.exports = () => {
  const A = asyncify(), owners = ['$f3', '$f2', '$f1', '_start'], local = ['the pass\'s local for the call\'s result', 'the pass\'s local for the call\'s result', 'the pass\'s local for the call\'s result', '$c, the byte it last wrote'];
  let b = S.text(16, 18, 'linear memory of deep(3) after Asyncify unwound it in getc', 'lbl mut');
  const ax = 16, cw = 70, rh = 24, y0 = 34;
  b += S.text(ax + 70, y0 - 4, 'first word', 'mut', 'middle', 'font-size="10"') + S.text(ax + 70 + cw, y0 - 4, 'second word', 'mut', 'middle', 'font-size="10"');
  const row = (y, addr, w1, w2, cls2, note, who) => {
    b += S.text(ax, y + 16, addr, '', 'start', S.mono);
    b += S.rect(ax + 36, y, cw, rh, cls2 === 'hdr' ? 'f-fill' : 'f-paper') + S.text(ax + 36 + cw / 2, y + 16, w1, '', 'middle', S.mono);
    b += S.rect(ax + 36 + cw, y, cw, rh, cls2 === 'red' ? 'f-sel acc' : cls2 === 'hdr' ? 'f-fill' : 'f-paper', cls2 === 'red' ? 'stroke-width="1"' : '') + S.text(ax + 36 + cw * 1.5, y + 16, w2, cls2 === 'red' ? 'acc' : '', 'middle', S.mono);
    if (who) b += S.text(ax + 36 + 2 * cw + 12, y + 11, who, 'b', 'start', S.mono + ' font-size="10"');
    b += S.text(ax + 36 + 2 * cw + 12, y + (who ? 23 : 16), note, 'mut', 'start', 'font-size="10"');
  };
  row(y0, DATA, A.header[0], A.header[1], 'hdr', `header: the saved data ends at ${A.header[0]}; the save area ends at ${A.header[1]}`);
  for (let i = 0; i < A.words.length / 2; i++)
    row(y0 + 34 + i * 34, START + 8 * i, A.words[2 * i], A.words[2 * i + 1], A.words[2 * i + 1] ? 'red' : '', `call site ${A.words[2 * i]} (its only call that can wait); then ${local[i]}`, `saved by ${owners[i]}`);
  const yEnd = y0 + 34 + (A.words.length / 2) * 34;
  b += S.text(ax, yEnd + 8, `${A.end - START} bytes in all, 8 per frame; written innermost first while unwinding, read back in reverse while rewinding`, 'mut');
  return S.svg(680, yEnd + 20, b);
};
module.exports.asyncify = asyncify;
if (require.main === module) process.stdout.write(module.exports());
