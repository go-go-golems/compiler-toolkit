# Trials for "Logic engines on Mid: an implementation guide"

These are the trial implementations behind the [guide](https://claude.ai/artifact/H9JAkUrroZdcnhQ7cYgZff). Each one shows that an approach from the guide works, and what it costs. They are for reading, running and taking apart, and none of them is finished: the gaps are listed below.

The zip holds two things:

- `compiler-toolkit/` is the workspace, `main` at `7bb25562` (with #137) and all trials on top. The scripts that check and measure them are in `compiler-toolkit/trials/`. Left out: `node_modules`, and `ttmp` except for the ticket CTK-LOGIC-001.
- `patches/` holds the same changes as commits, one for each trial and a last one for the scripts.

## Run a trial

This needs Node 22.18 or newer.

```sh
cd compiler-toolkit
npm ci
node --stack-size=4000 --conditions=ctk-source trials/datalog/examples.ts
```

Most scripts take less than half a minute. These take one to two minutes: `updates`, `removal`, `best-values-mid`, `conformance`, `rv32`, `control-random`, `collector-random`.

## What is where

Every script begins with a comment that says what it does and which section of the guide it belongs to.

| Package | Guide | Changed in `apps/` | Scripts in `trials/` |
|---|---|---|---|
| D1 delta first | 6 | nothing, the strategy is in the script | `datalog/delta-first` |
| D2 updates in Mid | 6 | `datalog/src/mid.ts` | `datalog/updates`, `datalog/update-example` |
| D3 negation | 7 | parser, resolve, plan, execute, incremental, demand, components, mid | `datalog/negation`, `datalog/examples` |
| D4 min and max | 7 | parser, resolve, relation, execute, incremental, components, mid | `datalog/best-values`, `datalog/best-values-mid` |
| D5 removal by height | 8 | plan, execute, incremental | `datalog/removal`, `datalog/examples` |
| P1 RV32 engine | 12 | nothing, the engine is in the script | `prolog/rv32` |
| P3 and P4 `call/N`, `catch/3`, `findall/3`, errors | 13 | `prolog/src/library.ts`, clauses, compile, machine | `prolog/control`, `prolog/control-random`, `prolog/conformance`, `prolog/long-loops` |
| P6 clauses that change | 14 | `prolog/src/library.ts`, clauses, compile, machine | `prolog/stored-clauses`, `prolog/control`, `prolog/control-random` |
| P7 garbage collection | 15 | `prolog/src/collect.ts`, compile, machine | `prolog/collector`, `prolog/collector-random`, `prolog/collector-speed`, `prolog/what-stays` |
| trace of the calls | 10, 11 | compile, machine (option `trace`) | `prolog/trace`, `prolog/memory`, `prolog/generated-code` |

`prolog/programs.ts` is the shared part of the Prolog scripts. `scratch/` holds four throwaway scripts from the search for two mistakes.

Not tried at all: D6, D7, P2, P5, P8, P9 and P10.

## What is missing

- **D1:** the strategy is not in `plan.ts`, so the database still uses the old one.
- **D2:** a full relation stops the program, and a removal needs a new start.
- **D4:** questions about such a relation are refused. In Mid there is no update when a later group has read a value that then improves.
- **D5:** there is no limit after which it gives up and starts again.
- **P1:** in `apps/prolog/src` the engine would make `tsc` complain about two unused names in `packages/backend/src/rv32`.
- **P3:** only `call/1` to `call/3`. `call(1)` and `call((fail, 1))` are not type errors yet.
- **P4:** copying a term that contains itself fills the side area and stops the program.
- **P6:** no `asserta/1`. Clauses written in the program for a dynamic predicate are not put into the store. Removed clauses stay in the list, so long runs get slower.
- **P7:** the marking stack has a fixed size, and there is no resource error. `findall/3` and stored clauses copy without collecting first.
- The scripts use the textbook's reader. The trials add no tests to the two apps.

## Three tests of the apps fail

Each one expects something that a trial changes, so they need new expectations, not a fix:

- `incremental.test.ts`, two tests: they expect a removal to be a `rebuild`. With D5 it is a `repair`.
- `programs.test.ts`, "what the experiment does not do is refused…": one of its nine examples is a cut inside `( ; )`. With P3 it compiles.

## Take the changes into a checkout

```sh
git switch -c trials 7bb25562
git am /path/to/logic-engine-trials/patches/*.patch
```
