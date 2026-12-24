// figs/19.js: the static figures and printed runs of Chapter 19, all from lib/19.js.
const INC = () => globalThis.Incremental, ic_e = (es, rel = 'edge') => es.map((e) => `${rel}(${e[0]},${e[1]}).`).join('\n') + '\n', IC_RING = ['ab', 'bc', 'ca', 'cd'];
const IC_PATH = 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n', IC_TRUST = 'trusted(X) :- root(X).\ntrusted(Y) :- trusted(X), signs(X,Y).\n';
const ic_fact = (f) => Datalog.showRow(f.rel, f.row), ic_body = (e) => e.rule.body.map((g) => Datalog.showGoal(g, e.env)).join(', '), ic_sign = (n) => (n > 0 ? '+' : '−') + Math.abs(n);
module.exports = {
  // edge(s,a) arrives: every round with its delta and its rule matches
  inc_insert_run: () => {
    const I = INC(), s = I.start(ic_e(IC_RING) + IC_PATH, 'delete and rederive'), r = I.record(s, 'delete and rederive', { add: ['edge(s,a)'] }), out = []; const known = new Set();
    let any = true; for (const e of r.events) { if (e.kind === 'round') { if (!any) out.push('   nothing matches: stop'); any = false; out.push(`round ${e.n}, delta = ${Object.entries(e.changes).flatMap(([rel, rows]) => rows.map((row) => ic_fact({ rel, row }))).join(' ')}`); } else if (e.kind === 'match') { any = true; const f = ic_fact({ rel: 'path', row: e.row }), nw = r.won.includes(f) && !known.has(f); known.add(f); out.push(`   rule ${e.rule.n}  ${(e.version.join(', ')).padEnd(11)} ${ic_body(e).padEnd(24)} gives ${f}   ${nw ? 'new' : 'known already'}`); } }
    if (!any) out.push('   nothing matches: stop'); return [...out, '', `${r.cost.matches} rule matches, ${r.won.length - 1} new path rows`].join('\n');
  },
  // the rows that begin with s, before and after edge(s,a) is deleted: rows with counts, lines for rule matches
  inc_circle: () => {
    const I = INC(), s = I.start(ic_e([...IC_RING, 'sa']) + IC_PATH, 'count proofs'), counts = () => Object.fromEntries('abcd'.split('').map((c) => [c, s.counts.get('path').get(JSON.stringify(['s', c])) || 0])), before = counts(); I.methods['count proofs'](s, I.effective(s.program, s.db, { remove: ['edge(s,a)'] })); const after = counts(); let o = '';
    const at = { a: [0, 30], b: [130, 30], c: [130, 130], d: [0, 130] }, side = (x0, title, n, cut) => {
      o += V.label(x0, 18, title); const X = (c) => x0 + 20 + at[c][0], Y = (c) => 20 + at[c][1], W = 82, box = (c) => { o += V.rect(X(c), Y(c), W, 24, 'f-paper ' + (cut ? 'acc' : 'ink'), { sw: cut ? 1.6 : 1 }) + V.code(X(c) + 8, Y(c) + 16, `path(s,${c})`, '', { size: 11.5 }) + V.text(X(c) + W + 5, Y(c) + 16, n[c], 'b' + (cut ? ' acc' : ''), { size: 13 }); };
      const arr = (d, cls = 'ink', m = true) => { o += V.path(d, cls, { arrow: m, sw: 1.2 }); };
      if (!cut) { arr(`M${X('a') + 30},${Y('a') - 14} V${Y('a') - 1}`); o += V.code(X('a') + 24, Y('a') - 6, 'edge(s,a)', 'mut', { size: 10.5, a: 'end' }); }
      arr(`M${X('a') + W + 16},${Y('a') + 12} H${X('b') - 2}`); arr(`M${X('b') + 40},${Y('b') + 24} V${Y('c') - 2}`); arr(`M${X('c') + 14},${Y('c')} L${X('a') + 62},${Y('a') + 26}`); arr(`M${X('c')},${Y('c') + 12} H${X('d') + W + 17}`);
      o += V.code(X('a') + W + 6, Y('a') - 5, 'edge(a,b)', 'mut', { size: 10.5 }) + V.code(X('b') + 46, Y('b') + 66, 'edge(b,c)', 'mut', { size: 10.5 }) + V.code(X('a') + 24, Y('a') + 74, 'edge(c,a)', 'mut', { size: 10.5 }) + V.code(X('d') + W + 5, Y('d') + 38, 'edge(c,d)', 'mut', { size: 10.5 }); 'abcd'.split('').forEach(box);
    };
    side(30, 'before', before, false); side(370, 'after edge(s,a) has gone', after, true); return V.svg(200, o + V.line(340, 10, 340, 190, 'hair'));
  },
  // delete and rederive on five keys
  inc_dred_run: () => {
    const I = INC(), src = IC_TRUST + 'root(a).\n' + ic_e(['ab', 'ad', 'bc', 'bf', 'fb', 'dc', 'ce'], 'signs'), s = I.start(src, 'delete and rederive'), r = I.record(s, 'delete and rederive', { remove: ['signs(a,b)'] }), out = []; let up = null, back = [];
    for (const e of r.events) {
      if (e.kind === 'round') { if (e.up !== up) { out.push(...(up === null ? [] : ['']), e.up ? '3. continue with the rows that are back' : '1. take out every row that a lost match has given'); up = e.up; } out.push(`   ${e.up ? 'back' : 'lost'}: ${Object.entries(e.changes).flatMap(([rel, rows]) => rows.map((row) => ic_fact({ rel, row }))).join(' ')}`); }
      else if (e.kind === 'match') { const f = ic_fact({ rel: e.rule.head.rel, row: e.row }); out.push(`      ${ic_body(e).padEnd(26)} ${up ? 'gives' : 'gave '} ${f}`); }
      else if (e.kind === 'search') { if (!back.length) out.push('', '2. look for a match that still gives the row'); back.push(e); out.push(`   ${ic_fact(e).padEnd(12)} ${e.rule ? `yes: ${ic_body(e)}` : 'no'}`); }
    }
    return [...out, '', `lost for good: ${r.lost.filter((f) => /^trusted/.test(f)).join(' ')}`, `${r.cost.matches} rule matches and ${r.cost.searches} searches`].join('\n');
  },
  // times of a loop that takes changes: which entries add up to what is known at (1, round 3)
  inc_times: () => {
    const x0 = 250, y0 = 40, w = 74, h = 30; let o = V.text(x0 + 1.5 * w, 18, 'input version', 'mut', { a: 'middle' }) + V.text(x0 - 44, y0 + 2 * h + 4, 'round', 'mut', { a: 'end' });
    for (let v = 0; v < 3; v++) o += V.text(x0 + v * w + w / 2, 34, v, '', { a: 'middle', size: 12 });
    for (let r = 1; r <= 4; r++) { o += V.text(x0 - 14, y0 + (r - 1) * h + 20, r, '', { a: 'end', size: 12 }); for (let v = 0; v < 3; v++) { const here = v === 1 && r === 3, in_ = v <= 1 && r <= 3; o += V.rect(x0 + v * w, y0 + (r - 1) * h, w, h, here ? 'f-acc ink' : in_ ? 'f-fill2 ink' : 'f-paper hair') + V.text(x0 + v * w + w / 2, y0 + (r - 1) * h + 19, `(${v}, ${r})`, here ? 'f-paper b' : in_ ? '' : 'mut', { a: 'middle', size: 11.5 }); } }
    o += V.text(20, 60, 'The red time and all', '') + V.text(20, 74, 'times before it: their', '') + V.text(20, 88, 'entries add up to what', '') + V.text(20, 102, 'is known at (1, 3).', '') + V.text(500, 60, 'Not before (1, 3):') + V.text(500, 78, '(0, 4) has a later round,', 'mut') + V.text(500, 92, '(2, 1) a later input version.', 'mut') + V.text(500, 114, 'Neither of these two is') + V.text(500, 128, 'before the other.');
    return V.svg(y0 + 4 * h + 12, o);
  },
  // the four blocks of the loop for the removal of root(a), all rounds
  inc_blocks: () => {
    const J = globalThis.J19, m = J.loop([{ add: ['root(d)'] }, { remove: ['root(a)'] }]), b = J.blocks(m, m.last, { whole: true }), x = b.right + 28, note = (y, l, cls = '') => l.map((t, i) => V.text(x, y + i * 15, t, cls, { size: 12 })).join('');
    return V.svg(b.height, b.svg + note(64, ['In which round is a key known for the first time?', 'The sums over input versions 0 and 1.']) + note(144, ['What input version 2 changes: a, b and c are not', 'known any more.']) + note(232, ['How many matches for a key does each round make?', 'For a there is one from root(a) in round 1 and one', 'from c in round 4.']) + note(312, ['Every match that goes back to root(a) is lost, in', 'the round in which it was made. For d the match', 'of round 1 is left.']));
  },
  // three updates through the loop: every match with its rule version from one input version to the next
  inc_loop_run: () => {
    const I = INC(), s = I.start(IC_TRUST + 'root(a).\n' + ic_e(IC_RING, 'signs'), 'weights by round'), out = []; const show = (list) => list.map((w, r) => w && w.size ? `round ${r}: ${[...w].map(([row, n]) => `${row} ${ic_sign(n)}`).join(' ')}` : '').filter(Boolean).join('   ') || 'nothing';
    out.push('input version 0', `   known   ${show(s.before.known.get('trusted'))}`);
    [['input version 1: root(d) is added', { add: ['root(d)'] }], ['input version 2: root(a) is removed', { remove: ['root(a)'] }], ['input version 3: signs(d,b) is added', { add: ['signs(d,b)'] }]].forEach(([t, u]) => {
      const r = I.record(s, 'weights by round', u); out.push('', t); let last = 0; for (const e of r.events) { out.push(`   ${(e.round === last ? '' : `round ${e.round}`).padEnd(9)}${e.inVersions.join(', ').padEnd(12)}${e.rule.body.map((g) => Datalog.showGoal(g, e.env)).join(', ').padEnd(26)}gives ${e.row} ${ic_sign(e.n)}`); last = e.round; } out.push(`   new in known   ${show(s.now.known.get('trusted'))}`); });
    return out.join('\n');
  },
  // what each method keeps, in entries
  inc_kept: () => {
    const I = INC(), graphs = { 'the running graph': ic_e(IC_RING), 'a chain of 20 nodes': ic_e(Array.from({ length: 19 }, (_, i) => ['n' + i, 'n' + (i + 1)])), 'a dense graph': ic_e(globalThis.J19.dense.map(([a, b]) => ['n' + a, 'n' + b])) }, M = ['recompute', 'delete and rederive', 'count proofs', 'by height', 'weights by round'];
    const rows = M.map((m) => (m === 'recompute' ? 'start again' : m).padEnd(22) + Object.values(graphs).map((g) => { const s = I.start(g + IC_PATH, m); return String(I.kept(s, m).total).padStart(20); }).join('')); return [' '.repeat(22) + Object.keys(graphs).map((k) => k.padStart(20)).join(''), ...rows].join('\n');
  },
};
