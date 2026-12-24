// The coordinator's check: an error that is caught inside of a findall/3 must leave the answers so far. 9 goals on three engines, normal
// and with a collection at every call. At 4609b34 48 of the 54 runs are wrong.
//   node --conditions=ctk-source --stack-size=4000 scripts/17-errors-inside-findall.mjs WORKTREE
import { pathToFileURL } from 'node:url';
const { prolog } = await import(pathToFileURL(`${process.argv[2]}/apps/prolog/src/index.ts`).href);
const P = `q(1). q(2). q(3).
c(X) :- catch(( X = 1 ; X = 2 ; throw(oops) ), oops, X = 3).
d(X) :- catch(( q(X) ; throw(f(big, [term, 1, 2, 3])) ), f(_, L), X = L).
e(X) :- catch(( q(X), ( X < 3 -> true ; Y is X + a, X = Y ) ), error(E, _), X = E).
`;
const cases = [
  ['findall(X, catch((X = 1 ; X = 2 ; throw(oops)), oops, X = 3), L)', '[1,2,3]'], ['findall(X, c(X), L)', '[1,2,3]'], ['findall(X, d(X), L)', '[1,2,3,[term,1,2,3]]'],
  ['findall(X, e(X), L)', '[1,2,type_error(evaluable,a/0)]'], ['findall(X - Y, (c(X), c(Y)), L)', '[1-1,1-2,1-3,2-1,2-2,2-3,3-1,3-2,3-3]'], ['findall(M, (q(X), findall(X - Y, c(Y), M)), L)', '[[1-1,1-2,1-3],[2-1,2-2,2-3],[3-1,3-2,3-3]]'],
  ['findall(X, (c(X) ; X = 4), L)', '[1,2,3,4]'], ['findall(X, (catch((q(X) ; throw(a)), a, fail) ; X = 4), L)', '[1,2,3,4]'], ['catch(findall(X, (q(X) ; throw(a)), _), a, true), findall(X, q(X), L)', '[1,2,3]'],
];
let bad = 0;
for (const engine of ['wasm', 'mid', 'native']) for (const collect of [true, 'stress']) {
  const program = prolog.open(P, { engine, compile: { collect } });
  for (const [goal, want] of cases) {
    let got; try { const a = program.query(goal).first(); got = a ? /(?:^|, )L = (.*?)(?:, [A-Z]\w* = .*)?$/.exec(String(a))?.[1] ?? String(a) : 'no'; } catch (e) { got = e.message; }
    if (got.replace(/ /g, '') !== want) { bad++; if (bad < 12) console.log(`${engine} ${collect}: ${goal}\n   want ${want}\n   got  ${got}`); }
  }
}
console.log(`${bad} differences`);
