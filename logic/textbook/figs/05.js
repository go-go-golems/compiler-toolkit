// figs/05.js: the static figures and printed traces of Chapter 5, from the system of lib/05.js.
const P5 = Prolog, W5 = (t) => P5.writeq(t, { name: (v) => v.name });
// The system of Chapter 4 behind the interface of the conformance table: its reader, its built-ins, this chapter's text of answers.
const chapter4 = (program, goal) => {
  const out = { answers: [], end: 'more', output: '' }; let q, m;
  try {
    q = Control.parseQuery(goal); m = new Control.Machine(Control.parseProgram(program), q.goals);
    while (out.answers.length < 6) { if (m.goals === null && !m.backtrack()) { out.end = 'finished'; break; } while (m.goals && m.steps < 20000) if (!m.step()) { out.end = 'finished'; break; } if (out.end === 'finished') break; if (m.goals) { out.end = 'stopped'; break; } out.answers.push(P5.answerText(P5.bindings(q.vars, q.vars))); }
  } catch (e) { out.end = 'error'; if (e instanceof Control.Ball) { const t = L.deref(e.term), k = t.type === 'cmp' && t.name === 'error' ? t.args[0] : t; out.error = P5.writeq(k, { name: P5.naming() }); } else out.error = 'syntax_error'; }
  return P5.outcome(out);
};
const CARELESS5 = ['1 - (2 - 3)', '- (1)', '- (a, b)', '1 - -1', "likes(tom, 'Tom')"];
class Careless5 extends P5.Writer { brackets(s) { return s; } join(a, b) { return a + b; } name(s) { return s; } prefixed(n, s) { return n + s; } }
const run5 = (text) => {
  const t = P5.traceParse(text), next = (f) => f.at < t.tokens.length ? t.tokens[f.at].text : 'the end', out = ['expr(max)         next token   what happens'];
  for (const f of t.frames) out.push(`${('  '.repeat(f.depth) + `expr(${f.max})`).padEnd(18)}${next(f).padEnd(13)}${f.event === 'call' ? 'begins' : f.event === 'operator' ? `${f.term} has priority ${f.priority} and becomes the left argument of ${next(f)}` : `returns ${f.term}`}`);
  return out.join('\n');
};
const MOD5 = ':- use_module(routes).\nstart(a).\ntrip(R) :- start(X), route(X, R).\n\n:- module(routes, [route/2]).\nedge(a, b).   edge(b, c).\nstart(none).\nroute(X, [X, Y]) :- edge(X, Y).\nroute(X, [X|R]) :- edge(X, Y), route(Y, R).';
module.exports = {
  chapter4, MOD5,
  langtrees: () => {                                  // the two trees for 1 - 2 - 3, with the priorities
    if (P5.canonical(P5.parse('1 - 2 - 3')) !== '-(-(1,2),3)') throw new Error('unexpected tree');
    const node = (x, y, s, p, cls = '') => V.rect(x - 30, y - 15, 60, 22, `f-paper ${cls || 'ink'}`, { sw: cls ? 2 : 1 }) + V.code(x - 12, y + 1, s, 'b ' + cls, { a: 'middle', size: 14 }) + V.text(x + 24, y, p, cls || 'mut', { a: 'end', size: 11 });
    const edge = (x1, y1, x2, y2, t, cls = 'ink') => V.line(x1, y1 + 7, x2, y2 - 15, cls, { sw: cls === 'acc' ? 2 : 1.2 }) + V.text((x1 + x2) / 2 + (x2 < x1 ? -10 : 10), (y1 + y2) / 2 - 2, t, cls === 'acc' ? 'acc b' : 'mut', { a: x2 < x1 ? 'end' : 'start', size: 11 });
    const tree = (x, right) => { const a = [x, 48], l = [x - 70, 108], r = [x + 70, 108], s = right ? r : l, t = right ? l : r, c = [s[0] - 50, 168], d = [s[0] + 50, 168], hot = right ? 'acc' : undefined; return edge(...a, ...l, '≤ 500') + edge(...a, ...r, '≤ 499', hot) + edge(...s, ...c, '≤ 500') + edge(...s, ...d, '≤ 499') + node(...a, '-', 500) + node(...s, '-', 500, hot) + node(...t, right ? 1 : 3, 0) + node(...c, right ? 2 : 1, 0) + node(...d, right ? 3 : 2, 0); };
    return V.svg(188, V.label(30, 20, 'allowed') + tree(180, false) + V.label(360, 20, 'not allowed') + tree(480, true));
  },
  langparse: () => run5('a :- b, c'),                 // every call of expr
  langprefix: () => run5('\\+ (a, b)'),
  langcareless: () => {                               // what a careless writer makes of five terms
    const out = ['term (canonical)       careless text      read again as          writeq'];
    for (const s of CARELESS5) { const t = P5.parse(s), c = new Careless5().term(t); let b; try { b = P5.canonical(P5.parse(c), { name: (v) => v.name }); } catch { b = 'a syntax error'; } if (b === P5.canonical(t)) throw new Error('not a problem: ' + s); out.push(`${P5.canonical(t).padEnd(23)}${c.padEnd(19)}${b.padEnd(23)}${P5.writeq(t)}`); }
    return out.join('\n');
  },
  langquotes: () => {
    const goals = ['X = "abc"', 'member(X, "abc")', 'atom_length("abc", X)'], out = ['flag'.padEnd(9) + goals.map((g) => g.padEnd(27)).join('').trimEnd()];
    for (const f of ['codes', 'chars', 'atom', 'string']) out.push(f.padEnd(9) + goals.map((g) => { const r = P5.run(':- use_module(library(lists)).', g, { flags: { double_quotes: f } }); return (r.error ? r.error.replace(/^error\((.*),_A\)$/, '$1').replace(/\(atom,.*/, '(atom, …)') : r.answers.join(' ; ') || 'no').padEnd(27); }).join('').trimEnd());
    return out.join('\n');
  },
  langmodules: () => new P5.System().load(MOD5).program.map((c) => P5.listing(c)).join('\n'),
  langtable: () => {
    const a = P5.conform(P5.runner()), b = P5.conform(chapter4), groups = [...new Set(P5.TABLE.map((r) => r.group))], n = (t, g) => t.filter((r) => r.ok && (!g || r.group === g)).length, line = (g, ...v) => g.padEnd(14) + v.map((x) => String(x).padStart(14)).join('');
    return [line('group', 'rows', 'this chapter', 'Chapter 4'), ...groups.map((g) => line(g, P5.TABLE.filter((r) => r.group === g).length, n(a, g), n(b, g))), line('all', P5.TABLE.length, n(a), n(b))].join('\n');
  },
};
