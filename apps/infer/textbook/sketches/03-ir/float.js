// The 32 bits of a floating-point number. Click them.
const D = require('book:lib/draw');
exports.meta = {
  title: 'The 32 bits of a number', chapter: '3', size: [640, 430], still: true,
  about: 'One bit for the sign, eight for the size, and 23 for the digits. Click bits to change them, or take a number from the list. The lower picture shows how far apart neighbouring numbers are.',
  params: { number: { value: '0.1', options: ['0.1', '1', '3.14159265', '0.000241349', '16777216', '100000000', '0.00001', '-6.04', '1e-40'], label: 'number' } },
};
const buf = new DataView(new ArrayBuffer(4)), bitsOf = (v) => { buf.setFloat32(0, v); return buf.getUint32(0); }, valueOf = (b) => { buf.setUint32(0, b >>> 0); return buf.getFloat32(0); };
exports.setup = ({ params }) => ({ bits: bitsOf(+params.number) });
const X = (i) => 20 + i * 18.4 + (i > 0 ? 8 : 0) + (i > 8 ? 8 : 0);          // i = 0 is the sign
exports.draw = (ctx, env) => {
  const { bits } = env.state, v = valueOf(bits), exp = bits >>> 23 & 255, frac = bits & 0x7fffff, bit = (i) => bits >>> (31 - i) & 1, plain = (x) => (Number.isFinite(x) ? (Math.abs(x) >= 1e-4 && Math.abs(x) < 1e12 ? String(x) : x.toExponential(10)) : String(x)); D.clear(ctx, env.w, env.h);
  D.text(ctx, plain(v), 20, 34, { size: 20, bold: true });
  for (let i = 0; i < 32; i++) { const on = bit(i), col = i === 0 ? D.C.mut : i < 9 ? D.C.acc : D.C.ink; D.box(ctx, X(i), 58, 17, 28, on ? col : D.C.paper, col); D.text(ctx, on, X(i) + 8.5, 76, { align: 'center', mono: true, color: on ? D.C.paper : col }); }
  D.text(ctx, 'sign', X(0), 104, { color: D.C.mut }); D.text(ctx, `size: ${exp}`, X(1) + 18, 104, { color: D.C.acc, bold: true }); D.text(ctx, `digits: ${frac.toLocaleString('en')}`, X(9), 104, { bold: true });
  const e = exp ? exp - 127 : -126, special = exp === 255; D.text(ctx, special ? (frac ? 'The largest size with any digits means “not a number”.' : 'The largest size without digits means infinity.') : `${bits >>> 31 ? '−' : ''}${exp ? '1.' : '0.'}${(frac / 8388608).toFixed(7).slice(2)} × 2^${e}`, 20, 134, { mono: !special, size: 13 });
  if (!exp && frac) D.text(ctx, 'below the usual range: the leading 1 is missing', 330, 134, { color: D.C.mut });
  if (!special) {
    const mag = bits & 0x7fffffff, next = valueOf(mag + 1), here = valueOf(mag), before = mag ? valueOf(mag - 1) : 0, gap = next - here; D.rule(ctx, 20, 150, 620, 150, D.C.hair); D.label(ctx, 'its neighbours', 20, 172);
    [[before, 120], [here, 320], [next, 520]].forEach(([x, px], i) => { D.rule(ctx, px, 184, px, 200, i === 1 ? D.C.acc : D.C.ink); D.text(ctx, plain(bits >>> 31 ? -x : x), px, 216, { align: 'center', bold: i === 1, color: i === 1 ? D.C.acc : D.C.ink, size: 10.5 }); }); D.rule(ctx, 60, 192.5, 580, 192.5, D.C.ink);
    D.text(ctx, `The next number is ${gap.toPrecision(3)} away${here ? `, ${(gap / here).toExponential(1)} of the number itself` : ''}.`, 20, 240, { bold: true });
    // spacing against size
    const lo = -8, hi = 10, PX = (l) => 70 + 540 * (l - lo) / (hi - lo), PY = (l) => 388 - 118 * (l + 16) / 20; D.label(ctx, 'distance to the next number', 70, 262);
    for (let l = lo; l <= hi; l += 2) { D.rule(ctx, PX(l), 268, PX(l), 388, D.C.rule); D.text(ctx, D.pow10(l), PX(l), 403, { align: 'center', color: D.C.mut }); } for (let l = -16; l <= 4; l += 5) { D.rule(ctx, 70, PY(l), 610, PY(l), D.C.hair); D.text(ctx, D.pow10(l), 64, PY(l) + 4, { align: 'right', color: D.C.mut }); }
    ctx.strokeStyle = D.C.ink; ctx.lineWidth = 1.5; ctx.beginPath(); for (let k = Math.ceil(lo * 3.3219); k < hi * 3.3219; k++) { const a = Math.max(lo, k / 3.3219), b = Math.min(hi, (k + 1) / 3.3219), g = Math.log10(2 ** (k - 23)); ctx.lineTo(PX(a), PY(g)); ctx.lineTo(PX(b), PY(g)); } ctx.stroke();
    if (here > 1e-8 && here < 1e10) { ctx.fillStyle = D.C.acc; ctx.beginPath(); ctx.arc(PX(Math.log10(here)), PY(Math.log10(gap)), 5, 0, 7); ctx.fill(); } D.text(ctx, 'size of the number', 610, 420, { align: 'right', color: D.C.mut }); D.text(ctx, 'It doubles at every power of two. From 16,777,216 on, whole numbers are missing.', 70, 420);
  }
};
exports.pointer = (env, type) => { if (type !== 'down') return; for (let i = 0; i < 32; i++) if (D.inside(env.mouse, X(i), 56, 18.4, 32)) env.state.bits = (env.state.bits ^ (1 << (31 - i))) >>> 0; };
