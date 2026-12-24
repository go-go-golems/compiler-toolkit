// A number cut into groups of seven bits. Click a bit to turn it on or off.
const D = require('book:lib/draw'), { varint } = require('book:lib/protobuf');
exports.meta = {
  title: 'Seven bits at a time', chapter: '2', size: [640, 380], still: true,
  about: 'How a protocol buffer stores a whole number. Click the bits, or take one of the numbers from the ONNX file.',
  params: { number: { value: '10013: length of the graph', options: ['8: format version', '58: tag of the graph', '127: the largest single byte', '128: the smallest with two', '300', '10013: length of the graph', '8192: bytes of W1', '2097151: the largest with three', '268435455: the largest with four'], label: 'number' } },
};
const BITS = 28;
exports.setup = ({ params }) => ({ v: parseInt(params.number, 10) });
const pos = (b) => { const g = Math.floor(b / 7), i = b % 7; return [606 - g * 150 - i * 19, 56]; };      // bit 0 is on the right
exports.draw = (ctx, env) => {
  const { v } = env.state; D.clear(ctx, env.w, env.h); D.text(ctx, v.toLocaleString('en'), 20, 32, { size: 20, bold: true }); D.text(ctx, 'as a binary number, in groups of seven', 160, 32, { color: D.C.mut });
  const bytes = []; let m = v; do { bytes.push(m % 128 + (m > 127 ? 128 : 0)); m = Math.floor(m / 128); } while (m); const n = bytes.length;
  for (let b = 0; b < BITS; b++) { const [x, y] = pos(b), on = Math.floor(v / 2 ** b) % 2, used = b < 7 * n; D.box(ctx, x - 17, y, 18, 26, on ? D.C.ink : D.C.paper, used ? D.C.ink : D.C.hair); D.text(ctx, on, x - 8, y + 17, { align: 'center', mono: true, color: on ? D.C.paper : used ? D.C.ink : D.C.hair }); }
  for (let g = 0; g < 4; g++) { const [x] = pos(7 * g); const val = Math.floor(v / 128 ** g) % 128, used = g < n; D.text(ctx, used ? `${val}` : '', x - 57, 102, { align: 'center', bold: true }); D.text(ctx, used ? `× ${(128 ** g).toLocaleString('en')}` : '', x - 57, 118, { align: 'center', color: D.C.mut }); }
  bytes.forEach((b, i) => { const X = 20 + 150 * i, more = b > 127, [gx] = pos(7 * i); ctx.strokeStyle = D.C.hair; ctx.beginPath(); ctx.moveTo(gx - 57, 124); ctx.bezierCurveTo(gx - 57, 150, X + 70, 150, X + 70, 178); ctx.stroke();
    for (let q = 7; q >= 0; q--) { const on = b >> q & 1; D.box(ctx, X + (7 - q) * 17, 180, 17, 26, q === 7 ? (more ? D.C.acc : D.C.paper) : on ? D.C.ink : D.C.paper, q === 7 ? D.C.acc : D.C.ink); D.text(ctx, on, X + (7 - q) * 17 + 8.5, 197, { align: 'center', mono: true, color: (q === 7 && more) || (q < 7 && on) ? D.C.paper : q === 7 ? D.C.acc : D.C.ink }); }
    D.text(ctx, b.toString(16).padStart(2, '0'), X, 226, { mono: true, size: 15, bold: true }); D.text(ctx, `${b}`, X + 34, 226, { color: D.C.mut }); D.text(ctx, more ? 'more to come' : 'the last byte', X, 244, { color: more ? D.C.acc : D.C.mut }); });
  ctx.fillStyle = D.C.paper; ctx.fillRect(16, 156, 212, 14); D.label(ctx, 'stored as bytes, lowest group first', 20, 166);
  const back = varint(Uint8Array.from(bytes), 0)[0]; D.text(ctx, bytes.map((b, i) => `${b % 128}${i ? ` · ${(128 ** i).toLocaleString('en')}` : ''}`).join(' + ') + ` = ${back.toLocaleString('en')}`, 20, 284, { mono: true, size: 12.5 });
  D.text(ctx, `${n} byte${n > 1 ? 's' : ''} instead of the 4 that a fixed-size integer takes.`, 20, 310, { bold: true }); D.para(ctx, 'Red: the top bit of each byte, which says whether another byte follows. It costs one bit in eight, and small numbers, which are most of them, take a single byte.', 20, 334, 600);
};
exports.pointer = (env, type) => { if (type !== 'down') return; for (let b = 0; b < BITS; b++) { const [x, y] = pos(b); if (D.inside(env.mouse, x - 17, y, 18, 26)) { const v = env.state.v, on = Math.floor(v / 2 ** b) % 2; env.state.v = v + (on ? -1 : 1) * 2 ** b; } } };
