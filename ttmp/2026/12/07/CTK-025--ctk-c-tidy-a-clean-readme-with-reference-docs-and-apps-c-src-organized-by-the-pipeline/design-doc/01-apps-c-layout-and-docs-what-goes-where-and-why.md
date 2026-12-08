---
Title: 'apps/c layout and docs: what goes where and why'
Ticket: CTK-025
Status: active
Topics:
    - compilers
    - architecture
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T10:43:02.228287241-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/c layout and docs: what goes where and why

## Executive summary

ctk-c's README had grown ticket by ticket to 752 lines, and `apps/c/src` was 21 files in one directory, two of them
over 2,400 lines. This ticket (1) rewrites the README as a short introduction and moves the reference material into
`apps/c/docs/`, (2) moves `src/` into one directory per stage of the pipeline, and (3) splits out of `sema.ts` and
`lower.ts` only what is self-contained and not being edited by the two ladder branches (CTK-023, CTK-024). The full
split of `sema.ts` and `lower.ts` is planned below, to be done after those branches merge. Nothing the compiler
generates changes.

## Problem

- The README mixed an introduction, a language reference, the C library's build, a design description, 230 lines of
  test results (several tables measured with a code generator that no longer exists), usage, a file table and a gap
  list. Some of it was stale: the `gcd` example still showed a block (`cont2`) that the lowering no longer emits, the
  usage text said `-O0/-O1/-O2` were "accepted, ignored" (they select mid's optimizer), a paragraph credited a data
  layout to `codegen.ts` (gone since CTK-015 phase 3), and the gap list counted 69 inline-assembly refusals and three
  bit-field tests where the CTK-018 table says 21 and four.
- `src/` gave no hint of the pipeline. Two names misled: `wasi.ts` (the interpreter engine) beside `wasi-host.ts` (the
  WASI host), and `host.ts` (the freestanding test host). Two imports ran against the pipeline: `archive.ts` (linking)
  took `walk` from `lower.ts`, and `lower.ts` took constant evaluation from `sema.ts`.

## The layout

```text
src/
  index.ts  cli.ts  diag.ts
  front/  lex.ts  pp.ts  parse.ts  ast.ts  resolve.ts
  sema/   sema.ts  types.ts  tast.ts  const.ts (new)
  link/   link.ts  archive.ts
  lower/  lower.ts
  run/    interp.ts (was wasi.ts)  test-host.ts (was host.ts)  wasi-host.ts  native.ts  rv32emu.ts  memdir.ts  midfile.ts
```

What goes where, and why:

- **Top level: `index.ts`, `cli.ts`, `diag.ts`.** `index.ts` is the API and drives the stages; `cli.ts` is the command;
  `diag.ts` (positions, `CError`) is imported by every stage, so it belongs to none.
- **`front/`: text to syntax tree.** `lex`, `pp`, `parse`, `ast`, and `resolve` (where `#include` files come from).
  `resolve.ts` is node's (it reads the file system) but serves only the preprocessor, so it sits with it.
- **`sema/`: syntax tree to typed tree.** `sema.ts`, the types (`types.ts`) and the typed tree (`tast.ts`) it produces,
  and constant evaluation (`const.ts`). `types.ts` and `tast.ts` are also read by `link/` and `lower/`; they live where
  they are made, and every later stage depends only on earlier ones.
- **`link/`: typed units to one program.** `link.ts` (the static linker's rules) and `archive.ts` (which library
  members a program takes). The library itself (`libc/`) stays beside `src/`: it is data and build scripts, not
  compiler code.
- **`lower/`: program to mid.** `lower.ts` alone for now; the follow-up split fills the directory.
- **`run/`: running a compiled program.** The three engines read alike (`interp.ts`, `native.ts`, `rv32emu.ts`); the
  two hosts say what they are (`wasi-host.ts`, `test-host.ts`); `memdir.ts` loads a directory into the WASI host's
  file system; `midfile.ts` writes a program so that other processes can run it, and reads Wasm binaries as programs
  (the reference builds).

Rejected alternatives:

- *Name directories by node-dependence* (`core/` and `node/`): the user asked for a layout a reader can follow; the
  pipeline is that. The README lists which modules use node.
- *Put `midfile.ts` in `lower/`*: it is the lowering's output format, but nothing in the compiler uses it; its users
  are the harnesses that compile in one process and run in another.
- *Merge `test-host.ts` into `interp.ts`*: both run on the interpreter, but they answer different imports (WASI vs. the
  tests' `env`), and merging content would conflict with any pending edit of either; a rename does not.
- *Keep `interp.ts` re-exporting `wasi-host.ts`* (`export *`): it hid where the host's names live. Importers now take
  them from `wasi-host.ts`.

Mechanics: every move is a `git mv`; every importer is rewritten to the new path (apps/c's tests, corpus, libc
scripts, realworld's import paths and `doom/web/serve.ts`'s path to `wasi-host.ts`, tools/bench); there are no
re-export shims. `run/native.ts` and `front/resolve.ts` find the app directory one level further up. The libc index's
key hashes ctk-c's sources by path (`libc/library.ts`, recursive), so the first hosted compile after the move builds
a new index.

## What is split now

- **`sema/const.ts`** (250 lines) from `sema.ts`: `ConstVal`, `wrapInt`, `bigToF32`, `truth`, `constValue`,
  `addrConst`, `constBinary`. They were already free functions with no reference to the `Sema` class, and `lower.ts`
  imported two of them. No branch edits them.
- **`walk`** (and its key filter `SKIP`) from `lower.ts` to `sema/tast.ts`: a walker over the typed tree belongs to the
  tree; `link/archive.ts` no longer imports the lowering.

- **`index.ts` no longer re-exports `run/midfile.ts`** (`readProgram`, `writeProgram`): it pulled `node:fs` into the
  node-free API. Its two users import `run/midfile.ts` directly.

Not split now, because a ladder branch is editing it or may: anything inside the `Sema` and `FuncLower` classes. In
particular the setjmp lowering, the brief's first example, is exactly what CTK-024 (MicroPython) changes
(`FuncLower.sjSplit`, `findSetjmp`, a new field, the `comma` cases of `gen` and `genVoid`). Git follows a whole-file
rename through a merge; content moved into a new file conflicts with every edit of it.

## The follow-up split (after CTK-023 and CTK-024 merge)

**Technique.** `Sema` and `FuncLower` are classes whose methods call each other through `this`. Split each into
modules of methods without rewriting the bodies:

```ts
// lower/sjlj.ts
import type { FuncLower } from './function.ts';
export const sjljMethods = {
  padBlock(this: FuncLower): Block { … },          // bodies moved unchanged
  …
};
// lower/function.ts
import { sjljMethods } from './sjlj.ts';
export class FuncLower { …core state and helpers… }
export interface FuncLower extends Methods<typeof sjljMethods> {}   // a type-only merge (erasable syntax)
Object.assign(FuncLower.prototype, sjljMethods);
```

The bodies stay byte-identical, so `git log -L`/`git blame -C` follow them and a pending fix rebases by moving its hunk.
The modules import the class only as a type, so there is no runtime import cycle. (Free functions taking the class as
a parameter would be the other choice; they rewrite every `this.` and lose that.) Do one module per commit, and
check identity of the output as in this ticket (scripts/01).

**`sema/sema.ts`** (2,238 lines after this ticket) becomes:

| module | what moves (methods of `Sema` unless noted) | about |
|---|---|---|
| `sema.ts` | `analyze`, the class with its state, `newSym`, `run`, scopes (`push`, `pop`, `lookup`, `lookupTag`, `declareLocal`), `warn` | 250 |
| `decl.ts` | declarations and types: `withMode`, `baseType`, `structType`, `enumType`, `alignSpec`, `attrAlign`, `innerQuals`, `topQualified`, `qualsKnown`, `topConst`, `declType`, `derive`, `typeName`, `decl`, `declareFunc`, `symAttrs`, `declareVar`, `funcDef`; free `adjustParam`, `fieldPath` | 500 |
| `init.ts` | initializers: `initializer`, `stringInit`, `fillMember`, `fillOne`, `checkStaticInit`, `zero`, `strLit`, `strLitOf`, `compoundLiteral`; free `flattenStatic`, `stringOf`, `isIntegerArray`, `isCharArrayFor`, `posOfInit` | 270 |
| `stmt.ts` | statements: `block`, `cond`, `asm`, `stmt`, `loopBody` | 200 |
| `expr.ts` | expressions and conversions: `value`, `rvalue`, `bitFieldPromotion`, `convert`, `isNullConst`, `assignConv`, `markAddr`, `intConst`, `expr`, `ptrAdd`, `sizeExpr`, `complexBinary`, `binary`, `checkModifiable`, `assign`, `incdec`, `unary`, `conditional`, `call`, `defaultPromote`; free `isLvalue`, `intLiteralType`, `sideEffectFree` | 640 |
| `builtins.ts` | `builtin`, `overflow`, `libCall`, `LIB_BUILTINS`, `OVERFLOW_FN` | 400 |

**`lower/lower.ts`** (2,646 lines after this ticket) becomes:

| module | what moves | about |
|---|---|---|
| `lower.ts` | `lower()`, `LowerOptions`, `MidProgram`, `Lowered`, the layout and global constants (`DATA_BASE`, `STACK_SIZE`, `G_*`, `JB_*`), `wt`, `vt`, `inFrame`, `SymMap`, `SymSet` | 150 |
| `program.ts` | `ProgramLower` (reachability, `typeIndex`, `sig`, `run`: indices, table, imports, exports, the data layout, `addrOf`, `writeInit`), `trapStub`, `isZeroInit`, `writeUnits`, `segments`, `f32Bits`, `f64Bits`, `LINKER_SYMS` | 480 |
| `function.ts` | `FuncLower`'s state and its helpers, variables and frame, blocks and edges, `run`, `body`, `straighten`, `orderBlocks` | 350 |
| `memory.ts` | lvalues, loads and stores, bit-fields, `copy`, `cplx` (complex values) | 260 |
| `expr.ts` | conversions (`convert`, `toBool`, `cond`, `condBranch`), `gen`, `scale`, `binop`, `binopValues`, `assign`, `rmw`, `opassign`, `incdec`, `call`, `vaArg`, `genVoid`; free `promoteInt`, `mayHaveEffects`, `vaAlign` | 620 |
| `builtins.ts` | `builtin`, `sync` | 190 |
| `stmt.ts` | initializers (`initObject`, `initItem`), statements (`stmt`, `returnStmt`, `decl`, `loop`, `dispatch`); free `hasLabels`, `vlaScopes`, `coversAll` | 360 |
| `sjlj.ts` | setjmp and longjmp: `padBlock`, `unwindTest`, `lowerPad`, `unwindAction`, `sjSplit`, `longjmp`, free `findSetjmp`, and `ProgramLower.unwindAnalysis` with `isDirect`/`indirectKey` | 230 |

The sizes are estimates from the current line numbers. `sjlj.ts` should go last, after CTK-024's setjmp change
(`(e, setjmp(env))`) is merged.

### As done (branch ctk-025/split-sema-lower, from ba6f512)

Done with the technique above, by a tool (`scripts/03-split-class.ts`, plans `03-plan-sema.json` and
`03-plan-lower.json`), checked by `scripts/04-check-moved.ts` (every line of code of the old file is in the new ones)
and by the output snapshot (scripts/01). Where the result differs from the tables above, and why:

- **Shared helpers live where nothing imports back.** The class's module imports each module of methods (to attach
  it), so a helper that a module of methods needs cannot stay in the class's module without a runtime import cycle.
  `newSym` (and its counter) went to `tast.ts`, beside `Sym`; `fnType` and `VOIDP` to `types.ts`; `SymMap` and
  `SymSet` to `link/link.ts`, beside `Program.canon` (commit 05146bf).
- **`lower/layout.ts` (new)** holds what the table put in `lower.ts` and every module needs: `DATA_BASE`,
  `STACK_SIZE`, the globals `G_*`, `SJLJ_GLOBALS`, the jmp_buf words `JB_*`, `wt`, `vt`, and `f32Bits`/`f64Bits`.
  `lower.ts` imports `ProgramLower` to run it, so those could not stay there either. `index.ts` takes `DATA_BASE`, and
  `test/sjlj.test.ts` `G_JTOK`, from `layout.ts`. `lower.ts` keeps `lower()`, `LowerOptions`, `MidProgram`, `Lowered`.
- **`cplx` (complex arithmetic) is in `lower/expr.ts`**, not `memory.ts`: it is the lowering of an expression; a
  reader looks for it with the other arithmetic. `memory.ts` is lvalues, loads, stores, bit-fields and copies.
- **`fieldPath`** went to `sema/init.ts` (its only caller is `fillAggregate`), not `decl.ts`; `inFrame` to
  `function.ts` (only `body` uses it); `ProgramLower`'s methods in `sjlj.ts` are the object `unwindMethods`.
- Members the tables did not name went with their callers: `baseType0`, `fillAggregate` (init), `stmt0`, `get atFile`
  (stays), `bool01`, `gen_`, `genVoid_` (expr), `lvalue_` (memory), `stmt_`, `switch_` (stmt), `at`, `i32`, `i64`,
  `inEntry` (function), `exportName`, `reach`, `msig` (program).
- Three commits rather than one per module: the prep (05146bf), sema (b8ab058), lower; the end result is what is
  gated (AGENTS.md, "Refactors").

| file | lines | | file | lines |
|---|---|---|---|---|
| `sema/sema.ts` | 165 | | `lower/lower.ts` | 97 |
| `sema/decl.ts` | 501 | | `lower/layout.ts` | 52 |
| `sema/init.ts` | 335 | | `lower/program.ts` | 445 |
| `sema/stmt.ts` | 215 | | `lower/function.ts` | 481 |
| `sema/expr.ts` | 668 | | `lower/memory.ts` | 192 |
| `sema/builtins.ts` | 454 | | `lower/expr.ts` | 707 |
| | | | `lower/builtins.ts` | 199 |
| | | | `lower/stmt.ts` | 378 |
| | | | `lower/sjlj.ts` | 248 |

## Deferred

- Words that predate the lowering to mid: "codegen" in a few comments of sema's modules and `tast.ts`, and `tast.ts`'s `cg` field (sema.ts's header now says "the lowering"; bodies were moved unchanged).
- Whether `run/` should become its own package (the WASI host is already reused by Doom's web page): not needed until
  a second front end runs WASI commands.

## Docs

The README keeps: what ctk-c is, a short "use it", the pipeline with one diagram and the `gcd` example, the source tree
with a line per part, and where to go next. The rest moved, rewritten where it was unclear and corrected where stale
(the corrections are in the diary), with every number taken from the old README, which took them from the diaries
and `various/` records, or from `tools/gate/suites.ts`:

| file | from the old README |
|---|---|
| `docs/language.md` | "What it compiles", the out-of-scope list, the ABI and `long double` deviations |
| `docs/internals.md` | "How the compiler works": the front end, memory and the calling convention, lowering, facts, setjmp/longjmp, after the lowering; "The toolkit in this compiler" |
| `docs/libc.md` | "The C library, linking, WASI", with the cost table, the engine table, files and the P4; "Math accuracy" |
| `docs/testing.md` | "Checking the output" (current suites first, CTK-008's historical tables last and labelled); the real-world harness from "Running it" |
| `docs/gaps.md` | "Known gaps", recounted against the CTK-018 tables |
