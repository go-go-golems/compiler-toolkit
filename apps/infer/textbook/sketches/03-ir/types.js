// Shape inference and the verifier on the digit network or a random one, with a mistake to choose.
const D = require('book:lib/draw'), N = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), { importGraph } = require('book:lib/engine3'), I = require('book:lib/ir'), { randomGraph } = require('book:lib/testing');
exports.meta = {
  title: 'Types, one operation at a time', chapter: '3', size: [640, 420],
  about: 'Shape inference from top to bottom. Red marks the current operation, black bars its arguments. Choose a mistake to see what the verifier says.',
  params: { network: { value: 'digits', options: ['digits', 'random'] }, seed: { value: 19785, min: 1, max: 20000, step: 1, label: 'random network number' }, mistake: { value: 'none', options: ['none', 'arguments exchanged', 'argument from below', 'wrong declared result', 'relu left out'] }, step: { value: 5, min: -1, max: 12, step: 1, label: 'operation (−1 plays)' }, rate: { value: 1, min: 1, max: 4, step: 1, label: 'operations per second' } },
};
exports.setup = ({ params }) => {
  const fn = params.network === 'digits' ? importGraph(readModel(N.onnx()).graph) : randomGraph(params.seed).fn; let note = '';
  const ops = fn.values().filter((v) => !v.is('ret') && !v.is('weight'));
  if (params.mistake === 'arguments exchanged') { const m = fn.values('matmul')[0]; if (m) m.swapArgs(); else note = 'this network has no matmul to spoil'; }
  if (params.mistake === 'argument from below') { if (ops.length > 1) ops[0].setArg(0, ops[1]); else note = 'this network has only one operation'; }
  if (params.mistake === 'wrong declared result') fn.meta = { ...fn.meta, output: [...fn.meta.output].reverse().map((n, i) => (i ? n : n + 1)) };
  if (params.mistake === 'relu left out') { const r = fn.values('relu')[0]; if (r) r.replaceWith(r.arg(0)); else note = 'this network has no relu to leave out'; }
  let error = null; try { I.verify(fn); } catch (e) { error = e.message.split('\n').pop().trim(); }
  const types = new Map(), failed = new Map(); fn.params.forEach((p, i) => types.set(p, fn.meta.inputs[i]));
  for (const v of fn.values()) { if (v.is('ret')) continue; const a = v.args.map((x) => types.get(x)); if (a.some((t) => !t)) { failed.set(v, 'waits for a type that is not known'); continue; } try { types.set(v, I.TYPE[v.kind](a, v.attrs)); } catch (e) { failed.set(v, e.message); } }
  return { fn, types, failed, error, note, rows: [...fn.params, ...fn.values()] };
};
exports.draw = (ctx, env) => {
  const { fn, types, failed, error, note, rows } = env.state, k = D.stepAt(env, rows.length - 1, env.params.rate), cur = rows[k], args = fn.params.includes(cur) ? [] : cur.args, lh = Math.min(24, 300 / rows.length);
  D.clear(ctx, env.w, env.h); D.label(ctx, 'operation', 34, 24); D.label(ctx, 'type', 330, 24);
  const f = (v) => (types.get(v) ? `f32[${types.get(v).join(', ')}]` : null);
  rows.forEach((v, i) => {
    const y = 32 + lh * i, on = i === k, param = fn.params.includes(v), ret = !param && v.is('ret'), known = i <= k;
    if (on) D.box(ctx, 20, y, 600, lh - 2, D.C.sel, null); if (args.includes(v)) { ctx.fillStyle = D.C.ink; ctx.fillRect(20, y + 2, 5, lh - 6); }
    D.text(ctx, param ? `input ${v.ref}` : ret ? `ret ${v.arg(0).ref}` : `${v.ref} = ${v.kind} ${v.args.map((a) => a.ref).join(', ')}`, 34, y + lh * 0.66, { mono: true, size: 12, bold: on });
    const t = f(v); D.text(ctx, ret ? '' : !known ? '?' : t || failed.get(v), 330, y + lh * 0.66, { mono: !!t || !known, size: t || !known ? 12 : 11, bold: on, color: !known ? D.C.mut : on || !t ? D.C.acc : D.C.ink });
  });
  const y = 348; D.rule(ctx, 20, y - 6, 620, y - 6, D.C.hair);
  D.text(ctx, args.length ? `arguments: ${args.map((a) => `${a.ref} ${f(a) ?? 'unknown'}`).join('   ')}` : cur.is && !fn.params.includes(cur) ? 'a weight brings its own type' : 'the type of the input comes from the file', 20, y + 12, { color: D.C.mut });
  D.text(ctx, 'verify:', 20, y + 38, { bold: true }); D.text(ctx, note || (error ? error : 'accepts this network'), 66, y + 38, { color: error ? D.C.acc : D.C.ink, bold: !!error });
  D.text(ctx, `declared result: f32[${fn.meta.output.join(', ')}]`, 20, y + 60, { color: D.C.mut });
};
