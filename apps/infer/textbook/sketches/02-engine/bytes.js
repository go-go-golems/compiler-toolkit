// Every field of digits.onnx, one per step: its bytes, how they decode, and where the field sits in the message.
const D = require('book:lib/draw'), N = require('book:lib/digits'), { walk } = require('book:lib/onnx-fields');
exports.meta = {
  title: 'Reading digits.onnx', chapter: '2', size: [640, 430],
  about: 'The file’s 78 fields in the order they are stored. Black is the tag, grey the length, red the value.',
  params: { step: { value: 3, min: -1, max: 77, step: 1, label: 'field (−1 plays)' }, rate: { value: 2, min: 1, max: 10, step: 1, label: 'fields per second' } },
};
const WIRE = { 0: 'a varint', 1: 'eight bytes', 2: 'a length, then that many bytes', 5: 'four bytes' };
exports.setup = () => { const b = N.onnx(); return { b, f: walk(b) }; };
exports.draw = (ctx, env) => {
  const { b, f } = env.state, k = D.stepAt(env, f.length - 1, env.params.rate), g = f[k];
  D.clear(ctx, env.w, env.h);
  const row0 = Math.max(0, Math.floor(g.start / 16) - 3), cw = 23, x0 = 70, y0 = 44, rows = 10;
  D.label(ctx, 'position', 20, 32); D.label(ctx, 'bytes', x0, 32); D.label(ctx, 'as text', x0 + 16 * cw + 14, 32);
  for (let r = 0; r < rows; r++) {
    const a = (row0 + r) * 16; if (a >= b.length) break; const y = y0 + 20 * r; D.text(ctx, a, 58, y + 14, { size: 10, color: D.C.mut, align: 'right' });
    for (let i = 0; i < 16 && a + i < b.length; i++) {
      const p = a + i, x = x0 + cw * i, tag = p >= g.start && p === g.start, len = p > g.start && p < g.body && g.wire !== 0, val = g.wire === 0 ? p > g.start && p < g.end : p >= g.body && p < g.end;
      if (tag) D.box(ctx, x, y, cw, 20, D.C.ink, null); else if (len) D.box(ctx, x, y, cw, 20, D.C.fill2, null); else if (val) D.box(ctx, x, y, cw, 20, D.C.sel, null);
      D.text(ctx, b[p].toString(16).padStart(2, '0'), x + cw / 2, y + 14, { mono: true, size: 11, align: 'center', color: tag ? D.C.paper : val || len ? D.C.ink : D.C.mut });
      D.text(ctx, b[p] >= 32 && b[p] < 127 ? String.fromCharCode(b[p]) : '·', x0 + 16 * cw + 18 + 8.4 * i, y + 14, { mono: true, size: 11, color: val ? D.C.acc : D.C.mut });
    }
  }
  const y = 268; D.rule(ctx, 20, y - 8, 620, y - 8, D.C.hair);
  const tag = g.field * 8 + g.wire;
  D.text(ctx, g.path.join('  ›  '), 20, y + 12, { bold: true, size: 13 });
  const line = (i, a, t, c) => { D.text(ctx, a, 20, y + 38 + 21 * i, { color: D.C.mut }); D.text(ctx, t, 110, y + 38 + 21 * i, { color: c || D.C.ink }); };
  line(0, 'tag', `${tag} = ${g.field} × 8 + ${g.wire}: field ${g.field} of ${g.message}, stored as ${WIRE[g.wire]}`);
  if (g.wire === 2) line(1, 'length', `${(g.end - g.body).toLocaleString('en-US')} bytes, from ${g.body.toLocaleString('en-US')} up to ${g.end.toLocaleString('en-US')}`); else line(1, 'length', 'none: the last byte of a varint has its top bit clear');
  line(2, 'value', g.sub ? `another message, a ${g.value}; its fields come next` : String(g.value), D.C.acc);
  line(3, 'nesting', `${g.depth} message${g.depth === 1 ? '' : 's'} deep; ends at ${g.end.toLocaleString('en-US')} of ${b.length.toLocaleString('en-US')}`);
  const w = 600; D.box(ctx, 20, 398, w, 12, D.C.fill, D.C.hair); ctx.fillStyle = D.C.acc; ctx.fillRect(20 + w * g.start / b.length, 398, Math.max(2, w * (g.end - g.start) / b.length), 12);
  D.text(ctx, 'where this field is in the file, to scale', 20, 424, { size: 10, color: D.C.mut });
};
