# Logic engines

How do the engines behind Prolog and Datalog work, and what does each design decision cost? The textbook builds them one at a time, from unification to tabling and incremental maintenance. Its engines are plain on purpose, so that a compiler can be checked against them.

| Project | Build | Open under logic/ |
| --- | --- | --- |
| [Building Logic Engines](textbook/README.md) | `npm run build -w logic/textbook` | `textbook/dist/index.html` |

The compilers are [applications](../apps/README.md): [Datalog](../apps/datalog/README.md), [Prolog](../apps/prolog/README.md) (an experiment that is compared with the book's machine), [miniKanren](../apps/minikanren/README.md) and [equality saturation](../apps/egraph/README.md).
