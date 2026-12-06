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
**Commit (code):** pending (skeleton and design doc are committed with the first vertical slice) — added in Step 5: 2447378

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
**Commit (code):** 2447378 — "ctk-c: C11 to wasm32 end to end, checked against clang" (hash filled in at Step 5)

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

## Step 3: The 13 benchmarks agree with clang (interpreter and native), c-testsuite, inlining and peepholes

All 13 benchmarks of apps/wasm/bench compiled on the first try. On apps/wasm's interpreter (n = nInterp / 10) every
checksum equals clang's; through apps/wasm's x86-64 backend at the full n, every checksum equals clang's too. Then
c-testsuite: with a corpus-only shim of hosted headers (prototypes), 220/220 preprocess and parse, 219 type-check,
217 compile to a valid module. Along the way: an inliner for small leaf functions, pruning of functions nothing
reaches, rotate/select/power-of-two peepholes, `--check`, `__heap_base`, static initialization of flexible array
members, and fixes found by c-testsuite.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Exit criteria 3–5: benchmarks (interpreter and native, sizes and hot loops, no
timing), the differential script on the test programs, c-testsuite counts.
**Inferred user intent:** Evidence that the compiler is right on real code, and a fair picture of its code quality.
**Commit (code):** 062860a — "ctk-c: the 13 benchmarks agree with clang on the interpreter and natively; inlining, peepholes, c-testsuite"

### What I did
- `scripts/03-bench-checksums.ts` (interpreter, `--div K`), `scripts/05-bench-native.ts` + `05-native-driver.c`
  (compileToSo for ctk-c's and clang's modules, a dlopen driver that prints `bench_run(n)` once; static instruction
  counts of the module and of innermost loops from the .s), `scripts/06-bench-expected.ts` (clang's checksums for six
  cheap benchmarks at small n → `apps/c/test/bench.expected.json`, checked by `test/bench.test.ts`).
- `scripts/04-c-testsuite.ts` with `scripts/04-shim/` (stdio.h, stdlib.h, string.h, wchar.h, math.h: prototypes
  only). The corpus is read in place; nothing from it is executed or copied.
- `src/inline.ts`: inline `return E` leaf functions (snapshots of E, so inlining into one candidate cannot change
  another), then `pruneFunctions` (renumbers calls, table, exports, names). opt.ts: rotates, select, div/rem by
  powers of two; `checkTree` (labels open, `if` arms, no DAG sharing) after codegen and each pass with `--check`.
- Test programs `algo.c`, `edge.c`, `gnu.c` (10 programs now); host.ts gained `memset`/`memcpy`/`memmove` because
  clang's modules call them.

### Why
- Inlining is what `static inline` helpers (chacha20's `rotl`, `load32_le`) need before any peephole can see the
  idiom.

### What worked
- Interpreter checksums (`03-bench-checksums.ts --div 10`), all equal clang's:
  fib -1683132, sieve -394840924, matmul 415240712, nbody -303195390, mandelbrot -279844440, fannkuch -1848756947,
  sha256 -2133467754, chacha20 -358120679, crc32 1986810826, quicksort -2044088641, xorshift64
  -4816292966412671411, jacobi2d -283490003, binary_trees 1452034711.
- Native checksums at full n (`05-bench-native.ts`), all equal clang's: fib 1642422317, sieve -1497151962, matmul
  1578386146, nbody -2062284931, mandelbrot -794660384, fannkuch -56875715, sha256 1366162767, chacha20 215418840,
  crc32 2088482682, quicksort 215715050, xorshift64 -8960482794687498568, jacobi2d -1001537197, binary_trees
  1133944041.

### What didn't work
- c-testsuite, first run with the shim: `00152.c:6:3: error: #error "  # line line" not work as expected`.
  `__LINE__` inside `#if` (and inside macro arguments) ignored `#line`: `expandList` sets `this.files = []` while it
  expands a list in isolation, and `presumed()` then fell back to the physical line. Fixed with `this.outer`.
- `00210.c:31:20: error: expected ')' before 'int'`: `((__attribute__((noinline)) int(*)(void)) fp)()`.
  `startsType` returned false for `__attribute__` (an `id` token, not a keyword). Then `00210.c:36:20: error:
  expected ')' before '('` for `(int(ATTR *)(void))`: the nested-declarator test and the pointer loop did not skip
  attributes. Both fixed; statement attributes (`__attribute__((fallthrough));`) are now empty statements.
- `00216.c:8:39: error: initializer element is not a compile-time constant` for `(empty_s){}` inside a file-scope
  initializer: compound literals in static initializers are now inlined (`flattenStatic`). Then `00216.c:68:27:
  error: initialization of flexible array member is not supported`: now allowed for static objects, which grow.
- `00213.c: error: internal: goto in a structured function`: a `goto` inside a statement expression. Now a clear
  error ("a label inside a statement expression is not supported").
- Inlining, first try: `TypeError: subst[v.attrs.local] is not a function` on funcs.c — `is_even` was inlined into
  `is_odd` while `is_odd`'s own body was still the live tree another call site would copy. Fixed by snapshotting.
- clang's module for algo.c: `FAILED: unknown import env.memset` (clang calls memset for `int tri[6][6] = {0}` even
  with -fno-builtin): the test host now provides memset/memcpy/memmove.
- edge.c: `ctk-c: d2uc = 44`, `clang: d2uc = 3` for `(unsigned char)300.7` — undefined behaviour; the test now
  converts 200.7.

### What I learned
- The interpreter run of binary_trees at n=1 takes minutes; the test suite only runs cheap benchmarks.
- Another agent's timing runs (`~/.cache/ctk-timing.active`) can last tens of minutes; queue heavy runs behind the
  guard in the background and do host-only work meanwhile.

### What was tricky to build
- Renumbering after pruning: calls are attributes inside trees (`setAttr('func', …)`), plus table, exports, names.

### What warrants a second pair of eyes
- `if-select` turns `c ? a : b` into `select` when both arms are "cheap" (consts, local/global reads, pure non-trapping
  arithmetic, depth ≤ 4); loads are excluded on purpose (they can trap).

### What should be done in the future
- README numbers, root README row; then more coverage.

### Code review instructions
- `src/inline.ts`, `src/opt.ts` (rules and checkTree); `scripts/03`–`06`.

### Technical details
- Static counts, ctk-c / clang (.s instructions): fib 83/68, sieve 105/161, matmul 210/242, nbody 293/498,
  mandelbrot 109/110, fannkuch 193/359, sha256 443/471, chacha20 627/405, crc32 127/146, quicksort 276/262,
  xorshift64 47/88, jacobi2d 229/197, binary_trees 210/405.

## Step 4: More tests (ABI, a printf in C, diagnostics), const objects, a wider inliner, word loads and stores

With the benchmarks agreeing, I spent this step on coverage and on the code the benchmarks showed was weak. Two new
test programs (the struct/union/varargs ABI and a small printf written in C on putchar) agree with clang at once.
A probe of 50 erroneous snippets found one real hole: assigning a `const` object was accepted. The inliner now takes
straight-line leaf functions (statements, then `return E`), which inlines the benchmarks' `mix32` and chacha20's
`load32_le`/`store32_le`; three peephole groups then turn the byte-by-byte little-endian accesses into word accesses.
Tests: 52 pass; the differential: 12/12 programs the same as clang in structured, `--goto-all` and `-O0` modes.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Keep improving correctness and code quality within C1, with evidence.
**Inferred user intent:** A compiler that is as good as it can be by morning, not just one that passes the minimum.
**Commit (code):** fa4e363 — "ctk-c: const objects, straight-line inlining, word loads and stores, ABI and printf test programs"

### What I did
- `test/programs/abi.c` (structs returned and passed by value, a struct through varargs, unions, a 10-argument call,
  function pointers returning structs) and `test/programs/printf.c` (a printf on putchar with widths, padding,
  `%lld`/`%llu`/`%x`/`%s`/`%c`); expected outputs from clang via `scripts/02-expected-from-clang.ts`.
- A scratch probe (`/tmp/.../neg/run.ts`, not committed) compiled 50 erroneous snippets and printed the diagnostic or
  "ACCEPTED". Everything was rejected with a position except `const int c = 1; c = 2;` (and three that clang also
  only warns about: excess initializer elements, `return 1` in a void function, an undeclared `__builtin_*`).
- `Sym.readonly` (tast.ts) and `Sema.topConst` (sema.ts): qualifiers are not in CType, so the declared object's own
  constness (the outermost non-array derivation decides; typedefs carry it) is kept on the symbol, and
  `checkModifiable` rejects assigning it or a `.` member of it. Tests in compile.test.ts, positive and negative.
- (`--check` and the `__heap_base` export landed in Step 3's commit 062860a.) wat.ts now prints the immutable
  `__heap_base` global without `mut`.
- inline.ts: candidates are straight-line (no `br*`, `blk`, `loop`, `return` inside, no calls, no `global.set`), at
  most 60 nodes; arguments to fresh caller locals, constants substituted for parameters the body never assigns; the
  callee's locals renumbered to fresh caller locals.
- opt.ts: constants to the right of commutative ops (`4 * i` was not becoming a shift: `mul-pow2` matches `x * c`),
  `store8`/`store16` masks dropped, `i32-load-le` (four byte loads at consecutive offsets of one quiet address, ors
  in any grouping, shifts 0/8/16/24 → one `i32.load align=0`), and a `combine-stores` `.each` pass over `seq`s (four
  adjacent byte stores of `v`, `v>>8`, `v>>16`, `v>>24` → one `i32.store align=0`; address and value must read no
  memory). Test: compile.test.ts checks both rewrites, and that `p[0] = w; p[1] = w >> 8; …` with `p` aliasing `w`
  stays four byte stores (and still returns the right answer).

### Why
- chacha20 was the benchmark furthest from clang (627 vs 405 instructions natively); its `load32_le`/`store32_le`
  were 4 byte accesses each where clang emits one word access.

### What worked
- Both new programs agreed with clang the first time (`same abi.c (exit 100, 179 bytes of output)`; printf.c the
  same in both modes).
- chacha20's module went from 2270 bytes (after the wider inliner) to 2074 bytes with the load/store rewrites; its
  WIR has no `load8_u`/`store8` left in the hot loops.

### What didn't work
- printf.c, first version: my printf has no `-` flag, so `[%-3d]` printed `[?3d]`, in ctk-c and clang alike (the
  test was wrong, not the compiler). Removed the `-` case before writing the expected output.
- `.match('x')` for a rule on any node: `TkError: rule const-right: the pattern 'x' must start with an op`. Wrote one
  rule per op (`i32.add(k, x)`, …) instead.
- My Monitor command used `pgrep -f "a\|b"` (`\|` is not alternation in pgrep's ERE), so it ended at once; I read
  the background task's output after its own completion notice instead.

### What I learned
- In `05-bench-native.ts`, "innermost loops" are a label and a later backward branch to it. clang's chacha20 round
  loop is closed by a forward jump to a trampoline block that jumps back, so the script misses it: reading
  `chacha20.clang.s`, its round loop is 145 instructions between the label and `jne .L__ctkw_f0_17`, plus the
  trampoline; ctk-c's is 177. The script's lists are a lower bound for clang's loops.
- The old inliner inlined `fib` one level into `bench_run` (calls were allowed in E); the new one does not inline
  functions that call, so fib's module shrinks back.

### What was tricky to build
- Store combining has to know the stores cannot change what the address or value read: `noMemory` (only locals,
  globals, constants and pure ops) rather than `quiet` (which allows loads).

### What warrants a second pair of eyes
- `combine-stores` changes behaviour only for a word that straddles the end of memory (partial write before the
  trap vs none). That is undefined behaviour in C; clang does the same.
- `readonly` covers the object itself and `.` members; `const int a[3]; a[0] = 1;` (through an index) and pointer
  qualifier conversions are not checked.

### What should be done in the future
- Re-run benchmarks (native and interpreter) with these changes, fill the README tables.

### Code review instructions
- `src/opt.ts` (the new rules and `combineStores`, `checkTree`), `src/inline.ts`, `src/sema.ts` `topConst`,
  `checkModifiable`; tests in `test/compile.test.ts`; `test/programs/abi.c`, `printf.c`.
- `cd apps/c && npm test`; `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/01-diff-clang.ts`
  (also `--goto-all`, `-O0`).

### Technical details
- Diagnostics checked by the new test lines: `t.c:1:37: error: cannot assign to variable 'c' with const-qualified
  type`, `duplicate case value '1'`, `'break' statement not in loop or switch statement`, `macro 'F' requires 1
  argument, but 2 given`, negative array size, `use of undeclared label 'nowhere'`.

## Step 5: Benchmarks re-run; exact loop counts; local.tee and direct inlined arguments; README filled in

I re-ran the three heavy scripts on the code of Step 4: every checksum still equalled clang's. Reading clang's
chacha20 assembler showed that the script's loop counting was wrong in both directions, so
`scripts/05-bench-native.ts` now finds natural loops on a control-flow graph rebuilt from the `.s`, and gained
`--asm DIR` to recount a kept run. Comparing decoded modules (not just byte sizes) showed ctk-c's chacha20 had 1003
wasm instructions to clang's 602; two small changes (`local.tee` at emission, plain reads passed straight into
inlined bodies) brought it to 881. Then the native and interpreter runs again, on commit d32383a, for the README.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Exit criterion 3 (checksums, sizes, hot-loop counts versus clang) with numbers that
hold up, and the README.
**Inferred user intent:** A fair, checkable comparison with clang.
**Commit (code):** d32383a — "ctk-c: local.tee, direct arguments when inlining, unknown builtins are errors; natural loops in the native script"; docs: the commit after it ("apps/c README …")

### What I did
- `emit.ts`: `local.set x` directly followed by `local.get x` becomes `local.tee x`. `inline.ts`: an argument that
  is a constant or a read of a local or global is substituted for a parameter the body never assigns (the body
  writes only its fresh locals and no globals); other arguments still go to fresh locals.
- A scratch decoder script (`inspect.ts` in my scratchpad, not committed) listing functions, instruction counts,
  exports and custom sections of a module.
- `sema.ts`: a call to an undeclared `__builtin_*` is an error (`use of unknown builtin '…'`, as clang), not an
  implicit declaration that would become an `env` import. Test line in compile.test.ts.
- Ran, behind the timing guard: `04-c-testsuite.ts --failures`, `05-bench-native.ts --keep …/nat2`,
  `03-bench-checksums.ts --div 10` (on fa4e363); `04-c-testsuite.ts` again after the builtin change; then
  `05-bench-native.ts` and `03-bench-checksums.ts --div 10` again on d32383a.
- `05-bench-native.ts` `loops()`: per function (split at global labels), basic blocks split at labels and after
  jumps/`ret`/`ud2`, dominators (iterative), back edges (a branch to a dominator), natural loop bodies (merged per
  header), innermost = no other header inside; size = the body's instructions. `--asm DIR` recounts kept `.s` files.
- README: the native table (checksums and totals from the run, loops recounted with `--asm`), the interpreter
  table, an evidence-only paragraph on how to read them, the known gaps ranked; design doc: goto layout prose fixed
  (`br $B[j]`, matching the figure), emission/provenance, testing and status.

### Why
- The old rule (a label and a later backward branch to it) counted exit blocks placed between label and branch, and
  missed loops closed through a jump block placed after them.

### What worked
- c-testsuite unchanged: freestanding 158 parse / 158 type-check / 157 compile; with the shim 220 / 219 / 217.
- Native, full n, all equal clang's (`all native checksums equal clang's`), same values as Step 3.
- Interpreter (`--div 10`), on fa4e363 and again on d32383a: `all checksums equal clang's` (binary_trees
  1452034711, the rest as in Step 3).
- Native on d32383a: the same checksums, `.s` totals and loop lists as on fa4e363 (the `local.tee` and argument
  changes do not change the backend's x86-64 output).
- Decoded modules (d32383a), ctk-c / clang: chacha20 881 / 602 wasm instructions (was 1003 before this step), sha256
  759 / 712, jacobi2d 429 / 373; in the other ten clang's module has more instructions. clang has fewer functions
  in 10 of 13 (it inlines `block`, `chacha20_xor`, …).
- chacha20's round loop, by the new counter: 160 instructions (ctk-c) against 157 (clang); by hand earlier: ctk-c
  141 + a 19-instruction jump block with 46 stack references, clang 145 + 12 with 39.

### What didn't work
- First reading of the chacha20 counts (old script): `[... 177] | [19 25 31]` suggested ctk-c's round loop was 177
  instructions and clang had none that large; both numbers were artifacts of the counting rule.
- I first wrote in the README that clang's modules are bigger because they carry `__wasm_call_ctors` and runtime
  set-up; decoding them showed no such function (chacha20: 1 function, exports `memory`, `bench_run`). The real
  extra is two custom sections (`producers` 46 bytes, `target_features` 28 bytes) and more code. Rewrote the note
  from the decoded counts before committing.
- My README said `volatile` holds because no pass merges memory accesses; the new word load/store rewrites do merge
  byte accesses, and volatile is not tracked. Corrected the README and design doc, listed under known gaps.

### What I learned
- Static instruction totals changed with the Step 4 rewrites: chacha20 627 → 544, fib 83 → 64 (fib is no longer
  inlined into bench_run), crc32 127 → 116, binary_trees 210 → 166.

### What was tricky to build
- Dominators on blocks that end in conditional jumps: the fall-through successor exists only when the block does not
  end in `jmp`, `ret` or `ud2`.

### What warrants a second pair of eyes
- `loops()` ignores indirect jumps (none appear in the backend's text today besides the init tail call).

### What should be done in the future
- N/A for C1 beyond the known gaps in the README.

### Code review instructions
- `scripts/05-bench-native.ts` `loops()`; recount with `--asm DIR` on a `--keep DIR` run.

### Technical details
- Tables: apps/c/README.md "Checking the output" (interpreter: checksums, bytes, functions, wasm instructions;
  native: checksums, `.s` totals, innermost natural loops).
- chacha20 round loop by hand (nat2 `.s`): ctk-c 141 + 19-instruction jump block, 46 stack references; clang 145 +
  12, 39.

## Step 6: Where C1 stands (hand-off)

Phase C1's exit criteria are met and committed on `ctk-008/c` (last code commit d32383a, docs b7603b4); nothing was
pushed. What works: C11 (freestanding) compiles to wasm32 modules that apps/wasm decodes, validates, interprets and
compiles to x86-64; 52 tests pass in `apps/c` (12 programs × structured and `--goto-all`, preprocessor, compiler and
benchmark tests) without clang; the differential script finds the 12 programs the same as clang in structured,
`--goto-all` and `-O0` modes; all 13 benchmarks give clang's checksums on the interpreter (n/10) and natively (full
n); c-testsuite 220 parse / 219 type-check / 217 compile with the header shim (158/158/157 without).

### Evidence and commits
- 2447378 (end to end), 062860a (benchmarks, inliner, c-testsuite fixes), fa4e363 (const, word loads/stores, ABI
  and printf programs), d32383a (local.tee, inlined arguments, builtins, natural-loop counting), b7603b4 (README).
- Outputs quoted in Steps 3–5; tables in apps/c/README.md.

### Noteworthy decisions or failures
- Changed from the design: `return` emits the epilogue before each `return` (no outer block); wasm's `block` is the
  op `blk`; inlining and pruning exist (not planned for C1); qualifiers stay out of CType (a symbol flag for const).
- No apps/wasm bug found; no toolkit change (so no QuickJS run was needed). Outside apps/c: the root README row,
  `apps/wasm/package.json` `exports`, the new `apps/wasm/src/index.ts`, and the lockfile's workspace entry.

### Remaining requirements and next action
- What does not work (README "Known gaps", ranked): no libc (C2); VLAs; extern variables need a definition (no
  linker); qualifiers beyond object-level const, and volatile vs the word rewrites; goto/labels in statement
  expressions; `long double` = `double` and single-scalar structs by pointer (not clang's ABI); a small optimizer.
- Next: C2 (libc in apps/c/libc compiled by ctk-c, multi-file input, WASI imports), then C3 (optimizations; RV32
  through apps/wasm once its backend accepts `memory.copy`/`memory.fill` and the saturating truncations).
