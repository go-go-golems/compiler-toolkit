# The engines beside SWI-Prolog and Trealla

These scripts give two Prolog systems, compiled to WebAssembly, the goals and programs that the book's own checks use. They are not part of `npm test`, because the packages are no dependencies of this repository. Install them for a run without touching the lock file: `npm install --no-save swipl-wasm@8.3.1 trealla@0.30.1` (SWI-Prolog 10.1.21 and Trealla 0.35.1).

| Command in this folder | What it compares | Result |
| --- | --- | --- |
| `node table-swi.mjs` | The 210 goals of `Prolog.TABLE` and the outcomes that the standard asks for | 191 agree |
| `node table-trealla.mjs` | The same goals without the eight about modules | 184 of 202 agree |
| `node programs.mjs 4000 0` | Random programs: control, nested terms, clauses that are added and removed. All answers, their order, and the error at the end | 14,453 programs, 1 difference |

A row of the table follows the standard, so read what a script prints before you change one. Most of the rows on which SWI-Prolog differs are known departures, such as the order of `1` and `2.0`.

A difference between random programs is not always an error of the book. Three causes have turned up so far:

- A term that contains itself. What happens then depends on SWI-Prolog's flag `occurs_check`.
- `catch((X = 1, throw(b(2))), b(X), true)`. SWI-Prolog compares the ball with the catcher before it undoes the bindings of the goal, and does not catch it. The standard, Trealla and the book catch it with `X = 2`.
- An error in SWI-Prolog 10.1.21. With `k(4, 5).` and `t(X) :- ( X = 2, Z = 3 -> true ; true ), k(Z, Z).` the goal `t(1)` succeeds there. Trealla and the book fail.
