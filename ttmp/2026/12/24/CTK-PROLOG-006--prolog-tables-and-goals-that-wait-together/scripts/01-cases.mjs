// Tables and goals that wait in one program. Each question has the answers that it must have.
import { pathToFileURL } from 'node:url';
const { prolog } = await import(pathToFileURL(process.argv[2] + '/apps/prolog/src/index.ts').href);
const program = `
:- table path/2, same/2, late/1, open/2, cond/1, len/2, twice/1, two/2.
edge(a,b). edge(b,c). edge(c,a). edge(c,d).
path(X,Y) :- path(X,Z), edge(Z,Y).
path(X,Y) :- edge(X,Y).
same(X,Y) :- dif(X,Y), same(X,Z), edge(Z,Y).
same(X,Y) :- dif(X,Y), edge(X,Y).
late(X) :- freeze(X, X \\== c), late(Y), edge(Y,X).
late(a).
open(X,Y) :- dif(X,Y).
cond(X) :- dif(f(X),f(1)), X = 2.
cond(X) :- dif(p(X,Y),p(1,2)), Y = 3.
two(X,Y) :- freeze(X, two_(Y)), two(Z,_), edge(Z,X).
two(a,b).
two_(Y) :- path(a,Y).
chain(X) :- freeze(X, Y = 1), freeze(Y, fail), path(a,X).
twice(X) :- freeze(Y, freeze(X, X \\== b)), twice(Z), edge(Z,X), Y = 1.
twice(a).
bill(T) :- shift(p(5)), T = 1.
rest(X, R) :- reset(bill(_), p(5), R), !, X = 0.
rest(1, none).
cut(X) :- reset(bill(_), p(X), _), !.
cut(none).
`;
const cases = [
  ['freeze(Q, Q \\== b), path(a, Q)', 'Q = c ; Q = a ; Q = d'],
  ['freeze(Q, Q \\== b), path(a, Q), path(a, R), R == b', 'Q = c, R = b ; Q = a, R = b ; Q = d, R = b'],
  ['dif(Q, c), path(Q, Q)', 'Q = b ; Q = a'],
  ['findall(X-Y, same(X,Y), L), length(L, N), findall(X-Y, ( path(X,Y), X \\== Y ), K), msort(L, M), msort(K, M)', 'N = 9'],
  ['late(X)', 'X = a ; X = b'],
  ['two(X,Y), X == b, Y == d', 'X = b, Y = d'],
  ['chain(X)', ''],
  ['twice(X)', 'X = a'],
  ['cond(2)', 'yes'],
  ['cond(X), ( var(X) -> Y = free ; Y = X )', 'Y = 2 ; Y = free'],
  ['open(X, Y)', 'error conditional_answer'],
  ['open(1, Y), Y = 2', 'error conditional_answer'],
  ['open(1, 2)', 'yes'],
  ['freeze(X, X \\== 5), cut(X)', 'X = none'],
  ['freeze(R, R == none), rest(X, R)', 'R = none, X = 1'],
];
const engines = (process.argv[3] ?? 'wasm,mid').split(',');
let bad = 0;
for (const collect of process.argv[4] ? [process.argv[4] === 'stress' ? 'stress' : true] : [true, 'stress']) for (const engine of engines) {
  const p = prolog.open(program, { engine, compile: { collect }, write: () => {} });
  for (const [goal, expect] of cases) {
    const out = []; let error;
    try { for (const a of p.query(goal)) { out.push(a.text ?? String(a)); if (out.length > 12) break; } } catch (e) { error = e.message; }
    const show = expect.match(/[A-Z]\w*(?= =)/g) ?? [], text = error ? 'error ' + error : out.map(t => t.split(', ').filter(x => show.includes(x.split(' ')[0])).join(', ') || 'yes').join(' ; ');
    const sorted = s => s.split(' ; ').sort().join(' ; '), ok = expect.startsWith('error') ? text.includes(expect.slice(6)) : sorted(text) === sorted(expect);
    if (!ok) { bad++; console.log(engine, collect, '?-', goal, '\n     is ', text.slice(0, 260), '\n     not', expect); }
  }
}
console.log(bad ? `${bad} wrong` : 'all right', `(${cases.length} questions, ${engines}, with and without a collection at every call)`);
