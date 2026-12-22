// digits.onnx and digits.engine side by side: where the same weight lies in both, and what the bytes under the pointer say.
const D = require('book:lib/draw'), N = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), { walk } = require('book:lib/onnx-fields'), E = require('book:lib/engine2');
exports.meta = {
  title: 'One network, two files', chapter: '2', size: [640, 420], still: true,
  about: 'Both files drawn to scale. Move the pointer over a file to read the bytes at that place. The lines connect the same weight in both.',
  params: { zoom: { value: 'whole file', options: ['whole file', 'the first 600 bytes'], label: 'show' } },
};
exports.setup = () => {
  const onnx = N.onnx(), model = readModel(onnx), engine = E.build(model), list = walk(onnx), parts = { onnx: [], engine: [] };
  for (const f of list) if (f.name === 'raw_data') { const w = list.filter((g) => g.name === 'name' && g.message === 'TensorProto' && g.start > f.start - 400 && g.start < f.end + 40).sort((a, b) => Math.abs(a.start - f.start) - Math.abs(b.start - f.start)); parts.onnx.push({ from: f.body, to: f.end, floats: true }); }
  const order = Object.entries(model.graph.weights); parts.onnx.forEach((p, i) => { p.name = order[i][0]; });
  const head = new DataView(engine.buffer).getUint32(8, true), plan = JSON.parse(new TextDecoder().decode(engine.subarray(12, 12 + head))), start = Math.ceil((12 + head) / 64) * 64; let i = 0;
  for (const b of plan.buffers) if (b.at !== undefined) { parts.engine.push({ from: start + b.at, to: start + b.at + 4 * b.shape.reduce((x, y) => x * y, 1), floats: true, name: order[i++][0] }); }
  parts.engine.unshift({ from: 0, to: 8, name: 'magic' }, { from: 8, to: 12, name: 'length' }, { from: 12, to: 12 + head, name: 'header', text: true });
  return { onnx, engine, list, parts };
};
exports.draw = (ctx, env) => {
  const s = env.state, zoom = env.params.zoom !== 'whole file', files = [['digits.onnx', 'onnx', 46], ['digits.engine', 'engine', 190]], len = zoom ? 600 : Math.max(s.onnx.length, s.engine.length), X = (b) => 20 + 600 * Math.min(len, b) / len; let read = null; D.clear(ctx, env.w, env.h);
  for (const n of ['W1', 'b1', 'W2', 'b2']) { const a = s.parts.onnx.find((p) => p.name === n), b = s.parts.engine.find((p) => p.name === n); if (a.from > len) continue; ctx.fillStyle = 'rgba(226,0,26,0.10)'; ctx.beginPath(); ctx.moveTo(X(a.from), 86); ctx.lineTo(X(a.to), 86); ctx.lineTo(X(b.to), 190); ctx.lineTo(X(b.from), 190); ctx.fill(); D.rule(ctx, X(a.from), 86, X(b.from), 190, D.C.acc); }
  for (const [name, key, y] of files) {
    const bytes = s[key]; D.text(ctx, `${name}, ${bytes.length.toLocaleString('en')} bytes`, 20, key === 'onnx' ? y - 10 : y + 56, { bold: true }); D.box(ctx, 20, y, X(bytes.length) - 20, 40, D.C.sel, D.C.ink);
    for (const p of s.parts[key]) { if (p.from > len) continue; const w = X(p.to) - X(p.from); D.box(ctx, X(p.from), y, Math.max(1, w), 40, p.floats ? D.C.fill2 : p.text ? D.C.paper : '#f7b7bd', D.C.ink); if (w > 7 * p.name.length) D.text(ctx, p.name, X(p.from) + w / 2, y + 24, { align: 'center', bold: true }); }
    if (D.inside(env.mouse, 20, y, 600, 40)) read = [key, Math.min(bytes.length - 1, Math.floor(len * (env.mouse.x - 20) / 600))];
  }
  const [key, at0] = read || ['engine', 512], bytes = s[key], at = Math.max(0, at0 - (at0 % 4)), part = s.parts[key].find((p) => at0 >= p.from && at0 < p.to), y = files.find((f) => f[1] === key)[2]; D.rule(ctx, X(at0), y - 4, X(at0), y + 44, D.C.acc);
  const from = part && part.floats ? part.from + Math.floor((at0 - part.from) / 4) * 4 : at, row = [...bytes.subarray(from, from + 16)], f = key === 'onnx' ? [...s.list].reverse().find((q) => at0 >= q.start && at0 < q.end) : null;
  D.rule(ctx, 20, 268, 620, 268, D.C.hair); D.text(ctx, `${key === 'onnx' ? 'digits.onnx' : 'digits.engine'}, byte ${from.toLocaleString('en')}: ${part ? (part.floats ? `weight ${part.name}, element ${(from - part.from) / 4}` : part.name) : f ? f.path.join(' › ') : 'padding'}`, 20, 292, { bold: true, size: 12.5 });
  row.forEach((b, i) => { D.box(ctx, 20 + 37 * i, 304, 35, 24, D.C.fill, D.C.hair); D.text(ctx, b.toString(16).padStart(2, '0'), 37 + 37 * i, 320, { align: 'center', mono: true }); });
  if (part && part.floats) { const v = new DataView(bytes.buffer, bytes.byteOffset); for (let i = 0; i < 4 && from + 4 * i + 4 <= part.to; i++) { D.rule(ctx, 22 + 148 * i, 333, 162 + 148 * i, 333, D.C.acc); D.text(ctx, v.getFloat32(from + 4 * i, true).toPrecision(6), 94 + 148 * i, 350, { align: 'center', bold: true, color: D.C.acc }); } D.text(ctx, from % 64 === 0 && from === part.from ? 'This weight begins at a multiple of 64.' : part.from % 4 ? `This weight begins at byte ${part.from}, not at a multiple of 4: it has to be copied before use.` : `This weight begins at byte ${part.from.toLocaleString('en')}${part.from % 64 ? '' : ', a multiple of 64'}: it can be used where it lies.`, 20, 380); }
  else { row.forEach((b, i) => D.text(ctx, b > 31 && b < 127 ? String.fromCharCode(b) : '·', 37 + 37 * i, 346, { align: 'center', mono: true, color: D.C.mut })); D.text(ctx, part ? (part.text ? 'The plan as text: buffers with shapes and positions, then the steps.' : '') : f ? (f.sub ? 'The start of a nested message.' : `${f.name} = ${String(f.value).slice(0, 60)}`) : 'Zeros, so that the next weight begins at a multiple of 64.', 20, 380); }
};
