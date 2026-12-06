---
Title: 'Diary: PR 5 review fixes'
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T13:21:56.260037517-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: PR 5 review fixes

The five open review comments of Codex's automated review on PR #5 (github.com/go-go-golems/compiler-toolkit, branch
`ctk-006/wasm`, which now also holds the RV32 backend and ctk-c from PRs #6 and #7), each reproduced, fixed with a
regression test that fails before the fix, and the user's second question: would systematic testing (fuzzing or a
test suite) have found them? Work in the worktree `compiler-toolkit-wt/wasm`. Entries are in chronological order.

## Step 1: The brief and the five comments

I took the coordinator's brief, created this diary, read the five comments in full with
`gh api repos/go-go-golems/compiler-toolkit/pulls/5/comments` and checked the worktree: branch `ctk-006/wasm` at
2e86dfb ("Merge pull request #6 from go-go-golems/ctk-007/rv32"), clean.

### Prompt Context
**User prompt (verbatim):** "also address the issues in https://github.com/go-go-golems/compiler-toolkit/pull/5 and see if those could be found by fuzzing or so?"
**Assistant interpretation:** Through the coordinator: fix the five open Codex review comments on PR #5 (ids
4815134710, 4815134712, 4817443331, 4818086820, 4818086831), each reproduced first and fixed with a regression test
that fails before and passes after; then, per bug, say which of our systematic tools (the Csmith campaign and the rule
checker of CTK-011, the WebAssembly spec suite, c-testsuite, GCC torture) would have found it, or which cheap addition
would, and build the small additions. Gates: `npm test` of every workspace, the spec suites v1 and v2 on all engines,
c-testsuite and GCC torture for apps/c changes, heavy runs on uu.local. Commit on `ctk-006/wasm`; no push, no GitHub
comments.
**Inferred user intent:** PR #5 can be merged with the review addressed, and we learn whether our fuzzing and test
suites have blind spots that let these bugs through.
**Commit (code):** N/A

### What I did
- `docmgr doc add --ticket CTK-006 --doc-type log --title "Diary: PR 5 review fixes"` created this file (number 11).
- Read the comments:
  1. 4815134710 `packages/rv32/src/asm.ts:308`: layout aligns addresses with `(dot + 3) & ~3`, signed; `ret` at
     `base: 0x90000000` throws `RangeError: Invalid typed array length: -4294967292`.
  2. 4815134712 `apps/wasm/src/spec/native.ts:176`: an `assert_return` reply is decoded as hex before its status is
     checked; `trap 1 unreachable` throws `SyntaxError: Cannot convert 0xunreachable to a BigInt`.
  3. 4817443331 `apps/wasm/src/runtime.ts:267`: `table.copy` spreads the source entries into `splice`; 200,000 entries
     exceed the argument limit and the interpreter reports `Trap: call stack exhausted`.
  4. 4818086820 `apps/c/src/codegen.ts:942`: GNU `a ?: b` evaluates `a` twice; `int i=4; int a=i++ ?: 9; return
     10*a+i;` gives 56, not 45.
  5. 4818086831 `apps/c/src/sema.ts:1386`: a compound assignment on an unsigned bit-field narrower than int computes
     in the declared type; `s.x /= -2` with `unsigned x:3 = 6` leaves 0, not 5.

### Why
The comments are the review's open items; the brief asks for reproduction before any change.

### What worked
N/A

### What didn't work
N/A

### What I learned
N/A

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/wasm`, branch `ctk-006/wasm`, base 2e86dfb.

## Step 2: Comment 1, the assembler at addresses in the upper half

Reproduced: `assemble` throws for any base at or above 0x80000000. The three `. = ALIGN(4)` sites in the layout
(`sizeAll`, the call-relaxation trips of `ldLayout`, and the alignment before the jump tables in `assemble`) used
`(dot + 3) & ~3`, which yields a signed 32-bit number, so a section's address became negative while `base` stayed
positive and the image size `end - base` came out as 4 - 2^32. They now use one `align4` helper written with
arithmetic. Two regression tests fail before and pass after.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Fix comment 4815134710 with a regression test.
**Inferred user intent:** RV32 code can be assembled for any valid base.
**Commit (code):** fb30759 — "packages/rv32: the assembler keeps addresses unsigned at and above 2 GiB (PR #5 review)"

### What I did
- Reproduced with a scratch script (`ret` at four bases) run from `packages/rv32` with
  `node --conditions=ctk-source c1-tmp.ts`:
  ```
  40000000 ok size 4 f at 40000000
  7ffffff0 ok size 4 f at 7ffffff0
  80000000 THROWS RangeError: Invalid typed array length: -4294967292
  90000000 THROWS RangeError: Invalid typed array length: -4294967292
  ```
- Grepped for other alignments: `image.ts`'s `align4` aligns file offsets inside an image (small numbers) and
  `apps/wasm/src/backend/rv32/emit.ts` aligns a frame size; neither is an address. Everything else in `assemble` already
  works on unsigned addresses (`>>> 0` for externals, `| 0` only for pc-relative offsets and `split`).
- Tests, written before the fix:
  - `packages/rv32/test/encode.test.ts`, "code in the upper half of the address space": `ret` at 0x90000000 gives
    bytes `82 80 00 00` and `f` at 0x90000000; two functions, a call, an `lla` and a jump table at base 0x7ffffff8,
    across 2 GiB: every symbol unsigned and the table word is the label's address.
  - `packages/rv32/test/image.test.ts`, "fuzz units at bases across the address space": the property the existing
    relocation test checks at one other base (BASE + 0x123400), now at 0x7ffffff0, 0x80000000, 0x90000000,
    0xc0000004 and 0xffe00000 for 40 fuzz units (seed 11): `assemble` at the base gives the bytes `relocate` gives
    from the image linked at BASE, and every symbol lies inside [base, base + size).
- `node --conditions=ctk-source --test --test-name-pattern='upper half' test/encode.test.ts test/image.test.ts`
  before the fix: `ℹ pass 0`, `ℹ fail 2` (`RangeError: Invalid typed array length: -4294967292` and `-4294967208`);
  after: `ℹ pass 2`, `ℹ fail 0`.
- `npm test` in `packages/rv32`: `ℹ tests 30`, `ℹ pass 30`, `ℹ fail 0`.

### Why
`x & ~3` is a 32-bit signed operation in JavaScript. An address past 4 GiB must not wrap either: with arithmetic it
stays past `HIGH` and `assemble`'s existing check ("code near address 0 or 4 GiB") refuses it, where `>>> 0` would wrap
it to a small number.

### What worked
The existing image property (encoder at base B equals the image relocated to B) was the right oracle; it only needed
more bases.

### What didn't work
N/A

### What I learned
The relocation property test existed but sampled one base, 0x49123400, in the lower half; every test and every
caller used BASE = 0x48000000 (the P4's address space), so nothing ever assembled above 2 GiB.

### What was tricky to build
Binding the externals far from every tested base, so that no call is relaxed and the code stays base-free at every
base; otherwise `assemble` with `syms` and `relocate` legitimately differ.

### What warrants a second pair of eyes
`align4` is only for non-negative numbers (addresses); all three callers pass `base` plus sizes.

### What should be done in the future
N/A

### Code review instructions
`packages/rv32/src/asm.ts` (`align4` and its three uses); the two tests named above.

### Technical details
`(0x90000000 + 3) & ~3` is -1879048192; the image size was `end - base` = 4 - 2^32.

## Step 3: Comment 2, the native spec runner decoding a trap as results

Reproduced: `runScriptNative` decoded every word of an `assert_return` reply with `BigInt('0x' + v)` before looking
at the reply's status, so a `trap 1 unreachable` (or `error no exported function`) reply threw a `SyntaxError` out of
the reply loop, and the script's other results were lost (`spec/main.ts` then records the whole script as one failure
with the stack). Now a reply other than `ok` fails its assertion with the reply as the reason, and each reply handler
runs under its own try/catch, so one unreadable reply fails its own command and not the ones after it.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Fix comment 4815134712 with a regression test.
**Inferred user intent:** A native wrong result shows up as that assertion's failure, with the rest of the script
still counted.
**Commit (code):** d611b01 — "apps/wasm: native spec replies checked before decoding; table.copy without an argument spread (PR #5 review)"

### What I did
- Test first, in `apps/wasm/test/native.test.ts`: a hand-written module (the tests' `wasm()` helper) with `f` =
  `unreachable` and `g` = 42, and a script `module; assert_return f() = 1; g() = 42; g() = 43; nope() = 0` written to
  `apps/wasm/out/test-native-replies/` and run with `runScriptNative` (`dir` option). It expects 2 passed and exactly
  three failures: `f() = trap 1 unreachable`, `g() = [2a]`, `nope() = error no exported function`.
- Before the fix:
  `node --conditions=ctk-source --stack-size=4000 --test --test-name-pattern='assert_return whose call traps' test/native.test.ts`
  gave `ℹ fail 1` with `SyntaxError: Cannot convert 0xunreachable to a BigInt`, the reviewer's error.
- Fix in `apps/wasm/src/spec/native.ts`: `if (k !== 'ok') return fail(c, `${call(c)} = ${reply}, expected [...]`)`
  before decoding; the handler loop wraps `h.on(reply)` and turns a throw into `fail(h.c, 'reply "…": message')`.
- After: `ℹ pass 1`, `ℹ fail 0`.
- Checked the other runners: `spec/rv32emu.ts` and `spec/rv32board.ts` catch the trap (`Trap32`, `BoardTrap`) before
  comparing results and run each command under the per-command try/catch; they do not have this bug.

### Why
The host's replies are `ok <hex>…`, `trap <code> <message>`, `link <message>` or `error <message>` (`native/host.c`);
only `ok` carries result words.

### What worked
`runScriptNative`'s `dir` option takes any script directory, so a four-command script exercises the reply path
without the spec suite.

### What didn't work
N/A

### What I learned
The bug only shows when native code is wrong (a trap where the interpreter returns a value), so the spec suite, which
passes, never reached it. It did not hide a failure (the script still counted as failed), but it hid which assertion
failed and dropped every other result of the script.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The defensive try/catch around `h.on(reply)`: a handler bug now fails its command with the reply and the message,
rather than ending the script; the stack is not printed.

### What should be done in the future
N/A

### Code review instructions
`apps/wasm/src/spec/native.ts` (the `assert_return` handler and the reply loop); the test at the end of
`apps/wasm/test/native.test.ts`.

### Technical details
N/A

## Step 4: Comment 3, table.copy spreading a large table into splice's arguments

Reproduced: `Instance.tableCopy` did `td.elems.splice(d, n, ...ts.elems.slice(s, s + n))`; the spread passes n
arguments, which overflows the JavaScript stack, and `invoke` turns that RangeError into `Trap: call stack exhausted`.
It now copies one entry at a time, from the end when the copy goes to higher indices within one table. A new test file
runs the interpreter against node's own WebAssembly on a table of 2^20 entries.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Fix comment 4817443331, keeping overlapping-copy semantics, with a regression test.
**Inferred user intent:** The interpreter handles valid modules with large tables as a real engine does.
**Commit (code):** d611b01 (with Step 3)

### What I did
- Extended the test helper `apps/wasm/test/asm.ts`: `wasm()` takes `table` (a funcref table 0 of that many entries)
  and `elems` (active segments `[offset, funcs]`); `I.call_indirect(type)` and `I['table.copy']`.
- Reproduction (scratch script, kept as `/tmp/claude-1000/s/143966256292/scratchpad/pr5/c3.ts`, run from
  `apps/wasm/out/scratch/`): a table of N entries, `table.copy(0, 0, N)` in our interpreter and in node's WebAssembly.
  ```
  $ node --conditions=ctk-source out/scratch/c3.ts            # N = 200000, node's default stack
  table.copy(0, 0, 200000): ours Trap: call stack exhausted; node ok
  $ node --conditions=ctk-source --stack-size=4000 out/scratch/c3.ts 200000
  table.copy(0, 0, 200000): ours ok; node ok
  $ node --conditions=ctk-source --stack-size=4000 out/scratch/c3.ts 1000000
  table.copy(0, 0, 1000000): ours Trap: call stack exhausted; node ok
  ```
  So the reviewer's 200,000 fails on node's default stack (how `apps/wasm`'s `npm test` runs), and the spec runner's
  `--stack-size=4000` only moves the limit to between 500,000 and 1,000,000 entries.
- Test first: `apps/wasm/test/node-differential.test.ts`, a 2^20-entry table with three element segments, six copies
  (in place; overlapping to higher indices; overlapping to lower; lower half over upper; a small one; out of bounds),
  and after each the outcome of `probe(i)` (call_indirect of entry i) at 17 indices, ours against node's.
- Before the fix: `node --conditions=ctk-source --test test/node-differential.test.ts` → `ℹ fail 1`,
  `AssertionError: table.copy(0, 0, 1048576)`, actual `'trap'`; the same with `--stack-size=4000`.
- Fix in `apps/wasm/src/runtime.ts` `tableCopy`: a loop, backwards when `to === from && d > s`.
- After: `ℹ pass 1`, `ℹ fail 0`, also with `TK_CHECKS=1`; the scratch script at 4,000,000 entries: `ours ok; node ok`;
  `node --conditions=ctk-source --stack-size=4000 src/spec/main.ts v2 table_copy table_init table_grow table_fill elem bulk`:
  `v2: 2813 passed, 0 failed`.
- Mutation check: with the backward branch disabled (`if (false) for …`) the test fails with `entries after
  table.copy(1, 0, 1048575)`; restored.

### Why
A loop needs no arguments and no temporary copy; the direction rule is memmove's.

### What worked
node's WebAssembly is a complete, correct oracle that ships with the test runner; the probes compare engines through
the module's own `call_indirect` since function references cannot be compared across engines.

### What didn't work
My first version of the test compared `String(ours.invoke(...))` (`''`, an empty result list) with
`String(theirs.copy(...))` (`'undefined'`) and failed after the fix too: `'' !== 'undefined'`. The test now maps a call
that returns to `'ok'`.

### What I learned
The interpreter is only as robust as its stack depth where it spreads; other spreads in `apps/wasm/src` (`push(...)`
of successor lists, assembler lines per function, `Math.max(...items)`) are bounded by the code's size rather than by
a runtime value, so they are not this bug, though a very large function could reach them.

### What was tricky to build
Overlap in both directions must be checked through entries whose order is visible: the segments put f0, f1, f2 at the
start, f1, f2 in the middle and f2, f1, f0 at the end, so a forward copy to higher indices smears f0 and a probe shows
it.

### What warrants a second pair of eyes
N/A

### What should be done in the future
Extend `node-differential.test.ts` to memories (memory.copy, memory.fill, memory.grow near the limits) and to
table.init, table.fill and table.grow at large sizes.

### Code review instructions
`apps/wasm/src/runtime.ts` `tableCopy`; `apps/wasm/test/node-differential.test.ts`; `apps/wasm/test/asm.ts`.

### Technical details
node's limit on spread arguments depends on the stack size. Measured here: 200,000 entries fail on the default stack; with `--stack-size=4000`, 500,000 pass and 1,000,000 fail.

## Step 5: Comment 4, GNU `a ?: b` evaluated its first operand twice

Reproduced at -O0 and -O1. The parser repeats the condition as the middle operand (`a = c`), sema made the true arm
`convert(c, t)`, and codegen generated the condition and the arm separately, so `c` ran twice when nonzero. Sema now
marks the node `omitted`, and codegen evaluates `c` once into a local, tests it, and converts the local for the true
arm; with the value discarded, it is `c` then `if (!c) b`. The test program `gnu.c` has the new cases, its
`.expected` regenerated from clang.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Fix comment 4818086820, also for a discarded result, with a regression program checked
against gcc or clang.
**Inferred user intent:** ctk-c's GNU extension behaves as GCC's.
**Commit (code):** a3d91af — "apps/c: GNU `a ?: b` evaluates a once; bit-fields promote in compound assignment and as an assignment's value; `b++` on a _Bool (PR #5 review)"

### What I did
- Reproduced with `/tmp/claude-1000/s/143966256292/scratchpad/pr5/c4.c`
  (`int i = 4; int a = i++ ?: 9; return 10 * a + i;`): `gcc` and `clang` exit 45;
  `node --conditions=ctk-source --stack-size=4000 src/cli.ts -O0 --run c4.c` and `-O1`: exit 56.
- `apps/c/test/programs/gnu.c`: a function `elvis_once` with `i++ ?: 9` (nonzero and zero), a counted call as the
  operand converted to `long long` and to `double`, discarded as a statement and under `(void)`, a pointer operand
  (`name_or("x") ?: "none"`, `name_or(0) ?: "none"`), and the number of calls. `.expected` from clang with CTK-008's
  `scripts/02-expected-from-clang.ts apps/c/test/programs/gnu.c apps/c/test/programs/structs.c`: only lines added
  (`elvis i++ = 45`, `elvis i++ zero = 91`, `3`, `2.5`, `x`, `none`, `elvis calls = 7`).
- Before the fix,
  `node --conditions=ctk-source --stack-size=4000 --test --test-name-pattern='^(gnu|structs)\.c' test/programs.test.ts`:
  `ℹ fail 4`; gnu.c printed `elvis i++ = 56` and `elvis calls = 10` (three extra calls: every nonzero operand).
- Fix: `tast.ts` gives `cond` a field `omitted`; `sema.ts` `conditional` sets it when `e.a === e.c`; `codegen.ts`
  `omittedCond(e, want)`: `local = c; if (local) convert(local) else b`, or without a value `local = c; if (local) {}
  else genVoid(b)`. `e.a` stays `convert(c, t)` so `constValue` still folds `1 ?: 2` in constant expressions.
- After: c4.c exits 45 at -O0 and -O1; `test/programs.test.ts` in both modes: `ℹ tests 28`, `ℹ pass 28`, `ℹ fail 0`;
  CTK-008's `01-diff-clang.ts` (default, `-O0`, `--goto-all`): `14/14 programs behave the same` each.
- Looked at the code for cheap operands (`x ?: y`, `int ?: long long`, `(*p)++ ?: 7`): ctk-c's `if-select` rule still
  makes them a `select`, with the `local.tee` of the operand in the first arm, which wasm evaluates first.

### Why
The local is set before the `if`, not `tee`d in its condition: `opt.ts`'s `if-select` refuses arms that read a local
the condition writes, so a `tee` in the condition would have cost the select.

### What worked
N/A

### What didn't work
N/A

### What I learned
The TAST goes only to codegen (ctk-c's optimizer runs on the wasm IR), so a flag on the node is safe; nothing clones
TAST nodes.

### What was tricky to build
N/A

### What warrants a second pair of eyes
`omittedCond`'s test uses `toBool` for i64 and float operands and the local itself for i32 (as `cond` does).

### What should be done in the future
N/A

### Code review instructions
`apps/c/src/codegen.ts` `omittedCond` and its two callers; `apps/c/src/sema.ts` `conditional`; `apps/c/src/tast.ts`;
`apps/c/test/programs/gnu.c`.

### Technical details
N/A

## Step 6: Comment 5, compound assignment on a bit-field that promotes

Reproduced, and wider than the comment: sema computed the arithmetic type of `op=` from the bit-field's declared type
instead of its promoted one, which is wrong for `/=` and `%=` (and `>>=` by a sign) on `unsigned x:3`, on `unsigned
long long v:3`, on `long long w:5` with an unsigned operand and on `unsigned y:31`. Probing the neighbourhood against
gcc and clang showed a second case of the same rule: the value of an assignment, compound assignment or `++x` to such
a bit-field kept the declared type, so `(s.x = 5) / -1` gave 0 where gcc and clang give -5. Both are fixed through one
helper, `bitFieldPromotion`, which `rvalue` already applied.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Fix comment 4818086831 (promoted type for the arithmetic, the lvalue for the store),
with a regression program.
**Inferred user intent:** Bit-field arithmetic in ctk-c matches GCC and clang.
**Commit (code):** a3d91af (with Step 5)

### What I did
- Reproduced with `/tmp/claude-1000/s/143966256292/scratchpad/pr5/c5.c` (`s.x /= -2` and `t.x %= -4` on
  `unsigned x:3 = 6`, exit `s.x * 10 + t.x`): gcc and clang exit 52, ctk-c -O0 and -O1 exit 6.
- Probed with `c5b.c` (printf, 13 cases) on gcc, clang and ctk-c -O0/-O1 (side by side with `paste`). gcc and clang
  agree on all but `(s.x++) / -1` (gcc -3, clang 0: the type of a post-increment of a bit-field is the
  implementation's). Before the fix ctk-c differed on 9 lines: `x/=-2 0`, `x%=-4 6`, `v/=-2 0`, `w/=3u -1`,
  `y/=-2 0`, `(x/=-1)/-1 0 x 0`, `(x=5)/-1 0`, `(++x)/-1 0`.
- `apps/c/test/programs/structs.c`: `bitfield_ops()` with those cases except the post-increment, `.expected` from
  clang (12 lines added). Before the fix the test failed (`ℹ fail 4` together with gnu.c, Step 5), e.g. `+ 'x /= -2 =
  0'`, `- 'x /= -2 = 5'`, `+ '(x = 5) / -1 = 0'`, `- '(x = 5) / -1 = -5'`.
- Fix in `apps/c/src/sema.ts`: `bitFieldPromotion(l)` is `rvalue`'s existing rule (int when every value fits, C11
  6.3.1.1p2 and GCC's rule for other declared types), now a method. `assign` computes `ct` from `bf ?? lt` (and
  `promote(bf ?? lt)` for shifts) and wraps the `assign`/`opassign` node in a conversion to int when `bf` is set;
  `incdec` does the same for pre-increment only. The node's own type stays the declared type, so codegen's
  read-modify-write converts `old` from the declared type to `ct` and back, and stores through the lvalue as before.
- After: c5.c exits 52 at -O0 and -O1; c5b.c matches clang line for line at both levels; the program tests and
  `01-diff-clang.ts` as in Step 5.

### Why
C11 6.5.16p3: an assignment's value has the type of the left operand after lvalue conversion, which for a bit-field
promotes as a read does; `E op= F` is `E = E op F` with E evaluated once. Wrapping in a conversion keeps the store
path untouched, and `genVoid` of an integer conversion generates only its operand, so a discarded assignment costs
nothing more.

### What worked
Diffing three compilers side by side on a dozen one-line cases found the second half of the bug in minutes.

### What didn't work
N/A

### What I learned
GCC and clang disagree on the value of `bf++`; ctk-c keeps clang's behaviour there, since its test expectations are
clang's.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The extension beyond the comment (an assignment's value promoted). It changes the type of every assignment to a
narrow bit-field used as a value: e.g. `unsigned long long v:3`, `(s.v = 5)` now has type int, as for gcc and clang.

### What should be done in the future
N/A

### Code review instructions
`apps/c/src/sema.ts`: `bitFieldPromotion`, `rvalue`, `assign`, `incdec`; `apps/c/test/programs/structs.c`.

### Technical details
`s.w /= 3u` on `long long w:5 = -4`: in int, -4 converts to unsigned 4294967292, / 3 = 1431655764, whose low five
bits 10100 are -12 as a signed 5-bit field; in long long, -4 / 3 = -1.

## Step 7: Script 46 on the fixes finds one more: the value of `b++` on a `_Bool`

To check comments 4 and 5 against a systematic test, I ran CTK-011's targeted generator `46-narrow-ops.ts` (the fuzz
agent's, uncommitted in its worktree `rw-fuzz`; I copied it to my scratchpad with its three imports pointed at this
worktree and did not touch the original). After my fixes it still reported 2 findings, both `s.b=1; t = s.b++ ?: 9`
(gcc and clang 1, ctk-c 9). That is not `?:`: the value of a post-increment of a `_Bool` was 0 everywhere. Codegen's
`rmw` kept the old value with a `local.tee` inside the argument it passed to `compute`, and `++` on a `_Bool` computes
the constant 1 without using its argument, so the `tee` was dropped and the result read an unset local. It now sets
the local first. Not a regression of Step 5 (before it, the operand ran twice and the condition saw 0 too); a
pre-existing wrong-code bug, which I fixed because it is one line and the fuzzing asked for here found it.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Validate comments 4 and 5 with the existing generator; fix what it finds in the same code.
**Inferred user intent:** ctk-c agrees with gcc and clang on these constructs, not just on the reported lines.
**Commit (code):** a3d91af (with Step 5)

### What I did
- `sed "s#'../../../../../../apps/c/src/#'<this worktree>/apps/c/src/#" …/rw-fuzz/…/46-narrow-ops.ts >
  /tmp/claude-1000/s/143966256292/scratchpad/pr5/s46/46-narrow-ops.ts`, run from `apps/c` with `--work` in the
  scratchpad: `46-narrow-ops: 24 lvalue kinds, 8520 cases, each at -O0 and -O1: 2 differ from gcc and clang; 28 differ
  from gcc as clang does`, the two being `-O0 s.b=1; t = s.b++ ?: gcc 1 1, clang 1 1, ctk-c 9 9` and the same at -O1.
- Minimal program `c6.c`: `_Bool b = 1; int u = b++;` gives u 0 with ctk-c -O0 and -O1, 1 with gcc; also through a
  struct member, a local, and in `(s.b++) ? 7 : 9` (ctk-c 9, gcc 7).
- Test: `apps/c/test/programs/misc.c` gets `b++` and `b--` from 1 and from 0, on a local and a member;
  `.expected` from clang (the new lines, and `__LINE__ = 71` became 88, the program having grown). Before the fix:
  `ℹ fail 2` (`+ 'bool b++ = 1'`, `- 'bool b++ = 11'`, `+ 'bool member++ = 1'`, `- 'bool member++ = 11'`).
- Fix in `apps/c/src/codegen.ts` `rmw`, the post path: `seq(setup, set(t, load(lv)), store(lv, compute(get(t))),
  get(t))` instead of `compute(tee(t, load(lv)))`.
- After: `c6.c` matches gcc at -O0 and -O1; `test/programs.test.ts` in both modes `ℹ pass 28`, `ℹ fail 0`; script 46
  on the fixed tree: `0 differ from gcc and clang; 28 differ from gcc as clang does`, exit 0.
- Script 46 on the original `apps/c/src` (`git stash push apps/c/src`, run, `git stash pop`): `414 differ from gcc
  and clang; 28 differ from gcc as clang does`, the fuzz agent's numbers: `/=` 80 and `%=` 80 on unsigned bit-fields,
  and `x++ ?: 9` with the lvalue after it on every type (the `_Bool` pair among them).

### Why
`compute` is a callback that may ignore its argument; keeping the old value must not depend on it.

### What worked
Running somebody else's generator against my fix, rather than only my own regression lines.

### What didn't work
N/A

### What I learned
46 counted the `_Bool` lines under bug (a), `?:`; with `?:` fixed, they stood out as their own bug.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The post-increment code shape changes for every type (a `local.set` and `local.get` where a `local.tee` was); the
value is the same, and ctk-c's optimizer sees the same expressions.

### What should be done in the future
N/A

### Code review instructions
`apps/c/src/codegen.ts` `rmw`; `apps/c/test/programs/misc.c`.

### Technical details
The 28 implementation-defined lines are `unsigned long long` bit-fields of 33 and 40 bits with `/=` and `%=`: gcc
computes in the field's width, clang and ctk-c in `unsigned long long` (CTK-011 diary 04, Step 14).

## Step 8: Would fuzzing or a test suite have found them? Evidence per bug, and three cheap additions

The user's second question. I checked each of our systematic tools against each bug, and built the cheap additions
that were missing: a property test over assembler bases (Step 2), a differential test against node's WebAssembly
(Step 4), a harness-mutation script for the spec runners (new, script 28), and a generator for the value of
assignments (new, script 29) that complements CTK-011's script 46. Each finds its bug on the code before the fix and
nothing after it.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Per bug, which of Csmith, the rule checker, the spec suite, c-testsuite or GCC torture
finds it, and if none, a cheap addition that does, shown to find it.
**Inferred user intent:** Know the blind spots of the testing, and close the cheap ones.
**Commit (code):** the ticket commit after a3d91af (scripts 28, 29; the `dir` option of spec/rv32emu.ts is in d611b01)

### What I did
- **Csmith** (2.3.0, git 30dccd7; `csmith --help`): `--bitfields`, `--compound-assignment`, `--divs` and `--safe-math`
  are on by default, and no option mentions GNU extensions or conditionals. CTK-011's fuzz diary (04, Step 14)
  counted 60 programs: compound operators on bit-fields are only `&= += -= ^= |=` (28, 173, 71, 24, 19); `*= /= %=
  <<= >>=` never occur, because Csmith writes them as `x = safe_div_…(x, y)`, where the promotion is a function
  call's; and no `?:` with an empty middle. For `+ - & ^ |` the low bits are the same in int and unsigned, so bug 5
  cannot show; bug 4 cannot be generated. Csmith also never uses an assignment's value in a context that tells int
  from unsigned.
- **The rule checker** (`45-rule-check.ts`) checks ctk-c's optimizer rules and passes on the wasm IR; bugs 4, 5 and
  the `_Bool` one are in sema and codegen and show at -O0, so it cannot see them.
- **c-testsuite** (220 programs) and **GCC torture** (1,701): a scan (`scan.py` in the scratchpad: comments, strings
  and character literals removed, then `\?\s*:` and files with bit-fields and `/= %= *= <<= >>=`). c-testsuite: no
  `?:`, no such compound assignment. Torture: one `?:`, in `pr68249.c` (`m = b || c < 0 || c > 1 ? : c;`), whose
  operand has no side effects, so evaluating it twice is invisible; three files with bit-fields and those operators:
  `20040709-1.c` and `-2.c` (`y.k %= 15`, a positive divisor, where int and unsigned agree) and `20190820-1.c`
  (`num >>= shift` on a plain variable).
- **The WebAssembly spec suite** for bugs 1–3: the RV32 backend and every test assemble at BASE 0x48000000 (the P4's
  address space, all below 2 GiB), and the one relocation test moved code to 0x49123400 only, so bug 1 is not
  reachable from the suite. Bug 2 is in the runner's failure path, which a passing suite never runs. Bug 3: the
  largest tables in the spec modules (a scratch scan of all 1,867 v1 and 2,821 v2 modules) are 1,000 entries
  (`elem`), and the `table_copy` modules have 128; the copy overflows from about 200,000 (default stack). ctk-c never
  emits `table.copy`, so Csmith through ctk-c cannot reach it either.
- **Cheap additions, each shown to find its bug on the code before the fix:**
  1. Bug 1: the property test in `packages/rv32/test/image.test.ts` (Step 2), the encoder at five bases from
     0x7ffffff0 to 0xffe00000 against `relocate`: before, `RangeError: Invalid typed array length`.
  2. Bug 2: `scripts/28-spec-harness-mutation.ts` (new). It turns every `assert_trap` of an invoke into an
     `assert_return` with no results, so every engine is wrong on purpose, and checks that each runner (interp, native,
     rv32emu) reports exactly those commands as failures, names their lines, and does not throw. I gave
     `spec/rv32emu.ts` the `dir` option the other two runners have, so it can run a mutated script. On six scripts
     (v1 traps, conversions, memory_trap, call_indirect; v2 table_copy, memory_fill: 1,490 mutated assertions) with
     `native.ts` stashed to the original: `FINDING native v1:traps: 32 assertions made wrong; the runner threw:
     SyntaxError: Cannot convert 0xinteger to a BigInt`, and the same for all six (`0xout`, `0xindirect`,
     `0xuninitialized`); exit 1. With the fix: 18 lines `ok`, "every runner reports every wrong result and goes on",
     exit 0. Its first two versions failed on my own mistakes: the native runner's work directory inside the
     read-only Go module cache (`EACCES: permission denied, mkdir '/home/manuel/go/pkg/mod/…/native/v1/traps'`), then
     `copyFileSync` keeping the cache's read-only mode so the second run could not overwrite (`EACCES: permission
     denied, copyfile`).
  3. Bug 3: `apps/wasm/test/node-differential.test.ts` (Step 4), node's own WebAssembly as the oracle.
  4. Bugs 4, 5 and the `_Bool` one: CTK-011's script 46 (Step 7) finds all three: 414 findings before, 0 after.
     It prints the lvalue after `x op= v` and `t = x++ ?: 9`, so it does not see the second half of bug 5 (an
     assignment's value). `scripts/29-assign-value-ops.ts` (new) does: 20 lvalue kinds, the value of `=`, every `op=`
     with `2 -2 -3 3u`, `++x`, `--x`, `x++`, `x--`, each in `/ -2`, `% -3`, `< -1`, `* -1LL` and `?: 9`, 23,400
     printed lines per level, gcc (UBSan, -O0 = -O2) and clang as references, ctk-c -O0 and -O1. Before the fixes
     (`apps/c/src` stashed): `7510 differ from gcc and clang; 206 differ from gcc as clang does`, exit 1, in families
     such as `u: (x = n) < n` 120, `u: (x /= n) < n` 136, `u: (x += n) ?` 200 (the operand evaluated twice), `b:
     (x++) % n` 2. After: `0 differ from gcc and clang; 206 differ from gcc as clang does`, exit 0. The 206 (103 per
     level) are the implementation-defined ones, found with `diff` of gcc's and clang's outputs: the value of `x++`
     and `x--` on unsigned bit-fields compared with `< -1` (gcc promotes it, clang does not) and `unsigned long long
     :33` with negative operands (gcc computes in 33 bits).

### Why
A generator only finds what it writes (Csmith's safe-math discipline keeps exactly these operators out), and a suite
only exercises the failure path of its harness when something fails. The oracle in each addition is independent of
ctk: GNU as + ld's encoding at another base through `relocate`, node's WebAssembly, the runner's own count of what was
made wrong, and two C compilers.

### What worked
Two C references: where only gcc differs, as clang does, the case is implementation-defined, not a finding.

### What didn't work
- My first check of script 29's 206 lines split `paste` output on `|`, which the `|=` cases contain, and reported
  every line as different; `diff` of the two outputs gave the right 103 per level.
- Script 28's two permission errors above.

### What I learned
Bugs 1 to 3 sat behind sizes and addresses that no test chose (one base, tables of at most 1,000 entries) or behind a
failure that never happened; bugs 4 and 5 behind constructs the generator never writes. In each case the cheap fix was
to vary the dimension the tests held fixed.

### What was tricky to build
Keeping script 29's cases inside defined behaviour with one rule for all kinds: small initial values, no negative
shift operands, and gcc with `-fsanitize=undefined -fno-sanitize-recover=all` and its -O2 run as gates.

### What warrants a second pair of eyes
Script 29 copies script 46's structure (gcc and clang references, ctk-c through `compileProgram` and `runWasi`) rather
than importing it: 46 is uncommitted in another agent's worktree.

### What should be done in the future
- Larger ideas, not built: a generator of C expressions with side effects in every operand position (YARPGen-like,
  CTK-011 diary 04, Step 7) differential against gcc and clang; random bases in `tools/gas-check.ts`'s GNU as + ld
  corpus; `node-differential.test.ts` widened to memory.copy, memory.fill, memory.grow, table.init, table.fill and
  table.grow at their limits, and to random modules (a wasm-smith-style generator) against node's engine; script 28 on
  every spec script, and as a test on one small script per runner.
- Add scripts 29 and 46 to the fuzz campaign's regular runs.

### Code review instructions
`scripts/28-spec-harness-mutation.ts`, `scripts/29-assign-value-ops.ts`; `apps/wasm/src/spec/rv32emu.ts` (`dir`).

### Technical details
Commands, from the worktree's root:
- `node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/05/CTK-006*/scripts/28-spec-harness-mutation.ts [--engines …]`
- `node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/05/CTK-006*/scripts/29-assign-value-ops.ts [--work DIR]`

## Step 9: The coordinator's two notes: the uu sync script, and a ctk-c bug none of our tools caught

The coordinator asked that 17-uu.sh be used only from the coordinator's worktree (`realworld`, 8c3341b, which also
syncs the worktree's ticket scripts), and to include in the fuzzing analysis a wrong-code bug another agent found and
is fixing on its own branch: ctk-c's peephole that folds `x + c` into a load's or store's offset is unsafe when c
includes a global's address and x can be negative (`static char buf[10]; … buf[i + 1]` with i = -1 traps out of
bounds). Not to be fixed here. I checked why Csmith and the rule checker missed it.

### Prompt Context
**User prompt (verbatim):** see Step 1 (the coordinator's message relays the bug; no new user request)
**Assistant interpretation:** Keep using the canonical 17-uu.sh; add the address-fold bug to the analysis without
fixing it.
**Inferred user intent:** The fuzzing answer covers every known escape, including ones found elsewhere.
**Commit (code):** N/A

### What I did
- Script 27 already calls `realworld/…/CTK-011…/scripts/17-uu.sh`, which is at 8c3341b ("shared uu scripts always
  come from the coordinator's worktree; agents' own scripts travel with their worktree") and clean. I corrected 27's
  header, which said 17-uu.sh leaves ttmp out; its own rsync of CTK-008's scripts is now only needed for a
  `CORPORA_ONLY=1` run on an older copy.
- The rule: `apps/c/src/opt.ts`, `${name}-offset` for every load and store: `load(i32.add(x, i32.const c))` becomes
  `load(x) offset o + c` when `c >= 0`. That is right when `x` is an address (x + c cannot wrap), but `reassoc`
  ("constants outward in i32 address arithmetic") turns `&buf + (i + 1)` into `i + (&buf + 1)`, so `x` is the index
  -1 and the wasm effective address 0xffffffff + &buf + 1 is out of bounds, where `i32.add` wrapped to `&buf`.
- **The rule checker** (`apps/c/test/rulecheck.ts` on the fuzz agent's branch, run long by 45-rule-check.ts) does
  generate such cases, and its memory model computes effective addresses without wrapping; but `ASSUMES` gives every
  `*-offset` rule (and licm) the precondition `addr-wrap`: "an address computation x + c does not wrap around 2^32
  (C's pointer arithmetic stays inside an object)". A case that wraps and differs is counted as "needs the
  precondition", not as a counterexample. The precondition is about C pointers, but the rule sees wasm trees where,
  after reassociation, `x` is not a pointer, so valid C violates it. The checker saw the bug and filed it as assumed.
- **Csmith**: 40 fresh programs (seeds 2001–2040) have 15,428 accesses to global arrays; 12,654 have a constant index,
  2,372 a plain loop variable, and 218 the form `g[(v + N)]` or `g[(v.f + N)]`. For all 218, the loop that sets `v`
  starts at 0 or above (a small script over the programs): Csmith keeps the variable itself in range and adds the
  constant inside the bounds, so `v + N` with `v` negative, the case that traps, is never written.
- **The suites**: the coordinator reports that neither c-testsuite nor GCC torture catches it; I did not look for
  candidates.

### Why
The question was which systematic testing would find each bug; this one shows a third way to miss a bug, besides a
generator that never writes a construct and a harness path that never runs: a checker that finds the case and
excuses it under a precondition that does not hold.

### What worked
N/A

### What didn't work
N/A

### What I learned
A precondition on a rewrite rule has to be stated about the IR the rule sees, not about the source language: after
`reassoc`, an `i32.add` under a load no longer corresponds to C pointer arithmetic.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
- Cheap additions that would find it: drop (or narrow to `x` known to be an address) the `addr-wrap` precondition of
  the `*-offset` rules in the rule checker, so the wrap is a counterexample; and a script-29-style generator of
  global-array accesses `g[i + k]` with `i` from `-k` up, at -O1, against gcc.

### Code review instructions
N/A

### Technical details
- Csmith's index forms in the 40 programs: `[N]` 12,654, `[i]` 2,372, `[(v + N)]` 201, `[v]` 162, `[v.fN]` 22,
  `[(v.fN + N)]` 17.

## Step 10: The gates on uu, and the commits

Every gate passed on the final code: `npm test` of every workspace, the spec suites v1 and v2 on all five engines,
c-testsuite and GCC torture on the interpreter, native and rv32emu, at the README's numbers (rv32emu's torture now 1455,
two more than the README's 1453, because the backend crash fixes merged before this work). It took four runs of
script 27: my path mistake, a type error in my new test, and the corpus scripts waiting for other agents' timed runs.
Three code commits, then this ticket's.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Run the gates before committing; commit on `ctk-006/wasm` without pushing.
**Inferred user intent:** The coordinator can verify and push.
**Commit (code):** fb30759, d611b01, a3d91af (Steps 2–7); this diary and scripts 27–29 in the ticket commit after them

### What I did
- Script 27 (`scripts/27-pr5-review-gates-uu.sh`): CTK-011's 17-uu.sh syncs the worktree to `~/ctk-uu/pr5` and runs
  18-uu-gates.sh (npm ci, `npm test`, the spec suites on interp, native, native --checked, rv32, rv32-emu at once);
  then CTK-008's 12-c-testsuite.ts and 13-gcc-torture.ts with `--engines interp,native,rv32emu --jobs 4` each, both at
  once (8 jobs), with `--dir` pointing at uu's corpora.
- Run 1: `bash: ~/ctk-uu/scripts/18-uu-gates.sh: No such file or directory`, `18-uu-gates exit 127`; 17-uu.sh quotes
  its arguments with `printf %q`, so the `~` reached uu unexpanded; without npm ci the corpus scripts then failed with
  `ERR_MODULE_NOT_FOUND`. Fixed with the absolute path (uu's home is the same path).
- Run 2: spec 0 failures on every engine, c-testsuite and torture as below, but `npm test exit 1`:
  `test/node-differential.test.ts(33,43): error TS2304: Cannot find name 'WebAssembly'.` (apps/wasm's tsconfig has
  `lib: ["es2022"]`; I had run the test with node, not `tsc`). The test now declares the part of node's WebAssembly it
  uses through `globalThis`; `npx tsc -p tsconfig.json` in every workspace: exit 0. Run 2 also predated the `rmw`
  change (Step 7) and the rv32emu `dir` option (Step 8), so everything ran again.
- Run 3: `npm test exit 0`; 18-uu-gates exit 0; the corpus scripts then printed `waiting: a timed benchmark is
  running` and waited: other agents' `19-uu-timed.sh … bench/run.ts` runs. uu's env sets `CTK_NO_TIMING_WAIT=1`
  (timed runs have reserved CPUs there), but this branch's `11-corpus.ts` predates the two lines that honour it (on
  CTK-011's QuickJS agent's branch). I stopped my four waiting processes on uu (`kill 196306 196308 196302 196300`,
  after listing them), and script 27 now puts the same line into the uu copy only, and has `CORPORA_ONLY=1`.
- Run 4 (`CORPORA_ONLY=1`, on run 3's copy, which has the final code): the corpus results below. The script exited 1
  after the remote work had finished: `17-uu.sh: line 22: --exclude: command not found`, `27-pr5-review-gates-uu.sh:
  line 36: estsuite: command not found`, `unexpected EOF while looking for matching '"'`. bash reads a script as it
  runs it; I edited script 27's header during the run and 17-uu.sh changed underneath (8c3341b, 14:33), so bash
  resumed at shifted offsets when ssh returned. The logs on uu are complete.
- On the laptop, after the last code change: CTK-008's `01-diff-clang.ts` default, `-O0` and `--goto-all`: `14/14
  programs behave the same` each.
- Commits: fb30759 (packages/rv32), d611b01 (apps/wasm), a3d91af (apps/c), each with its tests.

### Why
The brief's gates, on uu because they are heavy; at most 8 jobs because uu is shared.

### What worked
Results, from `~/ctk-uu/gates/pr5/` (run 3) and `~/ctk-uu/gates/pr5-c/` (run 4):
- `npm test`, every workspace: rv32 30 pass; toolkit 36 and 36 (both modes); ctk-c 114 and 114; query 35 and 4
  (checks mode); tensor 31; typed 35; wasm 193 and 193; `fail 0` everywhere, exit 0.
- Spec suites, on interp, native, native --checked, rv32 and rv32-emu alike: `v1: 18830 passed, 0 failed, 430
  skipped`; `v2: 27343 passed, 0 failed, 602 skipped`; "refused with another message" 0–2 per engine, the known
  mismatches; scripts failing: none.
- c-testsuite: interp 216 (00040 times out, as in the README), native 217, rv32emu 217; the three others are the
  README's refusals (00207, 00213, 00219).
- GCC torture: interp 1455, native 1455, rv32emu 1455; the same 4 aborts (20021127-1, bitfld-3, pr32244-1, pr34971)
  and 1 trap (pr67037) as listed in the README.

### What didn't work
The four runs' failures above.

### What I learned
Do not edit a shell script while it runs; a long remote call makes that easy to forget.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The `CTK_NO_TIMING_WAIT` line goes into uu's copy of CTK-008's `11-corpus.ts` only; when CTK-011's version of that
file merges, the patch step finds the variable and does nothing.

### What should be done in the future
Update apps/c's README: rv32emu passes 1455 torture tests now (the backend crash fixes), not 1453.

### Code review instructions
Reproduce from the worktree's root: `ttmp/2026/12/05/CTK-006*/scripts/27-pr5-review-gates-uu.sh pr5`.

### Technical details
N/A
