// Turning code that assigns a variable again and again into a list where every result has its own name.
const D = require('book:lib/draw');
exports.meta = {
  title: 'Every result its own name', chapter: '3', size: [640, 400],
  about: 'Left, ordinary code that reuses its variables. Right, the same steps in SSA form. The table in the middle remembers which result a variable stands for at the moment.',
  params: { program: { value: 'the digit network', options: ['the digit network', 'two variables change places', 'a running total', 'one name, two meanings'], label: 'program' }, step: { value: -1, min: -1, max: 12, step: 1, label: 'step (−1 plays)' }, rate: { value: 1, min: 0.2, max: 5, step: 0.1, label: 'steps per second' } },
};
// [variable on the left, operation (null: only a new name for something), arguments]
const P = {
  'the digit network': { params: ['x', 'W1', 'b1', 'W2', 'b2'], code: [['h', 'matmul', ['x', 'W1']], ['h', 'add', ['h', 'b1']], ['h', 'relu', ['h']], ['h', 'matmul', ['h', 'W2']], ['h', 'add', ['h', 'b2']]], ret: 'h', note: 'One variable h held five different results.' },
  'two variables change places': { params: ['a', 'b'], code: [['t', null, ['a']], ['a', null, ['b']], ['b', null, ['t']], ['c', 'add', ['a', 'a']], ['d', 'matmul', ['c', 'b']]], ret: 'd', note: 'Three of the lines compute nothing. In SSA form they disappear.' },
  'a running total': { params: ['x', 'y', 'z'], code: [['s', 'relu', ['x']], ['s', 'add', ['s', 'y']], ['s', 'add', ['s', 'z']], ['s', 'add', ['s', 's']]], ret: 's', note: 'The last line reads the same result twice.' },
  'one name, two meanings': { params: ['x', 'W', 'V'], code: [['h', 'matmul', ['x', 'W']], ['p', 'relu', ['h']], ['h', 'matmul', ['x', 'V']], ['q', 'relu', ['h']], ['y', 'add', ['p', 'q']]], ret: 'y', note: 'relu(h) stands there twice and means two different things. In SSA form it no longer looks the same.' },
};
exports.draw = (ctx, env) => {
  const p = P[env.params.program], k = D.stepAt(env, p.code.length + 1, env.params.rate), table = Object.fromEntries(p.params.map((v) => [v, '%' + v])), out = []; let n = 0, cur = null;
  p.code.slice(0, k).forEach(([v, op, args], i) => { const from = args.map((a) => table[a]); let made = from[0]; if (op) { made = '%' + ++n; out.push({ line: i, text: `${made} = ${op} ${from.join(', ')}` }); } cur = { i, v, args, from, made, was: table[v], op }; table[v] = made; });
  const fin = k > p.code.length; D.clear(ctx, env.w, env.h); D.label(ctx, 'the code', 20, 24); D.label(ctx, 'variable stands for', 240, 24); D.label(ctx, 'SSA form', 430, 24);
  p.code.forEach(([v, op, args], i) => { const y = 48 + 24 * i, on = !fin && cur && cur.i === i; if (on) D.box(ctx, 14, y - 16, 206, 23, D.C.sel, null); D.text(ctx, `${v} = ${op ? `${op}(${args.join(', ')})` : args[0]};`, 20, y, { mono: true, size: 12, color: i < k ? D.C.ink : D.C.mut, bold: on }); }); D.text(ctx, `return ${p.ret};`, 20, 48 + 24 * p.code.length, { mono: true, size: 12, color: fin ? D.C.acc : D.C.mut, bold: fin });
  Object.entries(table).forEach(([v, r], i) => { const y = 48 + 24 * i, hot = !fin && cur && cur.v === v, read = !fin && cur && cur.args.includes(v); D.box(ctx, 240, y - 16, 150, 22, hot ? D.C.sel : read ? D.C.fill2 : D.C.paper, hot ? D.C.acc : D.C.hair); D.text(ctx, v, 250, y, { mono: true, size: 12 }); D.text(ctx, hot && cur.was && cur.was !== r ? cur.was : '', 296, y, { mono: true, size: 11, color: '#a8a8a8' }); if (hot && cur.was && cur.was !== r) D.rule(ctx, 294, y - 4, 326, y - 4, D.C.acc); D.text(ctx, r, 340, y, { mono: true, size: 12, bold: true, color: hot ? D.C.acc : D.C.ink }); });
  out.forEach((o, i) => { const on = !fin && cur && cur.i === o.line; D.text(ctx, o.text, 430, 48 + 24 * i, { mono: true, size: 12, bold: on, color: on ? D.C.acc : D.C.ink }); }); if (fin) D.text(ctx, `ret ${table[p.ret]}`, 430, 48 + 24 * out.length, { mono: true, size: 12, color: D.C.acc, bold: true });
  D.rule(ctx, 20, 268, 620, 268, D.C.hair); const y = 294;
  if (!k) D.text(ctx, 'At the start each parameter stands for itself.', 20, y, { bold: true, size: 12.5 });
  else if (fin) { D.text(ctx, `${p.code.length} lines became ${out.length} operations.`, 20, y, { bold: true, size: 12.5 }); D.para(ctx, p.note, 20, y + 22, 600, { size: 12 }); }
  else { D.text(ctx, cur.op ? `Replace the arguments by what they stand for now: ${cur.args.map((a, i) => `${a} is ${cur.from[i]}`).join(', ')}.` : `Nothing is computed. From now on ${cur.v} stands for ${cur.made}.`, 20, y, { bold: true, size: 12.5 }); if (cur.op) D.text(ctx, `The result gets a new name, ${cur.made}, and from now on ${cur.v} stands for it.`, 20, y + 22, { size: 12 }); }
  D.text(ctx, 'grey: read by this line     red: changed by this line', 20, 384, { color: D.C.mut });
};
