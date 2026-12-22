// Which piece of code computes which pixel of a convolution.
const D = require('book:lib/draw'), { nest } = require('book:lib/loops');
exports.meta = {
  title: 'Pieces of code for one picture', chapter: '6', size: [640, 470],
  about: 'The result of a convolution, one square per pixel. Pixels of one colour are computed by the same code. Wide boxes are computed four at a time by a vector instruction. Point at a pixel.',
  params: { size: { value: 24, min: 6, max: 32, step: 1, label: 'width of the picture' }, filter: { value: 3, min: 1, max: 9, step: 2, label: 'width of the filter' }, pad: { value: 1, min: 0, max: 4, step: 1, label: 'border' }, stride: { value: 1, min: 1, max: 2, step: 1, label: 'step of the filter' }, tile: { value: 8, options: [4, 8, 16], label: 'tile' } },
};
exports.setup = ({ params }) => {
  const { size: W, filter: F, pad, stride, tile } = params, w = Math.floor((W + 2 * pad - F) / stride) + 1; if (w < 1) return { failed: 'The filter is larger than the picture.' }; const s = stride === 1 ? '' : `${stride}*`; let k; try { k = nest(`y[p,q] = sum(i,j) a[${s}p+i-${pad},${s}q+j-${pad}] * b[i,j]`, { y: [w, w], a: [W, W], b: [F, F] }, `p qq:${tile} i j q:vector`); } catch (e) { return { failed: e.message }; }
  const own = new Array(w * w), pieces = []; const walk = (body, env) => { for (const q of body) if (q.s === 'for' && (q.v === 'p' || q.v === 'qq')) { for (let v = q.lo[0].k; v < q.hi[0].k; v += q.step) walk(q.body, { ...env, [q.v]: v }); } else if (q.s === 'store' && q.value.op !== 'num') { let id = pieces.indexOf(q); if (id < 0) { id = pieces.length; pieces.push(q); } let at = q.at.k; for (const [v, c] of Object.entries(q.at.t)) at += c * env[v]; for (let i = 0; i < (q.w || 1); i++) own[at + i] = { id, first: i === 0, w: q.w || 1 }; } }; walk(k.body, {});
  return { w, own, pieces, four: own.filter((o) => o?.w === 4).length };
};
exports.draw = (ctx, env) => {
  const s = env.state; D.clear(ctx, env.w, env.h); if (s.failed) { D.para(ctx, s.failed, 20, 60, 600, { bold: true, size: 14 }); return; } const { w, own, pieces, four } = s, c = Math.min(26, 400 / w), X = 20, Y = 40; D.text(ctx, `${w} × ${w} results`, X, 26, { bold: true, size: 13 });
  const shade = (id, wide) => (wide ? ['#1a1a1a', '#4a4a4a', '#777777', '#5e5e5e', '#333333'][id % 5] : ['#e2001a', '#f2788a', '#b9b9b9', '#d9a0a8', '#dcdcdc', '#f4c4cb'][id % 6]); own.forEach((o, at) => { if (!o) return; const x = X + (at % w) * c, y = Y + Math.floor(at / w) * c; ctx.fillStyle = shade(o.id, o.w === 4); if (o.first) ctx.fillRect(x, y, c * o.w - 1, c - 1); });
  const mx = Math.floor((env.mouse.x - X) / c), my = Math.floor((env.mouse.y - Y) / c), over = mx >= 0 && my >= 0 && mx < w && my < w ? own[my * w + mx] : null; const R = 440; D.label(ctx, 'code', R, 52); D.text(ctx, `${pieces.length} pieces`, R, 72, { bold: true, size: 14 }); D.para(ctx, `${pieces.filter((p) => p.w === 4).length} of them are vectors.`, R, 92, 180); D.label(ctx, 'pixels', R, 132); D.text(ctx, `${Math.round(100 * four / (w * w))} % by vectors`, R, 152, { bold: true, size: 14 }); D.para(ctx, 'The rest is computed one at a time, because the filter hangs over the border or because the tile is not full.', R, 172, 180);
  if (over) { D.label(ctx, `pixel ${my}, ${mx}`, R, 262); D.para(ctx, over.w === 4 ? `Column ${mx} is computed together with three neighbours, by vector piece ${over.id + 1}.` : `Computed alone, by piece ${over.id + 1}.`, R, 282, 180, { bold: true }); }
};
