// figs/07.js: the static figures and printed traces of Chapter 7, from the compiler and the machine themselves.
const MAP7 = 'next(red, green).\nnext(red, blue).\nnext(green, red).\nnext(green, blue).\nnext(blue, red).\nnext(blue, green).\nmap(A,B,C,D,E) :- next(A,B), next(A,C), next(B,C), next(B,D), next(C,D), next(D,E).';
const TRIP = 'trip(anna, stay(oslo, date(D, march)), D)', VISIT = 'visit(anna, date(D, march), D)', ASK = 'visit(Who, date(24, M), D)';
const T7 = (s) => L.parseTerm(s).term, num = (n, w) => n.toLocaleString('en-US').padStart(w), rawOf = (t) => L.show(t, { deref: false });
const listing = (c, n, o = {}) => Wam.disassemble(c.code, n, { from: c.from, ...o });
const facts = (Kind) => { const m = new Kind(L.parseProgram(MAP7), L.parseQuery('map(A,B,C,D,E)').goals); let n = 0; while (m.next()) n++; return { n, attempts: m.attempts, written: m.mem.written, query: m.start }; };
const lineOf = (l, n) => `${Wam.registerName(l.reg, n)} = ${l.parts ? rawOf(L.cmp(l.term.name, ...l.parts.map((t) => t.reg ? L.mkvar(Wam.registerName(t.reg, n)) : t))) : rawOf(l.term)}`;
module.exports = {
  wamData: () => ({ MAP7, TRIP, VISIT, ASK, facts }),                                            // for the checks
  wamMap: () => { const a = facts(Cells.Machine), b = facts(Wam.Facts), row = (t, x, y) => t.padEnd(18) + num(x, 13) + num(y, 17); return ['colour the map    facts copied   facts compiled', row('head attempts', a.attempts, b.attempts), row('answers', a.n, b.n), row('cells written', a.written, b.written)].join('\n'); },
  wamAppend: () => listing(Wam.compileHead(T7('append([H|T], L, [H|R])')), 3),
  wamCaller: () => listing(Wam.compileGoal(T7(ASK)), 3),
  wamTripHead: () => listing(Wam.compileHead(T7(TRIP)), 3),
  wamTripGoal: () => listing(Wam.compileGoal(T7(TRIP)), 3),
  wamTripLines: () => Wam.flatten(T7(TRIP).args).lines.map((l) => lineOf(l, 3)).join('\n'),
  wamTidy: () => {                                                // a gap on the right where an instruction has gone
    const c = Wam.compileHead(T7(TRIP)), z = listing(Wam.tidy(c, 3), 3).split('\n'), w = 34; let j = 0; const rows = Wam.disassemble(c.code, 3).split('\n').map((x, i) => (x.padEnd(w) + (c.code[i][0] === 'get_variable' ? '' : z[j++])).trimEnd()); if (j !== z.length) throw new Error('tidy has changed'); return ['one register for each'.padEnd(w) + 'registers used again', ...rows].join('\n');
  },
  wamTen: () => {                                                 // head and arguments of the next goal, with a register for each variable
    const [q] = L.parseProgram('append([H|T], L, [H|R]) :- append(T, L, R).'), c = Wam.compileHead(q.head), vs = q.body[0].args, code = [...c.code, ...vs.map((v, i) => ['put_value', c.at.get(v), i + 1])]; return Wam.disassemble(code, 3, { from: [...c.from, ...vs] });
  },
  wamRun: () => {                                                 // the head's code of append, line by line
    const t = Wam.trace('append([1, 2], [3], Z)', 'append([H|T], L, [H|R])'), F = t.frames.slice(t.frames.findIndex((f) => f.handover)), cells = (f, from) => f.cells.map((c, i) => [i, `${i}: ${t.mem.say(c)}`]).filter(([i]) => i >= from).map((x) => x[1]).join('   ');
    const reg = (f) => f.regs.map((r) => `${Wam.registerName(r, 3)} = ${t.mem.say(f.x[r])}`).join(', '), mem = (f) => f.hits.map((i) => `${i}: ${t.mem.say(f.cells[i])}`).join(', '); const start = F[0], moded = (f) => /^unify|_list$/.test(t.clause.code[f.at][0]);
    return [`before: A1 = ${t.mem.say(start.x[1])}   A2 = ${t.mem.say(start.x[2])}   A3 = ${t.mem.say(start.x[3])}`, `heap:   ${cells(start, 0)}`, '', 'instruction           mode    s   registers      heap', ...F.slice(1).map((f) => `${Wam.showInstruction(t.clause.code[f.at], 3).padEnd(22)}${(moded(f) ? f.mode : '').padEnd(8)}${(moded(f) && f.mode === 'read' && f.left ? String(f.s) : '').padEnd(4)}${reg(f).padEnd(15)}${mem(f)}`.trimEnd()), '', `Z = ${t.answer[0][1]}`].join('\n');
  },
  /* the third part of appendHead, cut across both branches */
  wamPieces: () => {
    const src = Wam.appendHead.toString().split('\n').map((l) => l.trim()), want = ['if (!mem.unify(h, mem.cells[valueOf(c)])) return false;', 'r = mem.cells[valueOf(c) + 1];', 'mem.bind(c, cell(LIS, mem.top));', 'push(mem, h);', 'r = fresh(mem);']; for (const w of want) if (!src.includes(w)) throw new Error('appendHead has changed: ' + w);
    const Y = [62, 104, 146], names = ['get_list A3', 'unify_value X4', 'unify_variable X7'], left = [['a pair is there: go to its first item'], ['if (!mem.unify(h, mem.cells[valueOf(c)]))', '  return false;'], [want[1]]], right = [[want[2]], [want[3]], [want[4]]]; let o = V.label(24, 26, 'instruction') + V.label(176, 26, 'c is a pair: read mode') + V.label(456, 26, 'c is unbound: write mode');
    Y.forEach((y, i) => { o += V.rect(166, y - 22, 272, 38, 'f-paper ink') + V.rect(446, y - 22, 218, 38, 'f-paper ink') + V.code(24, y + 1, names[i], 'b', { size: 11.5 }) + V.text(24, y + 14, ['the pair [H|R]', 'H, a later occurrence', 'R, a first occurrence'][i], 'mut', { size: 10.5 }); left[i].forEach((t, j) => { o += i ? V.code(174, y + (left[i].length > 1 ? -5 + j * 14 : 1), t, '', { size: 10.5 }) : V.text(174, y + 1, t, 'mut', { size: 11.5 }); }); o += V.code(454, y + 1, right[i][0], '', { size: 10.5 }); });
    return V.svg(170, o);
  },
  /* who does what: caller, registers, head */
  wamSides: () => {
    const t = Wam.trace(ASK, VISIT), at = t.frames.findIndex((f) => f.handover), f = t.frames[at], ins = (c) => c.map((i) => Wam.showInstruction(i, 3)); let o = V.label(20, 18, 'the caller') + V.code(20, 36, ASK, 'b', { size: 11 }) + V.label(300, 18, 'registers') + V.label(456, 18, 'the clause head') + V.code(456, 36, VISIT, 'b', { size: 11 });
    const rowY = [68, 114, 160]; const col = (side, x) => { const code = side === 'caller' ? t.caller.code : t.clause.code, text = ins(code); let part = 0; const groups = []; code.forEach((c, i) => { if (!c[0].startsWith('unify')) groups.push([]); groups.at(-1).push([c, text[i]]); }); return groups; };
    const left = col('caller'), right = col('head'); let y = 66; const ys = []; for (let i = 0; i < 3; i++) { ys.push(y); const h = Math.max(left[i].length, right[i].length) * 15; left[i].forEach(([c, s], j) => { o += V.code(20, y + j * 15, s, j ? '' : 'b', { size: 11 }); }); right[i].forEach(([c, s], j) => { o += V.code(456, y + j * 15, s, j ? '' : 'b', { size: 11 }); }); o += V.text(296, y + 1, `A${i + 1}`, 'b', { a: 'end', size: 12 }) + V.rect(302, y - 13, 84, 20, 'f-sel ink') + V.code(344, y + 1, t.mem.say(f.x[i + 1]), '', { a: 'middle', size: 11 }); o += V.line(226, y - 3, 272, y - 3, 'acc', { arrow: 'ara', sw: 1.5 }) + V.line(396, y - 3, 446, y - 3, 'acc', { arrow: 'ara', sw: 1.5 }); y += h + 14; }
    o += V.text(249, 52, 'put', 'acc b', { a: 'middle', size: 13 }) + V.text(421, 52, 'get', 'acc b', { a: 'middle', size: 13 }) + V.line(20, y - 8, 660, y - 8, 'hair') + V.label(20, y + 10, 'heap when the head begins'); f.cells.forEach((c, i) => { const x = 20 + i * 92; o += V.rect(x, y + 32, 92, 22, 'f-paper ink') + V.text(x + 3, y + 28, i, 'mut', { size: 10 }) + V.code(x + 46, y + 47, t.mem.say(c), '', { a: 'middle', size: 11 }) + (f.names.has(i) ? V.code(x + 89, y + 28, f.names.get(i), 'mut', { a: 'end', size: 10.5 }) : ''); }); return V.svg(y + 60, o);
  },
  /* a nested term, its registers and the two orders */
  wamNested: () => {
    const t = T7(TRIP), lay = V.termTree(t, L, { x: 16, y: 40, gapY: 48, gapX: 18 }), n = 3, { lines } = Wam.flatten(t.args), regOf = new Map(lines.map((l) => [l.term, l.reg])); let o = V.label(24, 18, 'the term') + lay.svg; const seen = new Set();
    for (const nd of lay.nodes) if (regOf.has(nd.d.t) && nd.depth === 1 || (nd.d.t.type === 'cmp' && regOf.has(nd.d.t))) { const r = nd.depth === 1 ? [1, 2, 3][nd.parent.kids.indexOf(nd)] : regOf.get(nd.d.t); seen.add(r); o += V.text(nd.x + nd.w / 2 + 2, nd.y - 6, Wam.registerName(r, n), 'acc b', { size: 11 }); }
    const col = (x, title, sub, list) => { o += V.label(x, 18, title) + V.text(x, 34, sub, 'mut', { size: 11 }); list.forEach((l, i) => { const y = 62 + i * 26; o += V.text(x + 8, y, i + 1, 'mut', { a: 'end', size: 11 }) + V.code(x + 16, y, lineOf(l, n), l.reg > n ? 'acc b' : '', { size: 11 }); }); }; const inner = lines.slice(n).reverse();
    col(316, 'the clause head', 'from the outside in', lines); col(506, 'the caller', 'from the inside out', [...inner, ...lines.slice(0, n)]); return V.svg(196, o);
  },
};
