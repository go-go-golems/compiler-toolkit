// Walkthrough 3.1: shape inference on random network 19785.
const S = require('../_svg.js'), I = require('book:lib/ir'), { randomGraph } = require('book:lib/testing');
const WHY = { weight: () => 'A weight carries its shape with it, so there is nothing to work out.',
  matmul: (a) => `The rule for matmul: the inner lengths must be equal, ${a[0][1]} and ${a[1][0]}. The result has the rows of the first and the columns of the second.`,
  add: (a) => `Lined up at the right, ${a[0][1]} meets ${a[1][1]} and ${a[0][0]} meets ${a[1][0]}. The length 1 stretches to ${a[0][1]}, so one number is added to each whole row.`,
  transpose: () => 'Rows become columns, so the two lengths change places.', relu: () => 'relu works element by element, so the result has the shape of its argument.' };
module.exports = () => {
  const { fn } = randomGraph(19785), types = I.inferTypes(fn), vals = fn.values(), rows = [...fn.params, ...vals], lh = 22, frames = [], t = (v) => `f32[${types.get(v).join(', ')}]`;
  const draw = (k) => {
    let s = ''; const cur = rows[k];
    rows.forEach((v, i) => {
      const y = 22 + lh * i, param = fn.params.includes(v), ret = !param && v.is('ret'), arg = !param && cur && !fn.params.includes(cur) && cur.args.includes(v);
      if (i === k) s += S.rect(14, y - 15, 652, 21, 'f-sel');
      const txt = param ? `input ${v.ref}` : ret ? `ret ${v.arg(0).ref}` : `${v.ref} = ${v.kind} ${v.args.map((a) => a.ref).join(', ')}`;
      s += S.text(26, y, txt, i === k ? 'b' : '', 'start', S.mono + ' font-size="12"');
      if (!ret) s += i < k || param ? S.text(300, y, t(v), arg ? 'b' : '', 'start', S.mono + ' font-size="12"') : i === k ? S.text(300, y, t(v), 'acc b', 'start', S.mono + ' font-size="12"') : S.text(300, y, '?', 'mut', 'start', S.mono + ' font-size="12"');
    });
    return S.svg(680, 22 + lh * rows.length - 6, s);
  };
  for (let k = 1; k < rows.length - 1; k++) { const v = rows[k]; frames.push({ svg: draw(k), caption: WHY[v.kind](v.args.map((a) => types.get(a))) }); }
  return { title: 'Shape inference, one operation at a time', frames };
};
