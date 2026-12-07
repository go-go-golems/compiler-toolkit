---
Title: 'Diary: the sema and lower split'
Ticket: CTK-025
Status: active
Topics:
    - compilers
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T17:10:08.648577927-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: the sema and lower split

## Step 1: The brief, the baseline snapshot, and a re-check of the plan

This diary is the follow-up half of CTK-025: splitting `apps/c/src/sema/sema.ts` (2,239 lines) and
`apps/c/src/lower/lower.ts` (2,668 lines) into modules, as the design doc's section "The follow-up split (after CTK-023
and CTK-024 merge)" plans. Those branches, and CTK-027 (instrumentation, PR #25), are merged. The worktree is
`compiler-toolkit-wt/split`, branch `ctk-025/split-sema-lower` from main at ba6f512.

Before touching anything I took the output snapshot of the base tree (scripts/01), since the libc index key hashes
ctk-c's sources: every edit of `src/` makes a new index, and the snapshot needs the index of its own tree on disk.

### Prompt Context
**User prompt (verbatim):** the original request (see `01-diary-ctk-c-tidy.md` Step 1): "Clean up the README for the C
compiler, it's quite a mess now, it should be a clean simple elegant introduction and overview to the program and its
implementation. Also, go over apps/c/src and see if we can maybe organize things a bit more cleanly / elegantly as
well. it's a bit confusing." Today's: "can you start the splitting?" (both relayed by the coordinating agent)
**Assistant interpretation:** Split the `Sema` and `FuncLower` classes (and `ProgramLower`) into modules of methods, as
the design doc's technique describes, re-checking its table against today's code; update `docs/internals.md`, the
README's map of `src/` and the design doc; prove with scripts/01 that nothing generated changes; one affected gate at
the end. No push, no PR.
**Inferred user intent:** `apps/c/src` a reader can navigate: each file one concern, named for it.
**Commit (code):** see later steps.

### What I did
- `npm install` in the worktree.
- Base tree for the snapshot: `git archive ba6f512 | tar -x -C /tmp/ctk025split/base`, `node_modules` symlinked to the
  worktree's (as Step 3 of the first diary did).
- libc index for the base tree: `node /tmp/ctk025split/base/apps/c/bin/ctk-c.mjs hi.c --run` first failed with
  `Error: no wasi-libc-wasi-sdk-34 in /tmp/ctk025split/_third_party/wasi-libc-wasi-sdk-34: run \`npm run libc:fetch -w apps/c\` (or set CTK_WASI_LIBC_DIR)`
  (the exported tree has no `_third_party` beside it); with
  `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party` it printed `hi 42`, exit 3.
- Snapshot of the base: `node --conditions=ctk-source --stack-size=4000 scripts/01-output-snapshot.ts /tmp/ctk025split/base --shard i/4`
  for i in 0..3, in parallel; 706 lines (177+177+176+176), 36 of them a refusal's first error line. Sorted into
  `/tmp/ctk025split/base.txt`.
- Re-checked the plan against today's code with an outline tool (scripts/02-class-outline.ts, below).

### Why
- The snapshot is the refactor's proof: mid at -O0, optimized mid and Wasm of each sample program, hashed.

### What worked
- The base snapshot, once `CTK_THIRD_PARTY` was set.

### What didn't work
- The first libc build in the exported tree (the error above): the default third-party directory is relative to the tree.

### What I learned
- The plan's line counts still hold (sema.ts 2,239, lower.ts 2,668); CTK-027 changed `index.ts` (stages), not the two
  classes. Members the plan's table does not name: `Sema.baseType0`, `stmt0`, `fillAggregate`, `get atFile`;
  `FuncLower.at`, `i32`, `i64`, `inEntry`, `bool01`, `lvalue_`, `gen_`, `genVoid_`, `stmt_`, `switch_`;
  `ProgramLower.exportName`, `reach`, `msig`. Each goes with its caller or its namesake.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- N/A.

### Technical details
- 706 programs here; the first diary's run at b016d0e had 705 (the sample directories have grown since).

## Step 2: Two line-based tools, and the helpers that would have made import cycles

The design's technique moves a method's text unchanged into an object of methods in another module, adds a
`this: Class` parameter, and attaches the object to the class's prototype. Doing that by hand for about 150 methods
invites slips, so I wrote two small tools in the ticket's `scripts/`, then moved the free helpers that several of the
new modules need into modules that none of them imports back (commit 05146bf).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make the split mechanical and checkable; keep the module graph free of runtime cycles.
**Inferred user intent:** A split that changes nothing but where the code lives.
**Commit (code):** 05146bf — "ctk-c: shared helpers of sema.ts and lower.ts move to the modules they belong to (CTK-025 split, prep)"

### What I did
- `scripts/02-class-outline.ts`: a line-based outline of a prettier-formatted file (top-level declarations, each
  class's members, leading comments included), with what each references (`this.x`, the file's top-level names);
  `--plan` shows, for an assignment of members to modules, what each module would need from the others. The
  repository's TypeScript is 7.0.2, which has no JS API (`node -e "require('typescript').createSourceFile"` →
  `undefined`), hence lines and regular expressions.
- `scripts/03-split-class.ts` with a plan per file (`03-plan-sema.json`, `03-plan-lower.json`): writes the modules
  (imports computed from the words each module's code uses; a declaration another module imports gets `export`), the
  object of methods per module and class, and in the class's module
  `export interface C extends Methods<typeof x>, … {}` and `Object.assign(C.prototype, x, …)`. It refuses a plan
  naming an unknown member, and a source line that belongs to no declaration (it would be lost).
- `scripts/04-check-moved.ts REV FILE NEW…`: every line of code of the file at REV must be in the new files as often
  as before, after undoing the split's edits (`this:` parameter, the comma after a method, an added `export`).
- The outline's dependencies showed which free helpers more than one new module needs. Moved them (05146bf):
  `newSym` (and its counter `symIds`, and `noAttrs`) from sema.ts to tast.ts; `fnType` and `VOIDP` from sema.ts to
  types.ts (sema's own `isInt` was a copy of types.ts's, now dropped); `SymMap`/`SymSet` from lower.ts to link.ts,
  beside `Program.canon`. Dropped sema.ts's `export { CError }` (no importer: `grep -rn` over apps, packages, tools).
- `npx tsc -p tsconfig.json` in apps/c: clean.

### Why
- The design asks for no runtime import cycle. The class's module imports each module of methods (to attach it); a
  module of methods that imported a value back from the class's module (say `newSym` from sema.ts) would close a
  cycle. ESM would tolerate it here (the values are only used when a method runs), but it is fragile and the design
  rules it out.

### What worked
- The type check after the prep, first time.

### What didn't work
- The outline's first version ended a class at its first blank line (`while … lines[e] === '' ? false …`): `class Sema`
  showed as lines 101-127. Fixed: a class, function or interface runs to its closing brace at column 0.
- A `/* … */` inside a `/** */` comment of the tool itself ended the comment early:
  `SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Expected ';', '}' or <eof>`. Rewritten as a `//` comment.
- Leading comments: a doc comment whose continuation lines are not ` *` lines (`wt`'s) was cut; now a whole block
  comment is taken from its `*/` up to its `/*`.

### What I learned
- A multi-name `const A = 0,\n  B = 4;` is one declaration with several names; the tools treat its names as one chunk.

### What was tricky to build
- Deciding where shared helpers go without cycles: each goes to the module where the thing it serves is defined
  (`newSym` beside `Sym`, `fnType` beside `ptr` and `arrayOf`, `SymMap` beside `canon`).

### What warrants a second pair of eyes
- `symIds` is now an exported `let` of tast.ts, read (never written) by decl.ts and init.ts for hidden objects' names
  (`__vla${symIds}`, `__compound${symIds}`): an ES live binding, so the value read is the current count, as before.

### What should be done in the future
- N/A.

### Code review instructions
- `git show 05146bf`: moves only.

### Technical details
- `type Methods<T> = { [K in keyof T]: OmitThisParameter<T[K]> }` turns an object of `this`-typed methods into the
  class's method signatures; an interface may extend it because its keys are statically known.

## Step 3: sema.ts into five modules of methods

`sema.ts` is now the `Sema` class (state, `run`, scopes) and `analyze`, 165 lines; its other methods are in
`decl.ts`, `init.ts`, `stmt.ts`, `expr.ts` and `builtins.ts`, each an object of `this: Sema` methods that sema.ts
attaches and declares. The tool wrote the modules; I wrote their headers and removed section rules that only repeated
a file's topic. Committed as b8ab058 after the tests passed in both modes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The design's sema table, applied.
**Inferred user intent:** see Step 1.
**Commit (code):** b8ab058 — "ctk-c: sema.ts split into one module per part of the language (CTK-025)"

### What I did
- `node scripts/03-split-class.ts scripts/03-plan-sema.json`, then headers by hand; sema.ts's header now maps the
  modules and says "the lowering" where it said "codegen".
- `npx tsc -p tsconfig.json` (clean); `npx tsc -p tsconfig.json --noUnusedLocals` showed one import the word match let
  through, `init.ts(6,73): error TS6133: 'ptr' is declared but its value is never read.`, removed (the other TS6133
  lines are in files this work does not touch).
- `node scripts/04-check-moved.ts 05146bf apps/c/src/sema/sema.ts apps/c/src/sema/{sema,decl,init,stmt,expr,builtins}.ts`
  → `1961 lines of code checked, 4 missing`: the four continuation lines of the old file's multi-line imports.
- `npm test` in apps/c: `ℹ tests 219`, `ℹ pass 219`, `ℹ fail 0` in each mode, 9 min 47 s
  (`npm test  2153.24s user 58.53s system 376% cpu 9:46.76 total`).

### Why
- The plan's table, with `fieldPath` in init.ts (its only caller is `fillAggregate`).

### What worked
- The type check was clean on the first generated tree: the `interface Sema extends Methods<typeof declMethods>, …`
  merge with `this: Sema` methods raised no circularity error (every method has a declared return type).

### What didn't work
- The tool's first output left a blank line before the class's closing brace and put a trailing comma in the wrapped
  `extends` list (`error TS1009: Trailing comma not allowed.`); fixed in the tool and the split re-run from the prep
  commit's sema.ts.
- My first wait for the test run matched `^real`, which zsh's `time` does not print (it ends with `… total`); I stopped
  that watcher and waited on the summary lines instead.

### What I learned
- node's test runner prints its summary as `ℹ tests N`, not TAP's `# tests N`.

### What was tricky to build
- N/A beyond Step 2.

### What warrants a second pair of eyes
- `Object.assign` makes the moved methods enumerable on the prototype, where class methods are not. Nothing in
  apps/c enumerates a Sema, ProgramLower or FuncLower (`grep -rn "prototype\|for (const .* in " src`: no such use).

### What should be done in the future
- N/A.

### Code review instructions
- `git show b8ab058 --stat`; read `sema/sema.ts`, then any module's header and object. `git blame -C -C` on a moved
  method finds its history in the old sema.ts.

### Technical details
- Line counts: sema.ts 165, decl.ts 501, init.ts 335, stmt.ts 215, expr.ts 668, builtins.ts 454.

## Step 4: lower.ts into eight modules, and the docs

`lower.ts` is now the entry point (`lower`, `LowerOptions`, `MidProgram`, `Lowered`) with the lowering's overview and a
map of the directory, 97 lines. `ProgramLower` is in `program.ts`, `FuncLower` in `function.ts`, and their other
methods in `memory.ts`, `expr.ts`, `builtins.ts`, `stmt.ts` and `sjlj.ts`; what every module reads is in the new
`layout.ts`. The README's map of `src/`, `docs/internals.md` and the design doc ("As done") follow.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The design's lower table, applied, re-checked against today's code.
**Inferred user intent:** see Step 1.
**Commit (code):** 1126beb — "ctk-c: lower.ts split into the program, the function, and one module per concern (CTK-025)"; 1b27196 — "ctk-c docs: the README's map of src/ and internals.md follow the sema and lower split (CTK-025)"

### What I did
- Dry runs in `/tmp/ctk025split/scratch` (the plan's source pointed at a copy) until the output read well: the tool
  learned to keep `Block as TkBlock` imports (it had dropped the alias, so `TkBlock` was missing), to keep adjacent
  declarations adjacent (layout.ts's constants had come out one per paragraph), and to order an object's methods as
  the plan lists them (so `cplx` sits after `gen_`).
- `node scripts/03-split-class.ts scripts/03-plan-lower.json`, then the headers
  (`scripts/05-lower-headers.py`): the setjmp paragraph of lower.ts's header moved to sjlj.ts's; lower.ts keeps
  the overview (storage, pointers, facts, control flow) and gains the map.
- Importers: `index.ts` takes `DATA_BASE` from `lower/layout.ts`, `test/sjlj.test.ts` `G_JTOK`.
- `--noUnusedLocals` found two imports the word match let through, `expr.ts: 'log2'` (the code says `Math.log2`) and
  `stmt.ts: 'walk'` (vlaScopes has a local `walk`); removed, and `log2` is no longer exported from memory.ts.
- `04-check-moved.ts 05146bf apps/c/src/lower/lower.ts apps/c/src/lower/*.ts` → `2203 lines of code checked, 0 missing`
  (against ba6f512 it listed SymMap's and SymSet's lines, which the prep commit moved to link.ts).
- A check of the runtime import graph of `sema/`, `lower/`, `link/` (value imports only): no cycle.
- README's tree lists the new files; internals.md says how the classes are split and names the module behind each
  part of the lowering (values, lvalues, control flow, the module, setjmp, the toolkit table's rows).
- Design doc: "As done" under the follow-up split, with the deviations and the line counts; the Deferred list updated.
- `npm test` in apps/c: `ℹ tests 219`, `ℹ pass 219`, `ℹ fail 0` in each mode (128.6 s and 191.9 s by the runner's
  `duration_ms`).

### Why
- Deviations from the table, each in the design doc: `layout.ts` (no cycle through lower.ts); `cplx` in expr.ts (it
  is expression lowering); `inFrame` in function.ts (its only user); three commits, not one per module.

### What worked
- Type check clean on the first real run; no runtime cycle.

### What didn't work
- See the dry runs above.

### What I learned
- The plan's estimate for function.ts (350) was low: the class's state and its shared helpers are 481 lines.

### What was tricky to build
- Where `cplx` goes: memory (a complex value is the address of its parts) or expressions (it lowers `cplx` nodes). I
  chose expressions, where a reader looks for arithmetic.

### What warrants a second pair of eyes
- `JB_TOKEN`, `JB_SITE`, `JB_SP` are now exported (from layout.ts, for sjlj.ts); they were private to lower.ts.

### What should be done in the future
- N/A.

### Code review instructions
- Read `lower/lower.ts`'s header, then `function.ts`, then any module of methods.

### Technical details
- Line counts: lower.ts 97, layout.ts 52, program.ts 445, function.ts 481, memory.ts 192, expr.ts 707,
  builtins.ts 199, stmt.ts 378, sjlj.ts 248.

## Step 5: The snapshot and the affected gate on the final tree

The output snapshot of the final tree (1b27196) is identical to ba6f512's: 706 programs, mid at -O0, optimized mid and
Wasm, the same 36 refusals. The one gate of this work, `npm run gate -- affected --base ba6f512`, passed on uu and
bling.

### Evidence and commits
- libc index of the final tree first: `node apps/c/bin/ctk-c.mjs hi.c --run` (with `CTK_THIRD_PARTY` set) → `hi 42`,
  exit 3. Then `node --conditions=ctk-source --stack-size=4000 scripts/01-output-snapshot.ts $PWD --shard i/4` for i
  in 0..3, sorted: `diff /tmp/ctk025split/base.txt /tmp/ctk025split/after.txt` → no output (`IDENTICAL`), 706 lines.
  Saved as `various/02-snapshot-ba6f512.txt` and `various/02-snapshot-1b27196.txt`.
- `npm run gate -- affected --base ba6f512 --dry-run`: 30 changed files; workspaces apps/c, reaching apps/workbench and
  tools/bench; uu 31 suites, bling 1; native only (52 interp/rv32emu suites not run).
- `npm run -s gate -- affected --base ba6f512 --md /tmp/ctk025split/gate-affected.md` →
  `gate affected: PASS: 32 jobs on uu, bling, 82 records, 4079 passed, 59 skipped; 21 min 13 s; tree 017960ff4406 (HEAD 1b27196 + changes)`,
  run `split-20261207-223615-9de3`; the record is `various/gate-affected-1b27196.md`. The uncommitted changes were
  this diary, tasks.md and the snapshot files (ticket only).
- Commits: 05146bf (prep), b8ab058 (sema), 1126beb (lower), 1b27196 (docs), and this diary's.

### Noteworthy decisions or failures
- No Csmith and no timing, as briefed: the generated code is identical by the snapshot.

### Remaining requirements and next action
- Not pushed, no PR (the coordinator's). Left for later: the "codegen" wording in a few comments and `tast.ts`'s `cg`
  field (design doc, Deferred).
