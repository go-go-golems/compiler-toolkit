---
Title: 'Diary: front end and code generation'
Ticket: CTK-008
Status: active
Topics:
    - compiler
    - c
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T23:35:36.696410928-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: front end and code generation

The diary of the agent that builds phase C1 of ctk-c (apps/c): preprocessor, parser, semantic analysis, code
generation to WebAssembly, the encoder, tests, the benchmarks. Steps are in chronological order, oldest first.

## Step 1: Reading in, probing clang's wasm32 ABI, and the design

I read the repository rules, the toolkit's README and guide (free expressions, rules, provenance), apps/wasm's module
shape, decoder, opcodes, runtime and backend entry points, the benchmark sources and their build, and the
coordinator's Step 1 in `log/01-diary.md`. Then I probed clang 18 + rust-lld on a small file to fix the ABI and the
memory layout, set up the package skeleton, made the two allowed edits to apps/wasm, and wrote the design doc
before the code.

### Prompt Context
**User prompt (verbatim):** "oince all  of this is done, implement a C compiler to the best of your abilitiesm as a separate branch.ticket/etc... stretch goal"
and then: "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"
**Assistant interpretation:** (relayed by the coordinator, whose task brief fixes the decisions) build phase C1 of a C
compiler in TypeScript on the toolkit, C11 to wasm32 modules run by apps/wasm, in `apps/c` on branch `ctk-008/c`.
**Inferred user intent:** a real C compiler on the toolkit, checked against clang, that compiles the 13 benchmarks,
ready for review in the morning.
**Commit (code):** pending (skeleton and design doc are committed with the first vertical slice)

### What I did
- Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/c`, branch `ctk-008/c` at b579168; `npm ci`.
- Probed clang's wasm32 ABI with `clang --target=wasm32 -O1 -nostdlib -c a.c` and
  `rust-lld -flavor wasm --no-entry --export=main --export=mk --export=__heap_base --export=__data_end`:
  - `struct S mk(int x, struct S s, struct T t, double d, ...)` became `mk: [i32 i32 i32 i32 f64 i32] -> []`:
    sret first, `struct S` (3 ints) by pointer, `struct T` (one int) as a plain i32, the varargs buffer pointer last;
  - `int main(void)` became `__original_main` plus a generated `main: [i32 i32] -> [i32]`;
  - globals: `__stack_pointer` = 66560 (mutable), `__data_end` = 1024, `__heap_base` = 66560: data at 1024, then
    a 64 KiB stack, then the heap; memory 2 pages; table `funcref 1..1` (index 0 unused);
  - `double` to `int` without the nontrapping feature is a range check plus `i32.trunc_f64_s`, else INT_MIN.
- apps/wasm (the two allowed edits): an `exports` field in `apps/wasm/package.json` (`.` with `ctk-source`, and
  `./native` for the node-side `src/native/build.ts`), and a new `apps/wasm/src/index.ts` that only re-exports.
- `apps/c/package.json` (`@go-go-golems/ctk-c`, private, bin `ctk-c`), `tsconfig.json`, `bin/ctk-c.mjs`; `npm install`
  at the root linked it (the root workspaces glob `apps/*` already covers it).
- The design doc: `design-doc/01-c-to-webassembly-on-the-toolkit.md`.

### Why
- A tree IR on the toolkit for code generation (instead of emitting `Instr[]` directly): folding with apps/wasm's exact
  numeric semantics, peepholes as rule sets, and provenance from every instruction to its C line, for the cost of one
  linearization.
- Two control-flow schemes: structured emission for ordinary functions, and a dispatch loop over basic blocks for
  functions with `goto` (forward jumps are direct `br`s, only backward jumps go through the `br_table`).

### What worked
- The probe answered every ABI question at once.

### What didn't work
- N/A

### What I learned
- clang's wasm32 passes single-scalar structs directly; we pass every struct by pointer (documented deviation).
- `tk.std.fold` assumes one constant op with one attribute; wasm has four typed constants, so folding is a small pass
  of our own that reuses the ops' `eval`.

### What was tricky to build
- N/A (no code yet)

### What warrants a second pair of eyes
- The `./native` subpath export of apps/wasm: it is an addition beyond `.`, so that apps/c's core stays node-free.

### What should be done in the future
- N/A

### Code review instructions
- Read the design doc first.

### Technical details
- Layout: data from 1024; stack top = align16(data end) + 65536 = `__stack_pointer` = `__heap_base`.

## Step 2: The whole pipeline, end to end, and the first seven test programs

The front end (lexer, preprocessor, parser, sema) was written before this step; this step added the back half:
the wasm tree IR on the toolkit (`wir.ts`), code generation (`codegen.ts`), the passes (`opt.ts`), linearization
with provenance (`emit.ts`), the binary encoder (`encode.ts`), a text listing (`wat.ts`), the test host (`host.ts`),
the API (`index.ts`) and the CLI (`cli.ts`). `int main(void){return 42;}` went through all of it, then seven test
programs (arithmetic, control flow with goto and Duff's device, pointers, structs/unions/bitfields, function
pointers and varargs, initializers and the preprocessor, floats) agree with clang in all three modes: structured,
`--goto-all` and `-O0`.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build the vertical slice first, then grow construct by construct with clang as oracle.
**Inferred user intent:** A working C compiler whose correctness is shown by running programs, not by inspection.
**Commit (code):** (this step's commit) — "ctk-c: C11 to wasm32 end to end — ..."

### What I did
- `npx tsc -p tsconfig.json` in apps/c: the first run reported 10 lines of errors, all `Property 'index' does not exist
  on type 'Designator'` style: `fail` was `export const fail = (…): never => …`, and an arrow function in a const
  does not narrow. Made it `export function fail(…): never`; tsc then reported nothing.
- The first run of `int main(void){return 42;}` printed `i32.const 2` and exited 2: `numberLiteral` read every
  multi-digit literal as octal (`digits.length > 1` without checking the leading 0). Fixed.
- Wrote `scripts/01-diff-clang.ts` (ctk-c vs clang `--target=wasm32 -O1 -nostdlib -nostdinc -isystem apps/c/include
  -fno-builtin`, linked by rust-lld `--no-entry --export=main --allow-undefined`, both run on apps/wasm's interpreter
  with `host.ts`) and `scripts/02-expected-from-clang.ts` (writes `test/programs/*.expected` from clang's build).
- Tests: `test/programs.test.ts` (each program structured and `--goto-all`), `test/pp.test.ts` (C11 6.10.3.5
  examples 3, 4, 5, 7 token for token, GNU comma, `#if`, `#error`), `test/compile.test.ts` (encode/decode round trip
  of every program, error positions, provenance, folding). `npm test` in apps/c: 14 + 13 tests, pass, plain and
  `TK_CHECKS=1`.

### Why
- clang is the oracle: the expected outputs are clang's behaviour, so CI needs no clang but the tests still compare
  against it.

### What worked
- The toolkit's free expressions as a tree IR: `b.loc(...)` per C node gives every instruction its C line for free
  (`--trace`), rule sets express the peepholes in one line each, and `.each` gives a fold in a dozen lines.
- The decoder/validator of apps/wasm caught nothing: the encoder round-trips on the first try.

### What didn't work
- `--goto-all` on control.c: `DIFF control.c … ctk-c: collatz(27) = 70` (clang: 111). In the basic-block lowering of
  `if/else`, starting the else block made the then block fall through into it (`startBB` turns "no terminator" into a
  jump to the next block started). Added `jumpTo(join)` before the else block.
- misc.c: `test/programs/misc.c:48:22: error: pasting formed ',7', an invalid preprocessing token`. GNU `, ##
  __VA_ARGS__` was handled only for empty variadic arguments; with arguments, the `##` must paste nothing.
- First try of a tree with a `block` op: `TypeError: seq takes * args and the attrs {}; got a Block after the args`.
  The toolkit's builders have their own `block` method (CFG blocks), so wasm's block is the op `blk` in wir.ts.

### What I learned
- The decoder gives bodies and constant expressions without their final `end`, and Wasm 1.0 element segments as
  `[{op: 'ref.func', x}]` without `end`; the emitter produces exactly that shape so `deepEqual` round-trips.
- The toolkit's greedy rule driver re-walks the whole graph after each firing; fine for functions of benchmark size.

### What was tricky to build
- Frames: the epilogue (restore `__stack_pointer`) must run at every `return`. Rewriting return nodes in the tree
  after the fact mixed builders; instead `emit.ts` emits the restore before each `return` when the function has a
  frame (`FuncOut.frameLocal`), and void functions restore at their end.
- The basic-block scheme: blocks are laid out in creation order inside `loop $L { block $X[n-1] … block $X[0] {
  br_table $state } code0 } code1 … }`; a jump to the next block is free, a forward jump is `br $X[j]`, a backward
  jump sets `$state` and `br $L`.

### What warrants a second pair of eyes
- `convert()` in codegen.ts: which narrowing conversions are no-ops depends on the invariant that an 8/16-bit value
  in an i32 is always kept normalized (sign- or zero-extended by its type).

### What should be done in the future
- The benchmarks, the native run, the comparison with clang, c-testsuite, README.

### Code review instructions
- Start at `apps/c/src/index.ts` (`compile`), then codegen.ts `FuncGen.run`, `stmt_`, `cfgBody`.
- Validate: `cd apps/c && npm test`; `node --conditions=ctk-source --stack-size=4000 ttmp/.../scripts/01-diff-clang.ts
  [--goto-all|-O0]`.

### Technical details
- `ctk-c --trace file.c` prints the module with `;; file:line:col  source line` beside each instruction.
