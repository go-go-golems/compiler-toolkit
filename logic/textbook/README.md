# Building Logic Engines

An executable textbook in twenty chapters: Prolog and Datalog engines, built from the ground up. Every listing, figure, interactive and playground runs the engine files in [lib](lib/), and every claim that a reader reasons with has an assertion in [checks](checks/).

From the repository root, run `npm ci` and `npm run build -w logic/textbook`, then open `logic/textbook/dist/index.html`. `npm test -w logic/textbook` builds the page and runs the checks of all chapters (about a minute with `CTK_TEST_JOBS=2`).

## The parts

| Folder | What it holds |
| --- | --- |
| `chapters/N.md` | The text. Markers such as `<!-- code:lib/08.js#eng-call -->`, `<!-- fig:… -->` and `<!-- sketch:08/fill -->` are filled in by the build. |
| `lib/NN.js`, `lib/NN.md` | The engine that chapter N adds, and its notes: data, invariants, where to extend, what is left out on purpose. |
| `sketches`, `playgrounds`, `figs` | Interactives, the sandbox of each chapter, and generated figures. |
| `checks/NN.js` | The chapter's numbers and claims, and its engine against another one on random programs. |
| `harness` | The build, browser tests (`shoot.py`, `open.py`, with Playwright for Python) and the PDF. |
| [`harness/oracle`](harness/oracle/README.md) | The engines beside SWI-Prolog and Trealla. |
| `review` | One student review for each chapter, written by an agent. The chapters were revised once after it. |

Read [AUTHOR.md](AUTHOR.md) before editing a chapter.

## The engines as a reference

`require('@go-go-golems/ctk-logic-textbook/engines')(9)` loads the engines up to Chapter 9 as globals (`L`, `Control`, `Prolog`, `Engine`, `Index`, …). They are slow and plain on purpose. A compiler can be checked against them:

- `Prolog.TABLE` has 210 goals with the outcome that the standard asks for, and `Prolog.conform(ask)` runs them on any engine.
- `Index.load(program, query)` gives resolved clauses and a machine that delivers all answers in order.
