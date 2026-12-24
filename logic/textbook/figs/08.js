// figs/08.js: the static figures and printed traces of Chapter 8, from the compiler and recorded runs of the machine.
const P8 = {
  one: ['owner(rex, ann).\nkeeps(P, D) :- owner(D, P).\nwalks(P, D) :- keeps(P, D).', 'walks(P, rex)'],
  two: ['owner(rex, ann).\ncity(ann, oslo).\nhome(D, C) :- owner(D, P), city(P, C).', 'home(rex, C)'],
  owners: ['owner(rex, ann).\nowner(rex, bob).\ncity(ann, oslo).\ncity(bob, rome).\nhome(D, C) :- owner(D, P), city(P, C).', 'home(rex, C)'],
  levels: ['edge(a, b).\nlink(X, Y) :- edge(X, Y).\nmeet(X, Z) :- link(X, Y), link(Z, Y).\ntwice(X) :- meet(X, Z), meet(Z, X).', 'twice(a)'],
  fee: ['price(small, 3).\nprice(large, 8).\nfee(N, P) :- ( N < 10 -> S = small ; S = large ), price(S, P).', 'fee(50, P)'],
  append: ['append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).', 'append([1], [2], Z)'],
  cut: ['owner(rex, ann).\nowner(rex, bob).\ncity(ann, oslo).\ncity(bob, rome).\nhome(D, C) :- owner(D, P), !, city(P, C).\nhome(_, nowhere).', 'home(rex, C)'],
};
const reader = new Cells.Memory(8), cellText = (c) => reader.say(c), REC = new Map();
const rec = (k, o = {}) => { const key = k + JSON.stringify(o); if (!REC.has(key)) REC.set(key, Engine.record(...P8[k], { lastCall: false, ...o })); return REC.get(key); };
const code = (k, o = {}) => { const r = rec(k, o); return Engine.listing(r.program, { comments: true, ...o }); };
const arityAt = (r, i) => r.program.owner[i]?.pred.arity ?? 0;
// one line for a step: its address, the instruction, and everything that it has changed
function traceLines(r, { from = 0, to = r.frames.length, indent = true } = {}) {
  const out = []; let depth = 0; r.frames.slice(from, to).forEach((f, j) => {
    if (!f.ins) { if (f.op === 'start') out.push(['', '(the query)', `${[...f.valid].map((i) => `A${i} = ${cellText(f.x[i])}`).join(', ')}, CP = ${f.cp}`]); return; } const ch = [], prev = r.frames[from + j - 1];
    if (f.op === 'allocate') ch.push(`E = ${f.e}, a new environment: E ${prev.e}, CP ${prev.cp}, n ${f.ins[1]}`); if (f.op === 'try') { const c = f.stack.find((q) => q.at === f.b); ch.push(`choice point ${f.b}: next = ${c.next}`); }
    if (f.changed.includes('cp') && f.op !== 'allocate') ch.push(`CP = ${f.cp}`); if (f.changed.includes('e') && f.op !== 'allocate') ch.push(`E = ${f.e}`); if (f.changed.includes('b')) ch.push(`B = ${f.b}`); if (f.op !== 'allocate' && f.op !== 'try') for (const a of f.fresh) { const fr = f.stack.find((q) => a >= q.at && a < q.at + q.size); if (fr.kind === 'env' && a > fr.at + 2 && !f.blank.has(a)) ch.push(`Y${a - fr.at - 2} = ${cellText(f.words.get(a))}`); }
    for (const i of f.regs) ch.push(`${Engine.place(i, Math.max(arityAt(r, f.at), f.ins.arity || 0))} = ${cellText(f.x[i])}`); for (const a of f.hits) ch.push(`cell ${a} = ${cellText(f.cells[a])}`);
    const n = depth; if (f.op === 'call') depth++; if (f.op === 'proceed' && depth > 0) depth--; out.push([String(f.at), (indent ? '  '.repeat(n) : '') + Engine.showInstruction(f.ins, arityAt(r, f.at)), ch.join(', ')]);
  }); const w = Math.max(...out.map((l) => l[1].length)) + 3; return out.map(([a, b, c]) => `${a.padStart(3)}  ${c ? b.padEnd(w) + c : b}`).join('\n');
}
module.exports = {
  frData: () => ({ P8, rec, traceLines }),
  frOne: () => code('one'),
  frOneRun: () => { const r = rec('one', { answers: 1 }); return traceLines(r, { indent: false, to: r.frames.findIndex((f) => f.op === 'stop') + 1 }); },
  frTwo: () => Engine.listing(rec('two').program, { comments: true, only: ['home/2'] }),
  frTwoRun: () => { const r = rec('two', { answers: 1 }); return traceLines(r, { to: r.frames.findIndex((f) => f.op === 'stop') + 1 }); },
  frCode: () => code('owners'),
  frOwners: () => { const r = rec('owners'), out = [['P', 'instruction', 'afterwards on the stack']]; let last = ''; r.frames.forEach((f) => { const list = (kind, w) => { const l = f.stack.filter((q) => q.kind === kind).map((q) => q.at); return l.length ? `${w}${l.length > 1 ? 's' : ''} ${l.join(', ')}` : ''; }, s = [list('env', 'environment'), list('choice', 'choice point')].filter(Boolean).join('; ') || 'nothing', note = f.op === 'stop' ? `answer: ${f.answer}` : f.op === 'resume' ? 'another answer is wanted' : f.backed ? `${Engine.showInstruction(f.ins, 2)} fails` : ''; if (s !== last || note) { if (f.op !== 'start' && f.op !== 'end') out.push([f.op === 'resume' ? '' : f.at, note || Engine.showInstruction(f.ins, 2), s + (f.op === 'resume' || f.backed ? `; go on at ${f.p}` : '')]); } last = s; }); return out.map(([a, b, c]) => `${String(a).padStart(3)}  ${b.padEnd(29)}${c}`).join('\n'); },
  frFee: () => Engine.listing(rec('fee').program, { comments: true, only: ['fee/2'] }),
  frHomeCut: () => Engine.listing(rec('cut').program, { comments: true, only: ['home/2'] }),
  frCatch: () => { const pr = new Engine.Program(); pr.find('catch', 3); return ['catch/3', ...Engine.rows(pr, { own: true }).filter((r) => r.pred && r.pred.name === 'catch').map((r) => `  ${String(r.at).padStart(2)}  ${r.text}`)].join('\n'); },
  frAppend: () => code('append', { lastCall: true }),
  frHomeLast: () => { const a = Engine.clauseListing(P8.two[0].split('\n')[2], { lastCall: false, numbers: false }).split('\n'), b = Engine.clauseListing(P8.two[0].split('\n')[2], { numbers: false }).split('\n'), w = 34; return ['before'.padEnd(w) + 'after', ...a.map((x, i) => (x.padEnd(w) + (b[i] ?? '')).trimEnd())].join('\n'); },

  /* the rest of the goal list, and where it is in the compiled machine */
  frGoals: () => {
    const r = rec('levels'), f = r.frames[r.frames.findIndex((q) => q.in && q.in.pred === 'edge/2')], envs = f.stack.filter((q) => q.kind === 'env').reverse(), goals = [['edge(a, Y)', `P = ${f.p}, A1 and A2`], ['link(Z, Y)', `CP = ${f.cp}, E = ${f.e}`], ['meet(Z, a)', `CP = ${envs[0] && f.words.get(envs[0].at + 1)}, E = ${f.words.get(envs[0].at)}`], ['nothing', `CP = ${f.words.get(envs[1].at + 1)}, E = ${f.words.get(envs[1].at)}`]]; let o = V.label(20, 18, 'the goal list') + V.label(200, 18, 'where to go on') + V.label(400, 18, 'the stack');
    const Y = [50, 118, 186, 254]; goals.forEach(([g, w], i) => { if (i < 3) o += V.rect(20, Y[i] - 16, 120, 25, i ? 'f-paper ink' : 'f-sel acc') + V.code(80, Y[i] + 1, g, 'b', { a: 'middle', size: 12 }) + V.line(80, Y[i] + 9, 80, Y[i + 1] - 17, 'ink', { arrow: true }); else o += V.text(80, Y[i], 'the end', 'mut', { a: 'middle', size: 11.5 }); o += V.code(200, Y[i] - 2, w, i ? '' : 'acc b', { size: 12 }) + V.text(200, Y[i] + 14, i === 0 ? 'the registers' : i === 1 ? 'the registers' : `words of the environment at ${envs[i - 2].at}`, 'mut', { size: 11 }); });
    envs.forEach((e, i) => { const y = Y[i + 1] - 24, x = 410, W = 256, labs = ['E', 'CP', 'n', ...(e.names || []).map((n, k) => `Y${k + 1} ${n}`)]; o += V.rect(x, y, W, 50, 'f-paper ink') + V.text(x + 5, y + 13, e.at, 'mut', { size: 10 }) + V.text(x + 32, y + 13, `environment of ${e.pred}`, 'b', { size: 11 }); let cx = x + 4; for (let k = 0; k < e.size; k++) { const wd = k < 3 ? 32 : 74; o += V.text(cx + 2, y + 27, labs[k], 'mut', { size: 10 }) + V.rect(cx, y + 30, wd, 16, k < 2 ? 'f-sel ink' : 'f-paper hair') + V.code(cx + wd / 2, y + 41.5, f.blank.has(e.at + k) ? '' : k < 3 ? String(f.words.get(e.at + k)) : cellText(f.words.get(e.at + k)), '', { a: 'middle', size: 10 }); cx += wd; } }); o += V.path(`M${330},${Y[1] - 6} H404`, 'acc', { arrow: 'ara', sw: 1.5 }) + V.path(`M428,${Y[1] + 26} V${Y[2] - 28}`, 'acc', { arrow: 'ara', sw: 1.5 }); return V.svg(268, o);
  },
  /* a choice point of Chapter 3 or 4, and the frame */
  frChoice: () => {
    const r = rec('owners'), f = r.frames.find((q) => q.op === 'try'), fr = f.stack.find((q) => q.at === f.b), v = (i) => i < 7 ? String(f.words.get(fr.at + i)) : cellText(f.words.get(fr.at + i)); let o = V.label(20, 18, 'the choice point of the interpreter') + V.label(352, 18, `the choice-point frame at ${fr.at}`);
    const rows = [['goals', 'owner(rex, P), city(P, C)', [[7, 'A1'], [8, 'A2'], [2, 'E'], [3, 'CP']]], ['from', 'clause 2', [[1, 'next']]], ['mark', 'length of the trail: 0', [[4, 'trail']]], ['', 'its place in the stack of choice points', [[0, 'B']]], ['', '', [[5, 'heap']]], ['', '', [[6, 'n']]]], say = { 7: 'the arguments of the goal', 8: '', 2: 'the environment of the body that called', 3: 'where that body goes on', 1: 'the instruction that leads to clause 2', 4: 'the length of the trail', 0: 'no older choice point', 5: 'the top of the heap (§6.8)', 6: 'how many arguments' };
    let y = 42; rows.forEach(([k, t, ws]) => { const y0 = y; if (t) o += V.rect(20, y - 14, 250, 22, 'f-paper ink') + V.code(28, y + 1, k, 'b', { size: 11.5 }) + (k === 'goals' ? V.code(76, y + 1, t, '', { size: 11 }) : V.text(k ? 76 : 28, y + 1, t, '', { size: 11.5 })); ws.forEach(([i, lab]) => { o += V.text(392, y + 1, lab, 'b', { a: 'end', size: 11.5 }) + V.rect(400, y - 14, 72, 20, 'f-fill2 ink') + V.code(436, y, v(i), 'b', { a: 'middle', size: 11 }) + V.text(480, y + 1, say[i], 'mut', { size: 11 }); if (t) o += V.path(`M270,${y0 - 3} C310,${y0 - 3} 320,${y - 4} 356,${y - 4}`, 'mut'); y += 24; }); y += 8; }); return V.svg(y - 12, o);
  },
  /* after the first answer: the frame of a finished clause under two choice points */
  frStay: () => {
    const r = rec('owners'), f = r.frames[r.frames.findIndex((q) => q.op === 'stop')], newest = f.stack.at(-1), kept = f.stack.find((q) => q.how === 'kept'), hs = f.stack.map((q) => 26 + q.size * 5), low = 52 + hs.reduce((a, b) => a + b, 0), x = 190, pos = new Map(); let o = V.label(20, 18, 'the state after the first answer');
    [['E', f.e], ['B', f.b], ['CP', f.cp]].forEach(([n, v], i) => { o += V.text(40, 66 + i * 24, n, 'b', { a: 'end', size: 12 }) + V.rect(48, 52 + i * 24, 60, 19, 'f-paper ink') + V.code(78, 65 + i * 24, String(v), '', { a: 'middle', size: 11 }); });
    let y = low; f.stack.forEach((q, i) => { y -= hs[i]; pos.set(q.at, y); const env = q.kind === 'env'; o += V.rect(x, y, 210, hs[i], env ? 'f-paper mut dash' : 'f-fill2 ink') + V.text(x - 6, y + hs[i] - 3, q.at, 'mut', { a: 'end', size: 10.5 }) + V.text(x + 8, y + 17, `${env ? 'environment of' : 'choice point for'} ${q.pred}`, 'b', { size: 12 }) + V.text(x + 8, y + 34, env ? 'Y1 = C, Y2 = P' : `next ${q.next}, E ${f.words.get(q.at + 2)}, CP ${f.words.get(q.at + 3)}`, 'mut', { size: 11 }); });
    o += V.line(x - 30, y, x + 240, y, 'acc', { sw: 1.8 }) + V.text(x - 6, y - 5, newest.at + newest.size, 'acc b', { a: 'end', size: 10.5 }) + V.text(x + 8, y - 7, 'the next frame begins here', 'acc b', { size: 12 });
    f.stack.filter((q) => q.kind === 'choice').forEach((q, i) => { const a = pos.get(q.at) + 30, b = pos.get(kept.at) + 34 - i * 8, d = 440 + i * 26; o += V.path(`M400,${a} H${d} V${b} H406`, 'acc', { arrow: 'ara', sw: 1.4 }); }); ['Both choice points refer to', 'this environment. Going back', 'means going on in this body.'].forEach((t, i) => { o += V.text(484, pos.get(kept.at) + 8 + i * 16, t, '', { size: 12 }); }); return V.svg(low + 8, o);
  },
};
