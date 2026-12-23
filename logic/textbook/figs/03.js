// figs/03.js: the static figures and printed traces of Chapter 3, from the machine itself.
const CLOTHES = 'shirt(red).\nshirt(blue).\ntrousers(blue).\ntrousers(black).\nfits(red, black).\nfits(blue, black).\noutfit(S,T) :- shirt(S), trousers(T), fits(S,T).';
const APP = 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).';
const RUN3 = L.traceMachine(CLOTHES, 'outfit(S,T)', { answers: 9 });
module.exports = {
  resolve: () => {
    const g = (x, y, t, cls) => { const c = V.chip(x, y, t, cls || 'ink'); return c; }; let o = V.label(24, 20, 'goal list'), a = g(24, 46, 'path(a, Q)', 'acc'); o += a.svg;
    o += V.label(200, 20, 'a fresh copy of a clause') + V.code(200, 46, 'path(X_1, Y_1) :-', 'b') + V.code(214, 64, 'edge(X_1, Z_1), path(Z_1, Y_1)') + V.label(470, 20, 'unify goal and head') + V.code(470, 46, 'X_1 = a') + V.code(470, 64, 'Y_1 = Q');
    o += V.path('M62,54 v44', 'ink', { arrow: true, sw: 1.2 }) + V.path('M310,72 v14 H76 v12', 'mut', { arrow: 'arm' }) + V.label(24, 122, 'new goal list'); const b = g(24, 146, 'edge(a, Z_1)', 'acc'), c = g(24 + b.w + 8, 146, 'path(Z_1, Q)'); o += b.svg + c.svg + V.text(24 + b.w + c.w + 26, 146, 'The body has replaced the goal, with the bindings in effect.'); return V.svg(162, o);
  },
  state: () => {
    const f = RUN3.frames[3]; if (f.choices.length !== 2 || f.trail.length !== 4) throw new Error('unexpected frame'); let o = V.label(24, 20, 'goals') + V.rect(24, 30, 124, 22, 'f-paper ink', { sw: 1.6 }) + V.code(32, 45, f.goals[0], 'b', { size: 11 }) + V.line(148, 41, 172, 41, 'ink', { arrow: true }) + V.text(178, 45, 'end', 'mut');
    o += V.label(24, 92, 'trail'); f.trail.forEach((v, i) => { const x = 24 + i * 104, b = f.bindings.find((q) => q[0] === v); o += V.rect(x, 102, 96, 22, 'f-paper ink') + V.code(x + 8, 117, `${v} → ${b[1]}`, '', { size: 11 }) + V.text(x + 2, 138, i, 'mut', { size: 10 }); }); o += V.text(24 + 4 * 104 + 2, 138, '4', 'mut', { size: 10 });
    o += V.label(24, 172, 'choice points, newest last'); f.choices.forEach((c, i) => { const x = 24 + i * 276, tx = 24 + c.mark * 104 - 4; o += V.rect(x, 182, 240, 66, 'f-paper ink') + V.text(x + 10, 199, 'goals', 'mut') + V.code(x + 78, 199, i ? 'trousers(T), fits(red, T)' : 'shirt(S), trousers(T), …', '', { size: 10.5 }) + V.text(x + 10, 217, 'next clause', 'mut') + V.code(x + 78, 217, `${c.from}   ${CLOTHES.split('\n')[c.from - 1]}`, '', { size: 10.5 }) + V.text(x + 10, 235, 'trail mark', 'mut') + V.code(x + 78, 235, c.mark, 'acc b', { size: 11 }) + V.path(`M${x + 92},231 H${x + 254} V${i ? 158 : 154} H${tx} V142`, 'acc', { arrow: 'ara', sw: 1.2 }) + V.line(tx, 100, tx, 128, 'acc', { sw: 2 }); });
    return V.svg(262, o + V.text(470, 34, 'S is red and T is blue.', 'b') + V.text(470, 50, 'The goal fits(red, blue)') + V.text(470, 64, 'is about to fail.'));
  },
  sharing: () => {
    const cell = (x, y, t, w, cls) => V.rect(x, y - 14, w, 24, `f-paper ${cls}`, { sw: cls === 'acc' ? 1.8 : 1 }) + V.code(x + 8, y + 2, t, '', { size: 11.5 }), arr = (x, y, d = 24) => V.line(x, y - 2, x + d, y - 2, 'ink', { arrow: true });
    let o = V.label(24, 40, 'choice point') + arr(120, 38, 30) + cell(152, 40, 'path(a, Q)', 96, 'ink') + V.path('M248,38 H470 V62', 'ink', { arrow: true });
    o += V.label(24, 94, 'machine') + arr(120, 92, 30) + cell(152, 94, 'edge(a, Z_1)', 108, 'acc') + arr(260, 94, 22) + cell(284, 94, 'path(Z_1, Q)', 108, 'acc') + V.path('M392,92 H436 V78 H448', 'ink', { arrow: true }) + cell(450, 78, 'path(Q, d)', 92, 'ink') + arr(542, 78, 22) + V.text(570, 80, 'end', 'mut') + V.text(450, 108, 'shared by both lists', 'mut') + V.text(152, 122, 'two new cells, for the body of the rule', 'acc');
    return V.svg(136, o);
  },
  run: () => {
    const F = RUN3.frames, n = F.length - 1, X = (i) => 60 + i * 34, bar = (y, h, key, max, cls) => F.map((f, i) => { const v = key(f); return V.rect(X(i) - 12, y + h - v / max * h, 24, v / max * h, cls) + (v ? V.text(X(i), y + h - v / max * h - 3, v, 'mut', { a: 'middle', size: 10 }) : ''); }).join('') + V.line(X(0) - 16, y + h, X(n) + 16, y + h, 'ink');
    let o = V.label(20, 18, 'length of the trail') + bar(34, 56, (f) => f.trail.length, 4, 'f-ink') + V.label(20, 118, 'choice points') + bar(134, 34, (f) => f.choices.length, 2, 'f-mut'); F.forEach((f, i) => { o += V.text(X(i), 184, i, 'mut', { a: 'middle', size: 10 }); if (f.event === 'fail') o += V.text(X(i), 200, 'back', '', { a: 'middle', size: 10 }); if (f.event === 'answer') o += V.rect(X(i) - 16, 190, 32, 14, 'f-acc') + V.text(X(i), 200.5, 'found', 'f-paper b', { a: 'middle', size: 10 }); if (f.event === 'end') o += V.text(X(i), 200, 'end', 'b', { a: 'middle', size: 10 }); });
    return V.svg(212, o + V.text(20, 184, 'step', 'mut', { size: 10 }));
  },
  apptrace: () => { const t = L.traceMachine(APP, 'append([1, 2], [3], Z)', { answers: 5 }); return ['step  goal                          clause  result', ...t.frames.slice(1, t.frames.findIndex((f) => f.event === 'answer') + 1).filter((f) => f.clause).map((f, i) => `${String(i + 1).padEnd(6)}${f.goal.padEnd(30)}${String(f.clause).padEnd(8)}${f.event === 'match' || f.event === 'answer' ? 'fits: ' + (f.bound.map((v) => { const b = f.bindings.find((q) => q[0] === v); return `${v} = ${b[1]}`; }).join(', ')) : 'does not fit'}`), '', `answer: Z = ${t.answers[0][0][1]}, after ${t.frames.findIndex((f) => f.event === 'answer')} head attempts`].join('\n'); },
};
