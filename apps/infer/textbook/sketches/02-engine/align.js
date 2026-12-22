// Where a weight begins, and what that costs a kernel that reads several numbers at once.
const D = require('book:lib/draw');
exports.meta = {
  title: 'Where the weights begin', chapter: '2', size: [640, 410], still: true,
  about: 'Memory moves between cache and processor in lines of 64 bytes. A read that crosses the end of a line needs two of them. Drag the array of 40 numbers, or use the slider.',
  params: { start: { value: 46, min: 0, max: 127, step: 1, label: 'position of the first byte' }, width: { value: 16, options: [4, 16, 32, 64], label: 'bytes per read' } },
};
const X0 = 60, BW = 8.6, ROW = 44, Y0 = 46, xy = (b) => [X0 + (b % 64) * BW, Y0 + Math.floor(b / 64) * ROW];
exports.draw = (ctx, env) => {
  const { start, width } = env.params, bytes = 160; D.clear(ctx, env.w, env.h); D.label(ctx, 'memory, 64 bytes per row, which is one line of the cache', 20, 20);
  for (let r = 0; r < 5; r++) { D.text(ctx, r * 64, 52, Y0 + r * ROW + 18, { align: 'right', color: D.C.mut }); D.box(ctx, X0, Y0 + r * ROW, 64 * BW, 28, D.C.fill, D.C.ink); for (let b = 16; b < 64; b += 16) { D.rule(ctx, X0 + b * BW, Y0 + r * ROW, X0 + b * BW, Y0 + r * ROW + 28, D.C.hair); if (!r) D.text(ctx, b, X0 + b * BW, Y0 - 5, { align: 'center', color: D.C.mut, size: 9.5 }); } }
  for (let b = 0; b < bytes; b++) { const [x, y] = xy(start + b); ctx.fillStyle = Math.floor(b / 4) % 2 ? '#c9c9c9' : '#dedede'; ctx.fillRect(x, y + 1, BW + 0.3, 26); }
  let split = 0, reads = 0; const flash = Math.max(0, Math.min(Math.ceil(bytes / width) - 1, Math.floor(((env.mouse.x - X0) / BW + 64 * Math.floor((env.mouse.y - Y0) / ROW) - start) / width))), over = D.inside(env.mouse, X0, Y0, 64 * BW, 5 * ROW);
  for (let b = 0; b < bytes; b += width, reads++) { const a = start + b, e = a + width - 1, cross = Math.floor(a / 64) !== Math.floor(e / 64), col = cross ? D.C.acc : D.C.ink; if (cross) split++; const on = over && flash === reads;
    for (let q = a; q <= e;) { const stop = Math.min(e, 64 * Math.floor(q / 64) + 63), [x, y] = xy(q), w = (stop - q + 1) * BW; if (cross || on) { ctx.fillStyle = cross ? 'rgba(226,0,26,0.28)' : 'rgba(26,26,26,0.35)'; ctx.fillRect(x, y + 1, w, 26); } ctx.strokeStyle = col; ctx.lineWidth = on ? 2.5 : 1.3; ctx.strokeRect(x + 1, y + 3, w - 2, 22); q = stop + 1; } }
  const y = 292, js = start % 4 === 0; D.text(ctx, `The array begins at byte ${start}, ${start % 64 === 0 ? 'a multiple of 64' : start % 16 === 0 ? 'a multiple of 16' : js ? 'a multiple of 4' : 'not a multiple of 4'}.`, 20, y, { bold: true, size: 13 });
  D.text(ctx, `${split} of ${reads} reads of ${width} bytes cross the end of a line${split ? ' (red)' : ''}.`, 20, y + 24, { size: 12.5, color: split ? D.C.acc : D.C.ink, bold: true });
  D.text(ctx, js ? `new Float32Array(memory, ${start}, 40)` : `new Float32Array(memory, ${start}, 40)`, 20, y + 52, { mono: true, size: 11.5 }); D.text(ctx, js ? 'works: every number begins at a multiple of 4' : 'RangeError: start offset of Float32Array should be a multiple of 4', 290, y + 52, { color: js ? D.C.mut : D.C.acc });
  D.para(ctx, width === 64 ? 'With reads as long as a line, either all of them cross or none do. That is why the engine file aligns to 64.' : 'Shorter reads cross less often. At a multiple of their own length they never do.', 20, y + 80, 600);
};
exports.pointer = (env, type) => { const m = env.mouse, b = Math.floor((m.x - X0) / BW) + 64 * Math.floor((m.y - Y0) / ROW), s = env.state || {}; if (type === 'down') env.params._grab = b >= env.params.start && b < env.params.start + 160 ? b - env.params.start : null; if (type === 'up') env.params._grab = null; if (type === 'move' && m.down && env.params._grab != null) { env.params.start = Math.max(0, Math.min(127, b - env.params._grab)); return true; } };
