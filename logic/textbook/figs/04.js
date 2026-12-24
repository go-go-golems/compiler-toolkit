// figs/04.js: the static figures and printed traces of Chapter 4, from the machine of lib/04.js.
const ROOMS4 = 'day(mon).\nday(tue).\nfree(mon, r1).\nfree(mon, r2).\nfree(mon, r3).\nfree(tue, r1).\nlarge(r2).\nbook(D, R) :- free(D, R), large(R), !.\nbook(D, R) :- free(D, R).';
const MENU4 = 'menu(X) :- main(X), !.\nmenu(none).\nmain(X) :- dish(X), fresh(X), !.\nmain(soup).\ndish(fish).\ndish(rice).\ndish(pie).\nfresh(rice).';
const SIZE4 = 'size(N, S) :- ( N < 10 -> S = small ; N < 100 -> S = medium ; S = large ).';
const VISIT4 = 'visit(X) :- near(X), open(X).\nnear(X) :- street(X).\nstreet(bank).\nstreet(mill).\nopen(cafe).';
const portLines = (t) => ['box  port', ...t.events.flatMap((e) => [`${String(e.box).padEnd(5)}${'  '.repeat(e.depth)}${e.port.padEnd(5)} ${e.goal}`, ...(e.answer ? [`     answer: ${e.answer}`] : [])])].join('\n');
const stack4 = (cs, x, base, w, hot = () => false) => V.line(x, base, x + w, base, 'ink', { sw: 1.4 }) + V.text(x + w + 8, base + 4, 0, 'mut', { size: 10 }) + cs.map((c, i) => { const y = base - (i + 1) * 34; return V.rect(x, y + 2, w, 30, 'f-paper ink') + V.code(x + 8, y + 15, V.cut(c.goal, 40), '', { size: 11 }) + V.text(x + 8, y + 27, c.next ? `next: clause ${c.next}` : 'next: this goal', 'mut', { size: 10 }) + V.text(x + w + 8, y + 4, i + 1, 'mut', { size: 10 }); }).join('');
module.exports = {
  ctlrun: () => {                                     // the run by hand of §4.2, up to the first answer
    const F = Control.record(ROOMS4, 'day(D), book(D, R)').frames, n = F.findIndex((f) => f.event === 'answer'), out = ['step  first goal     clause  result            choice points after the step, oldest first'];
    for (let i = 1; i <= n; i++) { const f = F[i], b = F[i].trail.slice(F[i - 1].trail.length).filter((v) => 'DR'.includes(v.name)), res = f.goal === '!' ? '' : !f.fits ? 'does not match' : b.map((v) => `${v.name} = ${v.value}`).join(', ') || 'matches'; out.push(`${String(i).padEnd(6)}${f.goal.padEnd(15)}${String(f.clause || '').padEnd(8)}${res.padEnd(18)}${f.choices.map((c) => `${c.goal.split('(')[0]}:${c.next}`).join('  ')}`); }
    return [...out, '', `answer: ${F[n].query.map((q) => q.join(' = ')).join(', ')}`].join('\n');
  },
  ctlbarriers: () => {                                // two cuts in one goal list
    const f = Control.record(MENU4, 'menu(X)').frames.find((q) => q.goals.length === 2 && q.goals.every((g) => g.text === '!')); if (f.choices.length !== 3 || f.goals.map((g) => g.cut).join() !== '1,0') throw new Error('unexpected state');
    const cell = (x, g, t) => V.rect(x, 60, 92, 48, 'f-paper ink', { sw: 1.4 }) + V.code(x + 12, 80, g.text, 'b', { size: 14 }) + V.text(x + 12, 99, `barrier ${g.cut}`, 'acc b', { size: 11 }) + V.text(x, 126, t, 'mut', { size: 11 }), base = 152, h = 34, x = 420, w = 200; let o = V.label(24, 40, 'goal list') + V.label(x, 30, 'choice points') + cell(24, f.goals[0], 'from clause 3') + cell(150, f.goals[1], 'from clause 1') + V.line(116, 84, 148, 84, 'ink', { arrow: true }) + V.line(242, 84, 266, 84, 'ink', { arrow: true }) + V.text(271, 88, 'end', 'mut') + stack4(f.choices, x, base, w);
    const y1 = base - h, y0 = base; o += V.path(`M104,58 V18 H392 V${y1} H${x - 4}`, 'acc', { arrow: 'ara', sw: 1.4 }) + V.line(x, y1, x + w, y1, 'acc', { sw: 2.4 }) + V.path(`M196,132 V${y0 + 8} H376 V${y0} H${x - 4}`, 'acc', { arrow: 'ara', sw: 1.4 }) + V.line(x, y0, x + w, y0, 'acc', { sw: 2.4 }); return V.svg(176, o);
  },
  ctlite: () => {                                     // what if-then-else puts into the goal list and on the stack
    const f = Control.record(SIZE4, 'size(50, S)').frames[2]; if (f.goals.length !== 3 || f.choices.length !== 1 || f.goals.map((g) => g.cut).join() !== '1,0,0') throw new Error('unexpected state');
    const names = ['the condition', 'the arrow', 'the then-goal']; let x = 24, o = V.label(24, 20, 'goal list after the step'), at = []; f.goals.forEach((g, i) => { const w = 118; o += V.text(x, 44, names[i], 'mut', { size: 11 }) + V.rect(x, 52, w, 44, 'f-paper ink', { sw: i ? 1 : 1.6 }) + V.code(x + 9, 70, g.text, 'b', { size: 12 }) + V.text(x + 9, 88, `barrier ${g.cut}`, i === 1 ? 'acc b' : 'mut', { size: 11 }); at.push(x + w / 2); x += w + 24; if (i < 2) o += V.line(x - 24, 74, x - 2, 74, 'ink', { arrow: true }); });
    o += V.line(x - 24, 74, x - 2, 74, 'ink', { arrow: true }) + V.text(x + 3, 78, 'end', 'mut') + V.label(24, 128, 'choice points after the step') + stack4(f.choices, 24, 180, 290) + V.text(366, 156, 'the else-goal, kept for the case') + V.text(366, 171, 'that the condition has no proof', '') + V.path(`M${at[1]},98 V112 H352 V180 H336`, 'acc', { arrow: 'ara', sw: 1.4 }) + V.line(24, 180, 314, 180, 'acc', { sw: 2.4 }); return V.svg(194, o);
  },
  ctlbox: () => {                                     // one goal, four ports
    const x = 250, y = 28, w = 190, h = 104; let o = V.rect(x, y, w, h, 'f-paper ink', { sw: 1.8 }) + V.code(x + w / 2, y + 48, 'free(mon, R)', 'b', { a: 'middle', size: 13 }) + V.text(x + w / 2, y + 66, 'clauses 3, 4, 5, 6', 'mut', { a: 'middle' });
    const arr = (x1, x2, yy, t, a, cls) => V.line(x1, yy, x2, yy, cls, { arrow: cls === 'acc' ? 'ara' : true, sw: 1.8 }) + V.text(a === 'end' ? Math.min(x1, x2) - 8 : Math.max(x1, x2) + 8, yy + 4, t, cls === 'acc' ? 'acc b' : 'b', { a, size: 13 });
    o += arr(x - 90, x - 2, y + 26, 'call', 'end', 'ink') + arr(x + w + 2, x + w + 90, y + 26, 'exit', 'start', 'ink') + arr(x + w + 90, x + w + 2, y + 80, 'redo', 'start', 'acc') + arr(x - 2, x - 90, y + 80, 'fail', 'end', 'acc');
    return V.svg(150, o + V.text(x - 90, y + 14, 'the goal is first', 'mut') + V.text(x + w + 6, y + 14, 'it is proved', 'mut') + V.text(x + w + 6, y + 98, 'a later goal has failed', 'mut') + V.text(x - 90, y + 98, 'nothing is left', 'mut'));
  },
  ctlports: () => portLines(Control.trace(ROOMS4, 'day(D), book(D, R)')),
  ctlnested: () => portLines(Control.trace(VISIT4, 'visit(X)')),
};
