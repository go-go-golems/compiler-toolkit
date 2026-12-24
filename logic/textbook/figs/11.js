// figs/11.js: the static figures and printed runs of Chapter 11, computed by lib/11.js.
const COLOURS11 = 'colour(1). colour(2). colour(3).\napart(X, Y) :- freeze(X, freeze(Y, X =\\= Y)).', STEP11 = 'step(N, X) :- X is N + 1, !, note(N, X).\nstep(N, N).\nnote(_, _).\nsmall(X) :- X < 5.';
const LEQ11 = 'reflexivity  @ leq(X, X) <=> true.\nantisymmetry @ leq(X, Y), leq(Y, X) <=> X = Y.\nduplicate    @ leq(X, Y) \\ leq(X, Y) <=> true.\ntransitivity @ leq(X, Y), leq(Y, Z) ==> leq(X, Z).';
const holds11 = (goal) => Attend.solve('', goal).answers.length > 0, domains11 = (vars) => vars.map((v) => (v.value ?? Attend.showRanges(v.domain || [])).padEnd(6)).join('');
module.exports = {
  // every value that is tried, and what the goals do that it wakes
  attRun: () => {
    const { log } = Attend.watch(COLOURS11, 'apart(A, B), apart(B, C), apart(C, A), apart(C, D), colour(A), colour(B), colour(C), colour(D)'), out = ['value   goal that wakes      what happens']; for (const [i, e] of log.entries()) {
      if (e.type !== 'wake') continue; const [name] = e.by, value = e.vars.find((v) => v.name === name).value; let first = `${name} = ${value}`.padEnd(8);
      for (const g of e.goals) { const m = g.text.match(/^freeze\((\w+), (.*)\)$/), waits = m && /[A-Z]/.test(m[1]), test = m ? m[2] : g.text, ok = waits || holds11(test); out.push(first + g.text.padEnd(21) + (waits ? `waits for ${m[1]}` : m ? `${m[1]} is a value, so ${test} runs and ${ok ? 'succeeds' : 'fails'}` : ok ? 'succeeds' : 'fails') + (ok ? '' : `; ${name} is unbound again`)); first = ' '.repeat(8); if (!ok) break; }
    } return [...out, '', `answer: ${log.at(-1).text}`].join('\n');
  },
  attCells: () => {
    const m = new Attend.Memory({ heap: 32, stack: 1 }), { cell, REF, CON, INT, intern } = Cells, atom = (s) => cell(CON, intern(s)), x = Wam.fresh(m), states = [], snap = (title) => states.push({ title, cells: Array.from(m.cells.subarray(0, m.top)), trail: m.trail.slice() });
    m.putAttribute(x, atom('frozen'), atom('p')); snap('after put_attr(X, frozen, p)'); m.old = m.top; m.putAttribute(x, atom('frozen'), atom('q')); snap('a choice point is saved, then put_attr(X, frozen, q)'); m.bind(m.deref(x), cell(INT, 5)); snap('then X = 5');
    let o = ''; states.forEach((s, k) => { const y = 16 + k * 88, old = states[k - 1]; o += V.text(20, y, s.title, 'b', { size: 12 }); s.cells.forEach((c, a) => { const hot = old && old.cells[a] !== c, X = 20 + a * 90; o += V.text(X + 2, y + 18, a, 'mut', { size: 10 }) + V.rect(X, y + 22, 90, 24, hot ? 'f-sel acc' : a >= 5 ? 'f-fill2 ink' : 'f-paper ink') + V.code(X + 45, y + 38, m.say(c), hot ? 'acc b' : '', { a: 'middle', size: 11.5 }); }); if (!k) o += V.text(20 + 5.03 * 90, y + 60, 'the variable, and its attributes', 'mut', { size: 10.5 }) + V.text(20 + 1.03 * 90, y + 60, 'the attribute: name, value, rest', 'mut', { size: 10.5 }) + V.text(22, y + 60, 'X', 'b', { size: 11 });
      if (k) { const t = []; for (let i = 0; i < s.trail.length; i += 2) t.push(`cell ${~s.trail[i + 1]} held ${m.say(s.trail[i])}`); o += V.label(20, y + 62, 'trail') + V.code(64, y + 62, t.join(',  '), '', { size: 11.5 }); } }); return V.svg(16 + 2 * 88 + 72, o);
  },
  attCode: () => { const r = Attend.load(STEP11, 'step(1, X)'); return Engine.listing(r.machine.program, { comments: true, only: ['step/2'] }).replace(/ +$/gm, ''); },
  // the run of step(4, X) from the binding of X on, with both interruptions
  attStep: () => {
    const { steps, code } = (() => { const r = Attend.interrupts(STEP11, 'freeze(X, small(X)), step(4, X)'); return { steps: r.steps, code: r.machine.code }; })(), from = steps.findIndex((f) => f.at === 12), out = [], line = (n, a, b) => out.push(`${String(n).padStart(3)}  ${a.padEnd(23)}${b}`.trimEnd()), x = (f) => f.vars.find((v) => v.name === 'X').value;
    steps.slice(from).filter((f) => f.ins[0] !== 'trust').forEach((f, i, all) => { const next = all[i + 1], ins = Engine.showInstruction(f.ins, 2); if (f.type === 'interrupt') { const kept = f.x.map(([r, t]) => `X${r} = ${t}`).join(', '); line('', 'interruption', `kept: ${f.at}, the cut register${kept ? `, ${kept}` : ''}; now ${f.goals[0].text}`); } else if (f.type === 'answer') line(0, 'stop', `the answer is ${f.text}`); else if (f.type === 'resume') line(f.at, 'resume', `the goal is proved; go on at ${next.at}`); else line(f.at, ins, f.at === 12 || f.at === 17 ? `X = ${x(next)}` : f.at === 22 ? (f.failed ? `${x(f)} < 5 is false: X is unbound, and clause 2 is next` : `${x(f)} < 5 is true`) : ''); }); if (code[13][0] !== 'neck_cut') throw new Error('the code has changed'); return out.join('\n');
  },
  attConsist: () => {
    const c = Attend.constraint('X + Y #= Z'), d = { X: [1, 3], Y: [1, 3], Z: [1, 2, 3, 4, 5, 6, 7, 8] }, all = Attend.fixpoint([c], d), ends = Attend.fixpoint([c], d, { ends: true }); let o = '';
    const row = (x, y, name, has, left) => { o += V.code(x, y + 15, name, 'b', { size: 12 }); for (let v = 1; v <= 8; v++) { const X = x + 16 + (v - 1) * 27, here = has.includes(v), stays = left.includes(v); if (!here) { o += V.rect(X, y, 23, 21, 'f-paper hair'); continue; } o += V.rect(X, y, 23, 21, stays ? 'f-ink ink' : 'f-paper ink') + V.text(X + 11.5, y + 15, v, stays ? 'f-paper b' : 'mut', { a: 'middle', size: 11.5 }); if (!stays) o += V.line(X + 3, y + 18, X + 20, y + 3, 'acc', { sw: 1.6 }); } };
    [['every value needs a partner', all, 20], ['the ends need a partner', ends, 360]].forEach(([t, r, x]) => { o += V.text(x, 14, t, 'b', { size: 12 }); ['X', 'Y', 'Z'].forEach((n, i) => row(x, 26 + i * 28, n, d[n], r[n])); }); return V.svg(112, o);
  },
  // one line for each constraint that is taken from the queue
  attQueue: () => {
    const { log } = Attend.watch('', 'X in 1..5, Y in 1..5, Z in 1..5, X + Y #= Z, X #< Y'), out = [`taken               ${'X'.padEnd(6)}${'Y'.padEnd(6)}${'Z'.padEnd(6)}  queue afterwards`]; const names = (l) => l.join(', ') || 'empty';
    log.forEach((e, i) => { const next = log[i + 1]; if (e.type === 'post') out.push(`${i ? '\n' : ''}goal ${e.what}`.padEnd(i ? 21 : 20) + domains11(e.vars) + `  ${e.what}`); if (e.type === 'revise') out.push(e.what.padEnd(20) + domains11(next.vars) + `  ${names(next.type === 'revise' ? [next.what, ...next.queue] : [])}`); }); return out.join('\n');
  },
  attChr: () => { const r = Attend.derive(LEQ11, 'leq(A, B), leq(B, C), leq(C, A)'), out = ['rule           constraints it uses      store afterwards', `${' '.repeat(40)}leq(A, B), leq(B, C), leq(C, A)`]; for (const s of r.steps) out.push(s.rule.padEnd(15) + s.items.join(', ').padEnd(25) + (s.after.join(', ') || 'empty')); return [...out, '', 'In the end A, B and C are one variable.'].join('\n'); },
};
