// What the textbook's machine of Chapter 9 says to 50 goals about clauses that change.  node --conditions=ctk-source 31-reference.ts [GOAL …]
import { Index, Prolog, reference } from '../../../../../../apps/prolog/test/reference.ts';
const solve = (globalThis as any).Index.solve;
const P = ':- dynamic(p/1).\n:- dynamic(z/0).\np(1). p(2). p(3).\ns(1). s(2).\n';
const goals = process.argv.slice(2).length ? process.argv.slice(2) : [
 'assertz(_)','assertz(4)','assertz((foo :- 4))','assertz((foo :- X, 4))','assertz((atom(_) :- true))','assertz(s(3))','assertz((_ :- foo))','assertz((4 :- foo))','assertz((foo :- X)), clause(foo, B)','assertz((foo(X) :- X -> true ; Y)), clause(foo(A), B)',
 'clause(X, B)','clause(4, B)','clause(f(_), 5)','clause(atom(_), B)','clause(s(_), B)','clause(p(X), B)','clause(nope, B)', 'clause(4, 5)',
 'retract((x :- in_win(_)))','retract((atom(_) :- X == 1))','retract(X)','retract(4)','retract(p(X)), X >= 2','retract(s(1))','retract((4 :- X))',
 'z','nope','p(X), assertz(p(9))','retract(p(X)), retract(p(2))','p(X), retract(p(3))','retractall(p(_)), p(X)','retractall(q9(_)), q9(X)','retractall(s(1))','retractall(X)','dynamic(foo/3), foo(1,2,3)','dynamic(X)','dynamic(foo)','dynamic(foo/a)','dynamic(foo/(-1))','dynamic(s/1)','dynamic(atom/1)','dynamic((a1/1, b1/2)), a1(X)',
 'abolish(p/1), p(X)','catch(( member(X, [1,2]), assertz(p(X)), X = 2, throw(e) ), e, findall(Y, p(Y), L))','findall(X, retract(p(X)), L), \\+ p(_)','assertz(p(X)), p(foo), assertz((p(7) :- !)), assertz(p(8)), findall(Y, p(Y), L)','assertz((c(X) :- X = 1, !)), assertz(c(2)), findall(Y, c(Y), L)',
 'assertz((d(X) :- ( X = 1, ! ; X = 2 ))), assertz(d(3)), findall(Y, d(Y), L)','assertz((d(X) :- \\+ !, X = 1)), assertz(d(3)), findall(Y, d(Y), L)','assertz((foo :- 1 ; true)), foo'];
for (const g of goals) { let r: any; try { r = solve(P, g, { answers: 10 }); } catch (e: any) { r = { threw: e.term ? 'ball' : e.message }; } console.log(g.padEnd(70), JSON.stringify({ a: r.answers, end: r.end, error: r.error, threw: r.threw })); }
