---
Title: 'Diary: Csmith, YARPGen and the rule checker'
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T10:57:03.378914598-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: Csmith, YARPGen and the rule checker

The diary of the "fuzz" agent of CTK-011 (phase P3): Csmith differential testing with cvise reduction, the checker of
the optimizer's rewrite rules, and the fixes for what they find. Worktree
`/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/rw-fuzz`, branch `ctk-011/fuzz` (from `ctk-008/c` at e7dbc62).
Entries are in chronological order.

## Step 1: The brief, the tools on the machine, and Csmith's first program through ctk-c

The coordinator gave me phase P3: tools that find ctk-c's wrong-code bugs the way PR #7's review found three by hand
(an `if -> select` peephole that evaluates the arms before the condition; a bit-field store that loads its unit before
the right-hand side runs; packed bit-fields that cross their unit). I read the plan's section "Generated programs and
more test suites", the coordinator's diary, apps/c's README (how the compiler works, the passes), `opt.ts`, `cse.ts`,
`licm.ts`, `sr.ts`, `tre.ts`, `inline.ts`, `wir.ts`, the toolkit's rule sets (`packages/toolkit/src/rules.ts`) and
CTK-008's corpus harness (`scripts/11-corpus.ts`), then checked the tools and ran Csmith's seed 1 through ctk-c.

### Prompt Context
**User prompt (verbatim):** "why did the gcc torture test and all that not find the bugs? are there better C coverage test suites?"

Then: "ok, add ccsmith, extra suites. i'm installing them"

Then: "make a script though so the whole thing can be reproduced including downloading thirdparty"

(The three quotes reached me through the coordinator's brief, which asked me to quote them here.)

**Assistant interpretation:** Build (1) a Csmith differential campaign (gcc -O0/-O2 native as the reference, ctk-c at
-O0/-O1 on the interpreter, native x86-64 and a sample on the RV32 emulator), unattended in batches with a summary,
every finding reproducible from its seed; (2) cvise reduction with an interestingness script; (3) a checker of the
optimizer's rewrite rules and passes on random IR trees with side effects, which must find the if-select bug on this
base; (4) fix what they find, one small commit each with a reduced test; (5) notes on what YARPGen would take.

**Inferred user intent:** Other compilers' regression suites cannot find bug classes those compilers never had; ctk-c's
tree IR has its own (evaluation order is the tree's shape). Generated programs and a rule checker look for exactly
those, and the scripts must let anyone reproduce the campaign, third-party downloads included.

**Commit (code):** N/A (exploration)

### What I did
- `npm ci` in the worktree: "added 11 packages, and audited 19 packages in 1s".
- Tools: `csmith --version` -> "csmith 2.3.0 / Git version: 30dccd7"; `cvise --version` -> "cvise 2.10.0 (c8606497)";
  gcc 13.3.0, clang 18.1.3; 8 cores (load average 7.42 when I started: other agents are busy).
- **Csmith's runtime header is not on the machine.** `dpkg -L csmith` lists only `/usr/bin/csmith`, `compiler_test`
  and `launchn`; `apt-cache policy libcsmith-dev` -> "Installed: (none) / Candidate: 2.3.0-7.1build1". The header is
  in that package (`libcsmith-dev: /usr/include/csmith/csmith.h`). I fetched it without installing anything:
  `apt-get download libcsmith-dev=2.3.0-7.1build1` into `_third_party/csmith-runtime/deb/` (sha256
  `a8eb1b98d02fdedbc0aa25325d15b48fbab74be942de7e8ca5acb024b173acb6`) and `dpkg-deb -x` into
  `_third_party/csmith-runtime/x/` (headers in `x/usr/include/csmith/`). The fetch script (Step 2 on) does the same.
- `csmith --seed 1 -o p1.c` (1607 lines); `gcc -O0 -w -I<runtime> p1.c && ./p1` -> `checksum = F7B2B1F4`;
  `ctk-c -I<runtime> p1.c --run` -> `checksum = F7B2B1F4`. Same.
- Timing of one Csmith program in ctk-c (a scratch script calling `compileProgram` four times, libc analysis cached
  after the first): -O0 507 ms (with the C library's front end), -O1 624 ms, then -O0 124 ms, -O1 611 ms.
- `gcc -m32` fails ("fatal error: bits/libc-header-start.h: No such file or directory"): no 32-bit multilib, so the
  native reference is x86-64 (LP64), while ctk-c is ILP32.

### Why
- **The reference is LP64, ctk-c is ILP32.** Csmith's programs use the `<stdint.h>` types for everything they compute;
  the one `long` is `__undefined`, never used. So the checksums are portable, but a difference must be checked for an
  `long`/pointer-size cause before it counts as a ctk-c bug.
- **Running with argument `1`.** Csmith's `main` prints each global's checksum when `argv[1]` is `"1"`
  (`print_hash_value`); the first line that differs then names the variable, which helps triage and reduction.

### What worked
- Seed 1 compiles and agrees with gcc at once.

### What didn't work
- `gcc -m32 -O0 -w -I$R p1.c -o p1m32`: "/usr/include/string.h:26:10: fatal error: bits/libc-header-start.h: No such
  file or directory". Not needed: the LP64 reference works for Csmith's programs (above).

### What I learned
- **`tk.rules` sets are inspectable.** `RuleSet.list` holds each rule's `name`, parsed `pattern`, `when` and `to`, and
  `without(...)` makes a set of one rule; that is what the rule checker drives.
- **The toolkit's `IR.eval` is a dataflow evaluator** (arguments first, memoized), so it cannot run wasm trees with
  branches, loops and effects. The checker needs its own tree interpreter; it uses each op's `eval` (apps/wasm's
  numeric semantics) for the numeric ops.

### What was tricky to build
- N/A (exploration).

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- N/A.

### Technical details
- Runtime headers: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/csmith-runtime/x/usr/include/csmith/`
  (`csmith.h`, `random_inc.h`, `platform_generic.h`, `safe_math.h`, …).

## Step 2: The Csmith driver (40, 41), and the x86-64 backend's register allocator on Csmith's functions

I wrote the Csmith campaign as `scripts/40-csmith.ts` (batch, one seed, one file) and `scripts/41-csmith-runtime.sh`
(the runtime headers, pinned by version and sha256). The first batch (200 seeds, 3 jobs) was far too slow: 24 programs in
about half an hour, because apps/wasm's x86-64 backend takes minutes to compile some of Csmith's large functions. I
stopped it, profiled the backend, and moved the native compile into a child process with its own timeout, so a slow
backend skips the native engine for that program (and is counted) instead of blocking a job.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** One script runs N programs unattended with J ≤ 4 jobs and writes a summary; every finding
reproduces with one command.
**Inferred user intent:** An unattended, reproducible campaign.
**Commit (code):** N/A yet (scripts committed with Step 6)

### What I did
- `40-csmith.ts`, per seed: `csmith --seed S [opts] -o prog.c`; gcc -O0, -O2 and -O0 `-fsanitize=undefined,address
  -fno-sanitize-recover=all`, each run with argument `1` (per-global checksums) under a timeout (`--slow`, default 2 s;
  the sanitized build 4×). Discard: csmith failed, gcc error, slow, sanitizer report, a non-zero exit, -O0 ≠ -O2, or the
  sanitized output ≠ -O0's. Then ctk-c at -O0 and -O1 in a child (`--prepare`), the x86-64 backend in a child per level
  (`--native`), and runs on `interp` and `native` (and `rv32emu` every `--rv32-every` seeds, default 10), each a child
  with a timeout. Verdicts: discarded (why), agreed, differed (which runs, first differing line), crashed (by component:
  ctk-c, x86-64 backend, interpreter, rv32, native host), refused (CError, normalized), timeout. Each finding's directory
  (`../_fuzz/csmith/seed-S/`) keeps `prog.c`, `expected.txt`, the differing outputs, `result.json` and `repro.sh`
  (`40-csmith.ts --seed S [--csmith-opts …]`). Every verdict is appended to `verdicts.jsonl`; the summary goes to
  `summary-A-B.json` and stdout.
- `41-csmith-runtime.sh` (tested from an empty directory, then again: "already there").
- `--seed 1` reproduce mode: all nine runs ok (interp 3.0 s, native 19 ms, rv32emu 4.0 s at -O0).
- Batch `--count 200 --start 1 --jobs 3`, stopped after 24 verdicts: 18 agreed, 2 discarded as slow, and
  `seed 2: crashed ctk-O1-native: native compile: Set maximum size exceeded`, `seed 7/11/15: crashed ctk-c: compile timed
  out` (the 300 s prepare timeout, which then included the native compile).
- Seed 7: `compileWasm` of its -O0 module alone (scratch script, `--cpu-prof`): "104.9 s, asm 741238 chars". Self time:
  40.7% `coalesce` (regalloc.ts:681), 27.1% `run` (regalloc.ts:588), 6.1% `k` (regalloc.ts:385), 3.8% `conservative`.

### Why
- **The native engine in its own child.** The backend's iterated register coalescing is superlinear in a function's size;
  Csmith's `func_N` bodies are thousands of nodes. A program whose native compile exceeds `--native-timeout` (60 s in
  batches) still runs on the interpreter (and rv32emu); the summary lists those seeds.

### What worked
- The reproduce mode and the runtime script.

### What didn't work
- The first batch's throughput, as above. Stopped with TaskStop; no process left (`pgrep -af 40-csmith`: only the pgrep).
- `ERR_MODULE_NOT_FOUND … ttmp/2026/05/CTK-008…/11-corpus.ts`: my relative import had one `../` too many; fixed.

### What I learned
- **The x86-64 backend does not scale to Csmith's functions** (apps/wasm `src/backend/regalloc.ts`), and on seed 2 at -O1
  it crashes with "Set maximum size exceeded" (a JS `Set` over 2^24 entries, presumably the interference graph). Both are
  apps/wasm backend problems, not ctk-c wrong code; recorded as findings for the report.

### What was tricky to build
- **Module evaluation order.** The command-line dispatch must come after every `const` of the module (a top-level
  `await batch()` placed before `const TIMEOUT` would hit its temporal dead zone), so it is the last thing in the file.
- **A script that is also imported.** The child modes run only when the file is the main module (`isMain`).

### What warrants a second pair of eyes
- The discard rules: the sanitized build runs with 4× the time limit; gcc is the only reference (no -m32 multilib here).

### What should be done in the future
- The register allocator's scalability (apps/wasm), separately.

### Code review instructions
- `scripts/40-csmith.ts` `check()`; run `node --conditions=ctk-source --stack-size=4000 scripts/40-csmith.ts --seed 1`.

### Technical details
- Timeouts: gcc builds 120 s; ctk-c compile 120 s; native run 20 s; interp 120 s; rv32emu 240 s; native compile 60 s
  (batch) or 600 s (one seed).

## Step 3: The rule checker; it finds the if-select bug of PR #7 on this base

`apps/c/test/rulecheck.ts` checks every rule of `peepRules` and `reassocRules` and the passes `fold`, `combine-stores`,
`cse`, `licm`, `sr`, `tre` and `inline`: random trees with effects, run on an interpreter of the tree IR before and after
the rewrite, compared on value, locals, globals, memory, the host's call log and traps. Purely random cases found the
if-select bug only 14 times in 2,000; effect-order probes (each ordered pair of a pattern's variables, one writing a
place, the other reading it) find it deterministically.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The checker of item 3 of the brief; it must find the if-select bug before PR #7's fixes
are merged here.
**Inferred user intent:** A tool that finds the bug class (evaluation order in a tree IR) by construction, not by luck.
**Commit (code):** N/A yet (committed after the merge, Step 6 on)

### What I did
- **The interpreter** (`exec`): constants, local/global get/set/tee, loads and stores (little-endian, bounds-checked
  against 64 KiB, effective address `(addr >>> 0) + offset`), calls (imports `HOSTS`: six functions that log their
  calls, two write globals, two write memory; defined functions with zeroed locals), `drop`, `select`, structured control
  (`seq`, `blk`, `loop`, `if` with labels, `br`, `br_if`, `br_table`, `return`), `memory.*`, `unreachable`, a fuel limit;
  numeric ops through each op's own `eval` (apps/wasm's numeric.ts), whose `Trap` becomes a trap of the run.
- **The comparison** (`differ`): trap message, then the host call log, then (when neither trapped) value, locals,
  globals, memory. Two runs that trap alike are equal whatever memory holds (a trap ends a C program).
- **The generator** (`Gen`): expressions of each type with leaves, numeric ops (trapping ones less often), loads from
  mostly in-bounds addresses, `local.tee`, calls, `select`, typed `if`, `seq(stmt, e)`; statements: local/global writes,
  stores, calls, `drop`, void `if`, `blk` with `br_if`, loops counted by a fresh local nothing else writes.
- **Per rule** (`checkRule`): a tree that matches the rule's parsed pattern (`RuleSet.list[i].pattern`), its variables
  random expressions (each with its own intensity of effects, sometimes an effect at its top), hints where a condition is
  rarely met at random (comparisons under `eqz`, pure operands of `drop`, cheap arms for `if-select`, constants for the
  `*-const-right` rules), whole-tree shapes for rotates and little-endian byte loads (two copies of a subtree from forks
  of one generator state). The tree is stored to a fresh local among random statements; the rewrite is a pass with a set
  of that one rule (`set.without(…others)`).
- **Probes** (`probeRule`): for every ordered pair (w, r) of a pattern's variables and every place (local 0, global 1,
  memory 32): w is `seq(write place := k, 0 or 1)`, r reads the place.
- **Passes**: `fold` (expressions with constant subtrees), `combine-stores` (four byte stores of `v >> 8i` among others),
  `cse`/`licm`/`sr` (functions with counted loops, two induction variables, invariant bases, `X + (i << k)` addresses,
  big offsets, repeated subexpressions and loads), `tre` (`f(k, a)` returning `X + f(k - c, …)` in the shapes tre accepts),
  `inline` (two leaf callees, three calls with constant, local, global and effectful arguments).
- **Preconditions** the IR does not state but C gives, each a flag of the run: `addr-wrap` (an `i32.add` on a load's or
  store's address wraps: the `*-offset` rules and licm's offset unfolding), `arg-order` (inline reads a local or global
  argument after later arguments with effects: C's order of argument evaluation is unspecified). A difference in a case
  that raised its rule's flag counts as "precondition", with its example kept.
- A scratch driver (`checkAll` over everything, then the first counterexample of each) and runs at 30, 600 cases.

### Why
- **Its own interpreter.** The toolkit's `IR.eval` evaluates arguments first and memoizes (a dataflow evaluator), so it
  cannot run branches, loops or effects in order; the numeric semantics still come from the ops' `eval`.
- **Probes.** The bug class is two operands whose effects meet, in an order the rewrite changes. Random trees make that
  rare (both must touch one place); a probe makes it certain for every pair of variables of every pattern.

### What worked
- **The if-select bug, found.** Random cases: `if-select cases 2000 fired 2000 same 1986 differ 14`; after biasing towards
  a hot local per type and effectful variables, 37 in 2,000. With probes, at 30 random cases: `if-select cases 84 probes
  54 fired 46 same 40 differ 6`. The counterexample it prints:

```text
if-select (seed 1706413659): local 7: 1900 before, 26 after
  initial state: locals [26, 44, 0, 81985529216486895n, 56n, 1056964608, 4634758170424639488n, 49] globals [1902948821, -58126585, 57n, 4631178160564600832n]
  before:
    (blk label=100
      (local.set local=1
        (f32.eq (f32.const -2.5) (local.get local=5)))
      (local.set local=7
        (if label=101 type=i32
          (seq
            (local.set local=0 (i32.const 1900))
            (i32.const 1))
          (seq
            (local.get local=0))
          (seq
            (i64.lt_s
              (i64.reinterpret_f64 (local.get local=6))
              (i64.extend8_s (i64.const 81985529216486895))))))
      (f32.store offset=8 align=1
        (i32.and (local.get local=0) (i32.const 252))
        (f32.const 10000000000)))
  after:
    (blk label=100
      (local.set local=1
        (f32.eq (f32.const -2.5) (local.get local=5)))
      (local.set local=7
        (select
          (local.get local=0)
          (i64.lt_s
            (i64.reinterpret_f64 (local.get local=6))
            (i64.extend8_s (i64.const 81985529216486895)))
          (seq
            (local.set local=0 (i32.const 1900))
            (i32.const 1))))
      (f32.store offset=8 align=1
        (i32.and (local.get local=0) (i32.const 252))
        (f32.const 10000000000)))
```

  That is `(x = 1900, 1) ? x : …`: 1900 before, the old x (26) after, PR #7's bug exactly.
- **The offset rules need `addr-wrap`**, as their comment in opt.ts says. Example: `i32.load offset=0 (i32.add (i32.const
  -2) (i32.const 15))` loads from 13; `i32.load offset=15 (i32.const -2)` traps (the effective address is not wrapped).
  10–15 cases per rule in 600; every one raised the flag.

### What didn't work
- A first long run crashed: `TypeError: Cannot convert 2147483647 to a BigInt` in `i64.gt_u` — my inline generator wrote
  an i32 into a callee's i64 parameter (`local: r.int(params.length + 1)`); fixed to `g.localOf('i32')`.
- My `rotate` shape advanced the fork it copied from, so the two "equal" subtrees differed; fixed (two forks of one state).

### What I learned
- The probes cost little (a rule with three variables: 6 pairs × 3 places × 3 seeds = 54 cases) and make the checker's
  verdict on this bug class independent of luck.

### What was tricky to build
- **Equal subtrees in a tree IR.** A pattern variable used twice cannot bind one value (README: "rules that compare
  subtrees"), so the shapes build the copies from forks of one generator state.
- **`tre` and the function root.** tre takes `f.root`'s children as the statements; a generated body must be a `seq`, as
  codegen makes it.

### What warrants a second pair of eyes
- The comparison treats two runs that trap alike as equal whatever memory holds; combine-stores' documented difference
  (four byte stores write what fits before the trap, one word store writes nothing) is therefore not reported.

### What should be done in the future
- See Steps 4 and 6 (coverage).

### Code review instructions
- `apps/c/test/rulecheck.ts`: `exec`, `differ`, `Gen`, `checkRule`, `probeRule`, `checkAll`.

### Technical details
- Locals of a rule case: i32 ×3, i64 ×2, f32, f64 (random initial values), then fresh loop counters and the result.
  Globals: i32 ×2, i64, f64. Memory: 64 KiB, the first 512 bytes random.

## Step 4: The rule checker finds a new wrong-code bug: tre in a function compiled with the basic-block scheme

The long run (600 cases per item) reported `tre … differ 4` and `inline … differ 10`. inline's differences were my
interpreter's fault (locals a pass adds started `undefined`, not zero) plus reads of a never-written local in the callee:
undefined behaviour in C. tre's counterexample pointed at a real bug: after tre, the recursion is a loop in one
activation, so a local keeps the previous iteration's value where a real call would start it at zero. C locals read
before written are undefined behaviour, but codegen's basic-block scheme (`lower`, for functions with `goto`) dispatches
on a state local it never initializes: it relies on wasm's zero. A C program shows the bug.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 4: fix what the tools find, each with a reduced test.
**Inferred user intent:** Wrong code found and fixed.
**Commit (code):** see Step 5

### What I did
- The tre counterexample (seed 2553074702): `call h5(local 2)` before the base case, `local.tee 2` in the sum's other
  term; host calls `[h5(0); h5(0); h5(0)]` before, `[h5(0); h5(16); h5(16)]` after.
- `codegen.ts` `lower` (around line 1710): `const state = this.newLocal('i32')`, backward jumps `local.set state j; br L`,
  and the dispatch `br_table(local.get state)` at the top of the loop; nothing sets `state` on entry.
- C reproduction (`scratchpad/tre/tre-goto.c`):

```c
static int f(int n) {
  int i = 0;
again:
  i++;
  if (i < 2) goto again;
  if (n <= 0) return 0;
  return i + f(n - 1);
}
int main(void) { printf("%d\n", f(3)); return 0; }
```

  `gcc -O0` → `6`; `ctk-c -O0 --run` → `6`; `ctk-c -O1 --run` → `9`.
- The checker: a precondition `uninit-read` (the interpreter flags a read of a non-parameter local not yet written in its
  activation; inline and tre assume it), zero-initialized locals that a pass adds (`runTree(…, types)`), and a third of
  tre's cases in the basic-block shape (a loop around `br_table` on an unset state local, a backward jump setting it,
  `cfg: true`), where `uninit-read` excuses nothing because codegen relies on the zero.
- Rerun at 300 cases: `cse same 300`, `licm same 297 pre 3`, `sr same 300`, `tre same 242 differ 57 pre 1`, `inline same
  300`. The 57 are the basic-block shape.

### Why
- **Which precondition is legitimate.** "A function reads no local before writing it" holds for C variables (else
  undefined behaviour) but not for code ctk-c makes itself; a pass may assume it only where codegen keeps it.

### What worked
- The checker's tre counterexample led straight to a C program that miscompiles at -O1.

### What didn't work
- `BrSignal { label: 100 }` escaped from the checker: my basic-block-shaped body had a bare `loop` as its root, and tre
  rebuilds the root from the root's children (it assumes a `seq`). Wrapped in a `seq`; an escaping branch is now reported
  as an "invalid tree" trap.

### What I learned
- c-testsuite and torture did not catch this: it needs `goto` with a backward jump, no frame, and accumulator recursion
  in one function; `--goto-all` runs passes.c's recursions in the basic-block scheme, but they never jump backward.

### What was tricky to build
- The difference between a precondition C gives (uninitialized C variables) and an assumption codegen breaks
  (`$state`): the checker must not excuse the second.

### What warrants a second pair of eyes
- Other codegen locals that rely on zero-initialization: I found only `state` in `lower`.

### What should be done in the future
- The fix (Step 5).

### Code review instructions
- `apps/c/src/codegen.ts` `lower`; `apps/c/src/tre.ts` `treFunction`.

### Technical details
- tre's peeled first copy is not the problem: the stale state appears from the second iteration on.

## Step 5: The coordinator drops the byte-identity gate

The coordinator relayed (2026-12-06): the user said "the output of the program should stay correct, but the binaries
themselves can change anyway we want." So ctk-c's 13 benchmark modules need not stay byte-identical after a fix. The
gates are correctness only: c-testsuite, GCC torture, the benchmark checksums, `npm test` (both modes) and the reduced
regression tests; if a fix plausibly costs speed, I note the P4 cycle model's numbers (`25-model-table.py`).

### Evidence and commits
- N/A (an instruction).

### Noteworthy decisions or failures
- None.

### Remaining requirements and next action
- Fix tre for basic-block functions, with its regression test.


## Step 6: The driver's native compile in a child of its own; the reduction scripts; the checker's tests and long runs

The first batch (Step 2) spent its time in apps/wasm's x86-64 backend, which ran inside the ctk-c compile child and
shared its timeout. Now `40-csmith.ts --prepare` compiles to wasm only, and each level's native module is a child of its
own (`--native WASM`) with its own timeout (`--native-timeout`, 60 s in batches, 600 s when reproducing one seed): a
backend over the timeout skips the native engine for that program and the summary lists it as "native skipped", not
as a crash. Crashes are now named by component (ctk-c, interpreter, rv32 backend/emulator, x86-64 backend, native
host). I wrote the reduction pair (42-interesting.sh, 43-reduce.sh), the long-run script for the rule checker
(45-rule-check.ts) and the checker's test (apps/c/test/rules.test.ts), and committed the driver and the checker's
library.

The reduction's references are stricter than the batch's: gcc -O0 with UBSan+ASan, gcc -O2, clang -O0 with
MemorySanitizer, and clang `--target=wasm32` with ctk-c's own C library (ILP32, as ctk-c) must all print the same,
and neither gcc nor clang may print a warning that signals undefined behaviour. The last reference also became an
arbiter in the batch: a program whose ctk-c output differs from gcc's (LP64) is discarded as "ILP32" when clang for
wasm32 prints exactly what ctk-c prints.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make the batch usable on a loaded machine; build the reduction and the checker's test.
**Inferred user intent:** Findings that reproduce in one command and reduce to small regression tests.
**Commit (code):** c46cc40 — "CTK-011 P3: Csmith differential driver (40, 41) and the rule checker's library (apps/c/test/rulecheck.ts)"

### What I did
- Restructured 40-csmith.ts (a Python edit with exact strings; the first attempt's assertion failed because I searched
  for `} else if` where the file has `else if` after a statement on the line before).
- `rulecheck.ts`: typed the builders as `any` and cast `ValType` to `WT` (tsc: TS7053/TS2339 on `b['local.set']`,
  `b.blk`; TS2322 "Type 'ValType[]' is not assignable to type 'WT[]'" at the inline generator). `npm run check`
  clean.
- 3-seed batch on the restructured driver (`--count 3 --start 1 --jobs 3`, load average 20 from other agents):
  ```
  csmith: 3 generated, 0 discarded, 2 agreed, 0 differed, 0 crashed, 0 refused, 1 timed out
    native skipped (x86-64 backend over the timeout) for 1: 2
    timed out: seed 2: ctk-O1-interp
  ```
  273 s. Seed 2 is being reproduced alone (`--seed 2`); timed-out programs now keep their directory and repro.sh.
- Csmith writes `platform.info` into its working directory: it had left one in the repository's root. Removed; the
  driver now runs csmith in the seed's directory.
- `apps/c/test/rules.test.ts`: the checker on 20 cases per rule and one probe seed (8.5 s; 11 s with `TK_CHECKS=1`),
  plus two self-tests: the probes find PR #7's if-select bug (a copy of the old rule, without the check that the
  condition writes nothing the arms read), and `checkTre(seed, true)` (the old basic-block shape) differs.
  On this base the first test fails on if-select, as it must:
  ```
  not ok 1 - rule checker: no rule or pass changes what a tree does
  ok 2 - rule checker: every rule and pass fired
  ok 3 - rule checker: differences only where a known precondition is violated
  ok 4 - the checker's own test: it finds PR #7's if-select bug
  ok 5 - the checker's own test: it finds tre's bug on the basic-block scheme before CTK-011's fix
  ```
  with the global form of the counterexample: `(if (seq (global.set 1 1341) (i32.const 1)) (f64.convert_i32_s
  (global.get 1)) …)` became a `select` that reads global 1 before the condition writes it. The test stays out of
  `test/` until the fix is merged from ctk-008/c (it is in my scratch directory).
  `checkTre(s, true)` over 100 seeds: `{"same":46,"differ":54}`; with the fixed shape tre has 0 differences in 300.
- `45-rule-check.ts --cases 30 --probe-seeds 1`: 67 rules and passes in 5.8 s, exit 1 with if-select's 3
  counterexamples; the addr-wrap precondition shown for ten of the offset rules.
- MemorySanitizer works here (clang 18): a test reading an uninitialized local stops with
  `WARNING: MemorySanitizer: use-of-uninitialized-value`, exit 1; a Csmith program runs clean under it.
- The ILP32 arbiter: `clangRef` builds the C library with clang once per work directory (as CTK-008's
  14-libc-clang.ts: `--target=wasm32 -O1 -fno-builtin`, rust-lld), the program at -O0, and runs it on the interpreter.
  On a crafted program `int32_t g = -2; printf("%d\n", g < 4294967295UL);` gcc (LP64) prints 0, ctk-c and the clang
  wasm32 reference print 1.

### Why
- Native compile times of minutes must not turn into ctk-c "crashes", nor hold a job slot for five minutes.
- LP64 against ILP32: Csmith's constants with `UL` suffixes change type with long's size; a difference from that is
  no bug, and the reduction must not reduce towards it.

### What worked
- The checker's self-tests: both historical bugs are found within the small budget.

### What didn't work
- The first `40-csmith.ts` restructure edit (above). The first batch command from the repository root used a path
  with `ttmp/2026/12/06/CTK-011--…` cut short: `MODULE_NOT_FOUND`; rerun with the glob.

### What I learned
- Unreduced Csmith programs give hundreds of warnings, but none from the UB list of 42-interesting.sh except
  `-Woverflow` / `-Wconstant-conversion` on `18446744073709551615UL` assigned to 32-bit variables (LP64 only):
  "overflow" is in the list, so 42 must not match those. See Step 7.

### What was tricky to build
- Keeping the test honest about preconditions: an excused difference must name a precondition that the rule is
  declared to assume (`ASSUMES`), not any.

### What warrants a second pair of eyes
- The warning list in 42-interesting.sh: too broad rejects valid reductions, too narrow lets cvise reduce into UB.

### What should be done in the future
- Merge ctk-008/c when the coordinator says PR #7's fixes are there; move rules.test.ts into `test/`.

### Code review instructions
- `scripts/40-csmith.ts` `check`, `native`, `clangRef`; `scripts/42-interesting.sh`; `apps/c/test/rules.test.ts`.

### Technical details
- Exit codes of `40-csmith.ts --one`: 0 ran (its stdout is the program's), 3 ctk-c refused or crashed, 124 timeout.

## Step 7: YARPGen — what it would take and what it would add (not built)

The brief says not to build YARPGen but to write down what it would take. These notes come from its README and its
`src/options.cpp` on the main branch (fetched 2026-12-06), not from running it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Assess YARPGen as a second generator next to Csmith, without building it.
**Inferred user intent:** Know whether a second generator is worth the effort, and its cost.
**Commit (code):** N/A

### What I did
- Read the README (github.com/intel/yarpgen) and the option list in `src/options.cpp`.

### Why
- Csmith's programs are control-heavy and pointer-heavy, with short loops; YARPGen's main branch (v2) is built to
  exercise loop optimizations, which is where ctk-c's licm, sr and cse work.

### What worked
- N/A.

### What didn't work
- N/A.

### What I learned
- **Build:** C++ with CMake: `mkdir build; cd build; cmake ..; make` (no other dependency named). For reproducibility
  a script would clone at a pinned commit (or download that commit's tarball with its sha256), build into
  `_third_party/yarpgen/build`, and record `yarpgen --version`. Apache-2.0.
- **Options that matter for ctk-c:** `--std=c` (the default is `c++`; also `ispc`, `sycl`), `-s/--seed N`,
  `-o/--out-dir DIR` (which must exist), `--check-algo hash` (the default; `asserts` is the other), `--emit-align-attr
  none` (it emits `aligned` attributes on arrays by default; ctk-c parses attributes but the alignment would have to be
  honoured), `--emit-pragmas none` (it emits `#pragma omp simd` by default; `--omp-simd off`), `--max-array-dims`
  (to keep the arrays small: ctk-c's wasm memory and the rv32emu sample), `--allow-ub-in-dc none` (the default).
- **A test** is several files (a driver with `main`, the initialisation, the function under test); the driver prints
  one decimal number, a hash of all globals. So the differential is the same as Csmith's: gcc -O0 against -O2 as the
  reference, ctk-c at -O0/-O1 on each engine. ctk-c compiles several sources into one program (`compileProgram`
  takes a list), so no driver change beyond passing three files.
- **UB:** the generator tracks every value's range at generation time and emits only computations without undefined
  behaviour ("statically and dynamically correct"); implementation-defined behaviour stays, so the clang-wasm32
  arbiter of 40-csmith.ts (Step 6) would still be needed. It uses `long long`, `int`, `short`, `char`, `bool` and the
  unsigned forms, as far as I know no `long`, so the LP64/ILP32 question should arise less often than with Csmith.
- **What it would add:** loops over multi-dimensional arrays with known trip counts, induction variables and
  reductions; long arithmetic expressions with many integer promotions and conversions. That is exactly what ctk-c's
  licm (address unfolding), sr (strength reduction of induction variables) and the reassoc rules transform, and what
  Csmith rarely produces (its loops are short and its expressions go through `safe_*` function calls, which hide the
  arithmetic from the rules until inlining).

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Whether the arrays fit: YARPGen's default array sizes may exceed what is reasonable on rv32emu.

### What should be done in the future
- A `46-yarpgen.sh` (download at a pinned commit, sha256, build) and a `--generator yarpgen` mode in 40-csmith.ts.
  Estimated: an hour for the build script, an hour for the driver, then batches.

### Code review instructions
- N/A.

### Technical details
- Sources: https://github.com/intel/yarpgen (README), https://raw.githubusercontent.com/intel/yarpgen/main/src/options.cpp.

## Step 8: Seed 2 — not wrong code but licm hoisting 1,125 values out of one loop; gates for the tre fix

Seed 2 timed out at -O1 on the interpreter, where -O0 runs it in 12–19 s and gcc in 8 ms: a miscompiled loop that no
longer terminates was the first suspicion. Run without a short timeout, -O1 finishes in 274 s with gcc's output byte
for byte, so it is slowness, not wrong code. Switching the passes after the fixpoint off one at a time shows licm as
the cause. Counting what licm hoists finds 1,125 values hoisted out of one loop: `func_32` contains Csmith's one
`goto`, so codegen compiles the whole function in the basic-block scheme, whose only wasm `loop` is the dispatch loop
around all of the function's blocks. Every invariant expression of the function, Csmith's many constants above 2047
among them, becomes a local live across that loop. Meanwhile the gates for the tre fix ran.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Triage the first batch's findings.
**Inferred user intent:** Findings explained, not just listed.
**Commit (code):** N/A (investigation; gates running)

### What I did
- `40-csmith.ts --seed 2` (native timeout 600 s):
  ```
  seed 2: crashed: ctk-O1-native: x86-64 backend: Set maximum size exceeded
    ctk-O0-interp      ok  (18638 ms)
    ctk-O0-native      ok  (54 ms)
    ctk-O0-rv32emu     timeout  (240297 ms)
    ctk-O1-interp      timeout  (120861 ms)
    ctk-O1-native      x86-64 backend: Set maximum size exceeded
    ctk-O1-rv32emu     timeout  (240334 ms)
  ```
  The native compiles took 94 s (-O0) and 233 s (-O1, then the crash).
- `--run-interp O1.wasm` under `timeout 1500`: "exit 0 after 274 s", output identical to gcc's.
- Added `--passes no-licm,…` to `40-csmith.ts --one` (CompileOptions.passes), then each pass off at -O1, 150 s cap:
  ```
  no-tre exit 124 other 151 s
  no-licm exit 0 same 31 s
  no-sr exit 0 same 132 s
  no-cse exit 124 other 150 s
  no-loads exit 124 other 151 s
  no-reassoc exit 124 other 150 s
  ```
  (exit 124 is the timeout; the load average was 20–39 throughout, so the times are rough.)
- Locals per module (a scratch decoder over apps/wasm's `decode`): -O0 948 locals in 119 functions; -O1 3,604 in 56,
  the largest function 1,710.
- licm per function (scratch: compile with licm, sr and cse off, then `licmFunction` on each function):
  ```
  {"name":"func_32","loops":1,"brTables":1,"localsBefore":543,"hoisted":1125,"regrouped":987}
  {"name":"func_61","loops":15,"brTables":0,"localsBefore":98,"hoisted":544,"regrouped":279}
  {"name":"main","loops":27,"brTables":0,"localsBefore":6,"hoisted":142,"regrouped":62}
  total hoisted 2002
  ```
- Gates for the tre fix so far: `npm test` in apps/c, both modes: 113 pass, 1 skipped (wazero not built), 0 fail, each
  mode; it includes tre-goto.c with and without `--goto-all`. c-testsuite: native 217, rv32emu 217, interp 216 + 1
  timeout (00040). 00040 has no goto, so the change cannot touch its code; rerun alone it timed out again at 120 s
  (64 s of CPU in 124 s of wall time: the load). A timed run without a timeout is in progress.

### Why
- A timeout in a differential campaign is either a hang (wrong code) or a cost problem; only running it to the end
  tells which.

### What worked
- Pass bisection through `CompileOptions.passes`: one flag per pass, no source change.

### What didn't work
- My first gate runner put the node command in a variable, `N="node --conditions=…"; $N …`: zsh does not split it, every
  gate "ran" in a second with exit 127. Rerun with the command written out.
- I started a fifth job (the licm cap timing) while 00040 and the three torture jobs ran; stopped it (no child left).

### What I learned
- licm is "exact by construction" (only effect-free invariant arithmetic moves), but not free: each hoisted value is
  a local live across the loop. apps/wasm's interpreter builds SSA from the locals (translate.ts, Braun et al.) and its
  x86-64 register allocator builds an interference graph over them: 1,125 values live across a loop that contains
  every block of the function cost each block transition, and the graph overflows a JavaScript Set (2^24 entries:
  "Set maximum size exceeded").
- In the basic-block scheme, the dispatch loop is not a loop in the sense licm assumes: its "iterations" are jumps
  between C statements, and everything invariant in the function is invariant in it.

### What was tricky to build
- Measuring licm without changing the sources the running gates compile from: the scratch script compiles with
  licm off and applies `licmFunction` itself.

### What warrants a second pair of eyes
- Whether capping the hoists per loop is the right fix, or skipping the dispatch loop, or both (Step 9).

### What should be done in the future
- The x86-64 backend's scaling on large functions (apps/wasm `regalloc.ts`) is not ctk-c's; I record it for the
  coordinator.

### Code review instructions
- `apps/c/src/licm.ts` `hoist`, `licmFunction`; `apps/c/src/codegen.ts` `cfgBody`.

### Technical details
- Seed 2's goto: `goto lbl_991;` at line 610 of the generated program, in `func_32` (lines 406–893).

## Step 9: The coordinator ends the work with wazero

The coordinator relayed (2026-12-06) the user's words: "we can stop with the wazero at this point". From now on the
differential set is ctk-c on the interpreter, native x86-64 and the RV32 emulator, against gcc and clang; a failure only
under wazero is no finding, and no effort goes into wazero. Existing code may keep a wazero option. My driver
(40-csmith.ts), the reduction (42, 43), the rule checker and its test never had a wazero engine: `grep -i wazero` over
them finds nothing (exit 1). The skipped wazero test in `npm test` ("tools/wazero-run is not built") stays as it is.

### Evidence and commits
- N/A (an instruction; nothing to change).

### Noteworthy decisions or failures
- None.

### Remaining requirements and next action
- Bench checksum gate for the tre fix, then commit it; the licm cap (Step 8) with its test.

## Step 10: The tre fix committed; the reduction pipeline tested end to end

The tre fix (Step 4) passed every gate and is committed (f3c73b5). With the old codegen.ts put back in the working tree
for a while, the reduction pair worked end to end on a small hosted program with the tre/goto bug and some dead
weight: 42-interesting.sh said "interesting", and 43-reduce.sh (cvise, four tests at a time) cut it from 26 to 19
lines in 998 s, down to the same function as my hand reduction.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Fix each bug in its own commit with its reduced test; make reduction reproducible.
**Inferred user intent:** Findings that turn into small regression tests without manual work.
**Commit (code):** f3c73b5 — "ctk-c: set the basic-block scheme's state to 0 on entry, so tre's jump back starts at block 0"

### What I did
- Gates for f3c73b5:
  - `npm test` (apps/c, both modes): 113 pass, 1 skipped, 0 fail each.
  - c-testsuite (`12-c-testsuite.ts --engines interp,native,rv32emu --jobs 3`): native 217, rv32emu 217, interp 216 +
    1 timeout (00040). 00040 alone: correct, "840.04 s wall, 389.91 s user" under a load average of 20–39; its
    module is byte-identical with and without the fix (`cmp` of `cli.ts -O1 … -o` before and after: no difference),
    as it must be (no goto, so no basic-block scheme).
  - GCC torture (`13-gcc-torture.ts --engines interp,native --jobs 3`): native 1455, interp 1454 + 1 timeout
    (strncmp-1); strncmp-1 alone on interp: "interp: 1 pass" in 45 s.
  - `03-bench-checksums.ts`: "all checksums equal clang's".
- Negative test of 42 (the fix in place, the small program): exit 1, ctk-c prints gcc's `checksum = DFD790F8`, and the
  clang wasm32 reference agrees with gcc.
- Positive test (old codegen.ts): exit 0; ctk-c printed `checksum = 41A01747`.
- `43-reduce.sh DIR 1 interp`: "43-reduce: 19 lines in …/reduced.c", "43 exit 0 after 998 s". The result:
  ```c
  int f(int n) {
    int i = 0;
  again:
    i++;
    if (i < 2)
      goto again;
    if (n <= 0)
      return 0;
    return i + f(n - 1);
  }
  int main() {
    int __trans_tmp_1 = f(g_1);
    mix(__trans_tmp_1);
    printf("checksum = %X\n", crc);
  }
  ```
  (with `uint32_t crc, g_1 = 3; void mix(uint32_t x) { crc = x; }` above it).
- Restored codegen.ts (`git checkout`) and removed the licm probe (`src/_licm_probe.ts`, Step 8's experiment).

### Why
- A reduction script that has never reduced anything is untested.

### What worked
- The warning filter let the original through (after the two fixes of Step 6's follow-up: `-Woverflow` on unsigned
  conversions and `-Wdangling-pointer` are no UB signals; ASan's `detect_stack_use_after_return=1` covers the latter).

### What didn't work
- N/A.

### What I learned
- cvise needs about 1,000 s for a 26-line program at this load (each test compiles four times and runs ctk-c);
  Csmith's 1,000–2,000-line programs will take hours each. Reduce only real findings, one at a time.

### What was tricky to build
- Testing the reduction against a bug that is already fixed: the old source in the working tree while nothing else
  compiled from it.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- Merge ctk-008/c (PR #7's fixes), move rules.test.ts into the tests, apply the licm bound (Step 8).

### Code review instructions
- `scripts/42-interesting.sh`, `scripts/43-reduce.sh`.

### Technical details
- The original 26-line program is in this step's scratch directory only (no ROM-like or third-party content; written by
  me for the test).

## Step 11: Merged ctk-008/c (PR #7's three fixes); the rule checker's test joins npm test

The coordinator reported PR #7's review fixes on ctk-008/c (126a322): if-select keeps C's evaluation order (opt.ts),
bit-field stores evaluate the value first (codegen.ts storeBits/assign/rmw), packed bit-fields across a unit laid out
as GCC (types.ts). I merged at a clean point (after committing the scripts and the diary, b007bd4): `git merge
--no-edit ctk-008/c` merged without a conflict (2f80ce7); my tre fix is in `cfgBody`, theirs in other functions. On
the merged base the rule checker finds no difference any more, and `apps/c/test/rules.test.ts` moved from my scratch
directory into the tests.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Take PR #7's fixes; show that the checker's if-select finding is gone with them.
**Inferred user intent:** The fuzz branch tests the compiler as it will be merged.
**Commit (code):** 2f80ce7 — "Merge branch 'ctk-008/c' into ctk-011/fuzz"

### What I did
- `node --test test/rules.test.ts` on the merged base:
  ```
  ok 1 - rule checker: no rule or pass changes what a tree does
  ok 2 - rule checker: every rule and pass fired
  ok 3 - rule checker: differences only where a known precondition is violated
  ok 4 - the checker's own test: it finds PR #7's if-select bug
  ok 5 - the checker's own test: it finds tre's bug on the basic-block scheme before CTK-011's fix
  # duration_ms 1581
  ```
- `45-rule-check.ts --cases 300 --probe-seeds 3`: 67 rules and passes in 11.4 s, exit 0, "no rule or pass changed
  what a tree does"; `if-select 401 cases, 54 probes, 304 fired, 304 same, 0 differ`.

### Why
- Step 3's counterexample is PR #7's bug; with its fix the checker must be quiet, and its own test (a copy of the old
  rule) keeps proving that it would notice.

### What worked
- A merge without conflicts.

### What didn't work
- N/A.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- Gates on the merged tree (with Step 12's change; they run together).

### Code review instructions
- `apps/c/test/rules.test.ts`.

### Technical details
- N/A.

## Step 12: licm hoists at most 8 expressions per loop

Step 8 found licm hoisting 1,125 values out of the dispatch loop of one Csmith function. I tried two bounds on a copy
of licm.ts outside the build: at most 8 hoisted expressions per loop, the most used first, made seed 2 at -O1 run in
14 s on the interpreter, against 131 s without the bound from the same pipeline. No loop of apps/wasm's 13 benchmarks
has more than 6 candidates, so the bound leaves those modules byte-identical. The bound is now in licm.ts
(`MAX_HOISTS = 8`), with a test in compile.test.ts that fails without it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Fix what the campaign finds, in small commits with tests.
**Inferred user intent:** ctk-c's -O1 must not be many times slower than -O0 on real programs.
**Commit (code):** fd2c1b1 — "ctk-c: licm hoists at most 8 expressions per loop, the most used first"

### What I did
- Probe (a copy of licm.ts in src/, imported by nothing, `LICM_CAP` from the environment; removed afterwards):
  `cap 8: hoisted 280, regrouped 1435` and `cap 1000000: hoisted 2002, regrouped 1433` for seed 2; on the
  interpreter `cap 8 exit 0 same 14 s` and `cap 1000000 exit 0 same 131 s`.
- Hoist candidates per loop over apps/wasm/bench/src (uncapped): "all: 88 loops, 0 over 8, 2 over 4"
  (jacobi2d and quicksort have 6).
- licm.ts: `MAX_HOISTS = 8`; `hoist` sorts the groups by their number of occurrences (stable), keeps 8, and hoists
  them in their original order; the header explains why.
- compile.test.ts: a function with goto and one with a `for` loop, each with 40 distinct constants above 2047 in the
  loop; licm on against licm off must add at least one and at most `MAX_HOISTS` locals, and fewer than 40. With
  `MAX_HOISTS = 1e9`: `not ok 1 … error: 'g: 40 of the 40 constants hoisted out of one loop'`; with 8: ok.
- The 13 benchmark modules compiled with and without the change: all 13 byte-identical (`cmp`).
- Seed 2 through the driver (`40-csmith.ts --one prog.c --opt 1 --engine interp`): "34.87 s wall 18.08 s user"
  including the compile, output identical to gcc's (it was 274 s for the run alone).
- `45-rule-check.ts --cases 300 --only '^licm$'`: 300 fired, 297 same, 0 differ, 3 excused (addr-wrap).

### Why
- Each hoisted expression is a local live across the whole loop: a register in every iteration on RV32 and x86-64, a
  phi in apps/wasm's SSA. Recomputing a constant costs one or two instructions; keeping 1,000 of them live costs spills
  everywhere.

### What worked
- Bisection by `CompileOptions.passes`, then measuring licm alone on the module before it.

### What didn't work
- My first version of the test passed vacuously: the scratch compile had no `main`, so the optimizer pruned `g` and
  `h` (`out.funcs` was empty and the test reported "g: licm hoisted nothing"). Then the bound check compared with
  `MAX_HOISTS` itself, so raising it to 1e9 to see the test fail still passed; it now also requires fewer than 40.

### What I learned
- A pass that is exact can still need a bound: the trade-off it assumes (a register for an instruction per iteration)
  holds for a few values, not for a thousand.

### What was tricky to build
- Choosing which 8: the most used first, ties in tree order, so that small loops (all of the benchmarks) are
  unchanged.

### What warrants a second pair of eyes
- Whether 8 is right for RV32 (31 registers) as well as x86-64 (15); the benchmarks never reach it.

### What should be done in the future
- The x86-64 backend's register allocator on large functions (apps/wasm) remains slow: seed 2's -O0 module took 94 s
  to compile natively. Not ctk-c's; for the coordinator.

### Code review instructions
- `apps/c/src/licm.ts` (`MAX_HOISTS`, `hoist`); `apps/c/test/compile.test.ts` (the last test).

### Technical details
- Gates (npm test both modes, c-testsuite, torture, bench checksums) run on the merged tree with this change.

## Step 13: The checker finds a crash of combine-stores in the toolkit's checked mode

The first gate run on the merged tree failed in `npm test`'s second mode (`TK_CHECKS=1`): rules.test.ts died with a
TypeError from the toolkit. `combineStores` (opt.ts) kept its combined words and the untouched statements in one
array, tagging the words with `store: true`, and then read `.store` from every element; in checked mode a tree value
asked for a property it does not have throws. It happens whenever four byte stores forming a little-endian word share
a `seq` with another statement, which C code does (a function that stores a word byte by byte between other
statements); ctk-c's own test had the four stores alone in their `seq`. In normal mode the read gave `undefined` and
the output was right, so only the checked mode crashed. Fixed by remembering the words in a Set.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Fix what the tools find, each with a test.
**Inferred user intent:** `npm test` green in both modes, with the checker in it.
**Commit (code):** 865d019 — "ctk-c: combine-stores reads no property a tree value does not have (crashed under TK_CHECKS=1)"; the checker's test: f232007

### What I did
- The failure (`npm test`, the `TK_CHECKS=1` run):
  ```
  TypeError: wtree value %42 (if) has no 'store'
      at Object.get (packages/toolkit/src/diag.ts:125:13)
      at apps/c/src/opt.ts:340:20
  ✖ test/rules.test.ts (4898.718593ms)
  ```
  (the first mode: 123 tests, 122 pass, 1 skipped.)
- opt.ts `combineStores`: `out` holds statements and words, `words` is a `Set` of the words; no property is read from a
  tree value.
- compile.test.ts: a non-inlined `put` with `n = 1;` before and `n = 2;` after the four byte stores; the word store must
  be combined and the program must return 1. Under `TK_CHECKS=1` without the fix: `not ok 1 … error: "wtree value %2
  (i32.store) has no 'store'"`; with the fix: ok.
- rules.test.ts under `TK_CHECKS=1`: 5 pass.

### Why
- A checked mode that crashes on valid input hides every other check behind it.

### What worked
- The checker's random seqs put statements around the byte stores that the hand-written tests never did.

### What didn't work
- My earlier `TK_CHECKS=1` run of rules.test.ts (Step 6) printed nothing I looked at: I grepped for TAP lines from
  the spec reporter. I only saw the crash in the gate.

### What I learned
- The toolkit's checked mode turns a read of a missing property into an error; code that tags tree values with ad-hoc
  fields or probes them for one breaks there.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Other places that may read a missing property from a tree value: I know of none, and `npm test` in checked mode
  passes.

### What should be done in the future
- N/A.

### Code review instructions
- `apps/c/src/opt.ts` `combineStores`; `apps/c/test/compile.test.ts` (the little-endian test's last case).

### Technical details
- N/A.

## Step 14: Can Csmith find PR #5's two ctk-c bugs? No; a targeted generator (46) does, and finds their whole extent

The coordinator relayed two ctk-c wrong-code bugs from PR #5's review, which another agent is fixing: (a) GNU
`a ?: b` evaluates `a` twice (`int i=4; int a=i++ ?: 9;` gives a=5, i=6); (b) compound assignment on a narrow
unsigned bit-field computes in the declared type instead of the promoted int (`unsigned x:3 = 6; x /= -2` gives 0,
not 5). The question was whether Csmith generates either, and if not, whether a batch can be weighted towards them.
Neither is reachable with Csmith 2.3.0, whatever the options. A small systematic generator, 46-narrow-ops.ts, finds
both at once, and exactly those two: 8,520 cases at -O0 and -O1, and ctk-c differs from gcc and clang only in these two
families. I did not fix them (the other agent's work).

The coordinator also moved long runs to uu.local (16 cores, 32 threads; at most 12 jobs; no timing there). I set up
the `fuzz` copy there.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Answer whether the campaign reaches bugs of PR #5's kind; extend it if it does not.
**Inferred user intent:** A test method that would have found those bugs, and finds their siblings.
**Commit (code):** pending

### What I did
- Csmith's options: `--bitfields` and `--compound-assignment` are on by default; there is no option for GNU extensions
  (`csmith --help | grep -iE "gnu|extension|ternary|conditional"`: nothing).
- 60 fresh programs (seeds 1001–1060), compound operators counted:
  ```
  on bit-fields:  28 &=  173 +=  71 -=  24 ^=  19 |=
  on anything:  1070 &=  922 +=  369 -=  1044 ^=  1000 |=
  ```
  `*=`, `/=`, `%=`, `<<=` and `>>=` never occur: Csmith writes those as `x = safe_div_…(x, y)`, where the
  promotions are a function call's. For `+ - & ^ |` the low bits are the same in the declared type and in int, so
  (b) cannot show. `?:` with an empty middle: 0 occurrences. Weighting a batch cannot reach either bug.
- A hand probe first: `/=` and `%=` with a negative right-hand side differ on `unsigned :3` and `unsigned :12` (gcc 5, 3,
  2763; ctk-c 0, 7, 0), at -O0 and -O1; `unsigned char`, `unsigned short`, shifts, signed fields agree.
- 46-narrow-ops.ts: lvalues of 24 kinds (unsigned and signed bit-fields of widths 1–31, `unsigned long long` fields of
  33, 40, 63 bits, `_Bool`, the char and short types, int, unsigned, long long), every compound operator, right-hand
  sides `1 2 3 -1 -2 -3 7u 2u 0x80000000u -2LL 3ULL`, `++`, `--`, and `t = x++ ?: 9`; values chosen inside defined
  behaviour (gcc -O0 with UBSan must run clean, and -O2 agree); gcc and clang as references; ctk-c at -O0 and -O1 on
  the interpreter. Result: "24 lvalue kinds, 8520 cases, each at -O0 and -O1: 414 differ from gcc and clang; 28
  differ from gcc as clang does". The 414, by family: `/=` and `%=` on unsigned bit-fields narrower than int
  (40 + 40 per level: bug (b), including `%=`, which the review did not mention); `x++ ?: 9` on every type (the value
  and the variable afterwards: bug (a)). Nothing else differs.
- The 28: `unsigned long long` fields of 33 and 40 bits with `/=`, `%=`. gcc computes in an N-bit type (`ull33 = 1000;
  ull33 /= -2LL` → 8589934092), clang and ctk-c in `unsigned long long` (→ 0); C leaves bit-fields of other types than
  int, unsigned and _Bool implementation-defined, and ctk-c's expected outputs come from clang. Not a bug.
- My first runs of 46 skipped two groups on UBSan reports that were my cases' fault: `1000000000000 * 2147483648` in
  long long, and gcc's treatment of a 63-bit `unsigned long long` field as `long long` (`9223372036854775805 * -2
  cannot be represented in type 'long long int'`); smaller values there now.
- uu.local: csmith 2.3.0 (git 30dccd7, the laptop's), cvise 2.4.0, clang-18 (not as `clang`; uu's env sets
  `CLANG=clang-18`), gcc 11.4 with the sanitizer runtimes. My scripts now honour `$CLANG`. 17-uu.sh leaves ttmp out
  of the sync, so I rsync my two script directories (CTK-011's and CTK-008's, which 40 imports) into the same relative
  places in `~/ctk-uu/fuzz`, and csmith-runtime, c-testsuite and gcc-torture into `~/ctk-uu/_third_party`; `npm ci`
  there. A two-seed smoke batch: "2 generated, 0 discarded, 2 agreed" in 53 s; the clang wasm32 arbiter prints 1 on
  the crafted LP64/ILP32 program, as on the laptop.

### Why
- A generator only finds what it writes. Csmith's safe-math discipline keeps exactly these operators out of compound
  assignments.

### What worked
- Two references: a case that only gcc disagrees with is implementation-defined, not a finding.

### What didn't work
- See the UBSan skips above.

### What I learned
- Seed 2 now agrees on uu at -O1 on every engine: with the licm bound (Step 12) apps/wasm's x86-64 backend compiles
  its -O1 module, which crashed before ("Set maximum size exceeded").

### What was tricky to build
- Keeping 8,520 generated cases inside defined behaviour: promotions to int make 31-bit fields overflow where 16-bit
  ones do not, and gcc treats a 63-bit unsigned long long field as signed.

### What warrants a second pair of eyes
- For the agent fixing (b): `%=` has the same bug as `/=`, at every width below 32 (46 lists every case).

### What should be done in the future
- Run 46 after the other agent's fix: it should then report 0 findings.

### Code review instructions
- `scripts/46-narrow-ops.ts`.

### Technical details
- 46's output lines: `-O1 s.u3=7; /= -2: gcc 5 5, clang 5 5, ctk-c 0 0` (value as signed and as unsigned).

## Step 15: Gates on the merged tree; three commits; the first batch on uu

Gates on the merged tree with the combine-stores fix and the licm bound: `npm test -w apps/c` on uu, both modes, 123
tests, 122 pass, 1 skipped, 0 fail; c-testsuite native 217, rv32emu 217, interp 216 + 00040's timeout (its module is
byte-identical to the one that ran correctly in Step 10: `cmp`, no difference); GCC torture interp 1455, native 1455;
benchmark checksums "all checksums equal clang's". Committed separately: 865d019 (combine-stores), f232007 (the
checker in npm test), fd2c1b1 (the licm bound). Then a 1,000-program Csmith batch on uu: seeds 100–1099, 12 jobs,
RV32 emulator on every tenth seed.

### Evidence and commits
- 865d019, f232007, fd2c1b1 (above). The first `npm test` of this round failed only because of the combine-stores crash
  (Step 13), before its fix.

### Noteworthy decisions or failures
- The compile.test.ts changes of two commits were in one file: staged the combine-stores part from a copy without the
  licm test, then restored the whole file for the next commit.

### Remaining requirements and next action
- Triage the batch; reduce real findings on uu with 43-reduce.sh; commit 46 and the $CLANG changes.

## Step 16: uu has csmith and clang-18; building well-known tools from source there is allowed; CPUs 14/15 for timing

The coordinator relayed (2026-12-06): the user installed csmith, clang-18 and the other packages on uu, so full Csmith
campaigns can run there; and the user said, verbatim: "you can also build the tools from source on uu, like. as long
as its well known software". That covers a pinned YARPGen, creduce/cvise or similar, built in `~/ctk-uu/` (nothing
installed system-wide). Also: timed runs move to uu, on physical cores 14 and 15 (CPUs 14, 15, 30, 31); throughput
work runs on CPUs 0–13 and 16–29, and `~/ctk-uu/env` pins every command started through 17-uu.sh there; at most 12
jobs.

### Evidence and commits
- My batch b1 (Step 15) had started before the pinning: `taskset -cp` showed `0-31` on its processes. I pinned its
  whole process tree (the ssh shell 63136, node 63137 and every live descendant) with `taskset -a -cp 0-13,16-29`:
  "pinned 7 processes"; afterwards node 63137 and a child: "current affinity list: 0-13,16-29". New children inherit it.

### Noteworthy decisions or failures
- YARPGen (Step 7) may now be built from source on uu. Not started in this session: the Csmith batch and its triage
  come first; it is the next step of this phase if the coordinator wants it.

### Remaining requirements and next action
- Batch b1's triage.

## Step 17: A bug the campaign missed — and the rule checker had shown, under a wrong excuse; 47-neg-index

The coordinator relayed that the SQLite/Lua agent found a ctk-c wrong-code bug that Csmith missed: the peephole that
folds `x + c` into a load's offset is unsafe when c contains a global's address and x is negative; `buf[i + 1]` with
i = -1 traps out of bounds. Another agent is fixing it; I do not. The coordinator also changed how scripts reach uu:
only the coordinator's 17-uu.sh, which now syncs ttmp too (except `ttmp/**/sources`), so my rsync of the script
directories (Step 14) is no longer needed; I already called the coordinator's copy.

**Correction to Steps 3, 6 and 15 (mine):** the rule checker did show this class. Every `*-offset` rule had differences
that I excused as the precondition 'addr-wrap', justified as "C's pointer arithmetic stays inside an object". That
justification is wrong. C keeps the whole address `buf + 4*i + 4` inside `buf`, but after the reassoc rules move the
constants out, `x` in `x + c` is `4*i` alone, which is negative for i = -1, and wasm adds the offset without wrapping.
The checker's interpreter showed exactly the trap; I filed it under a precondition that C does not provide. The
precondition's text in rulecheck.ts now says so. The excuse stays until the fix lands, so that `npm test` keeps
reporting new problems rather than this known one.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Record the gap; extend the campaign towards bugs of this kind; do not fix this one.
**Inferred user intent:** Know why the tools missed it, and have one that catches it.
**Commit (code):** see the next commit (47, the rulecheck.ts text, this step)

### What I did
- 47-neg-index.ts: element types char, short, int, long long, double; arrays global, static, a global struct's member,
  a row of a global 2-D array; index shapes `i + 1`, `i + 5`, `1 + i`, `i + 9`, `i - 2 + 7`, `2 * i + 9`,
  `(i + 6) + j`, `j + i` with i negative (from a volatile) and the index in range; load, store, `+=`, `&a[…]`; gcc -O0
  with UBSan and ASan, gcc -O2 and clang -O1 as references; ctk-c at -O0 and -O1 on the interpreter; one program per
  type, shape and array kind (a trap ends a program).
- Result: "5 element types, 640 cases, each at -O0 and -O1: 280 differ from gcc and clang". By level and array kind:
  `35 -O1 g`, `35 -O1 gs`, `35 -O1 m`, `35 -O1 st` — every element type, every array kind, every shape with a
  constant part (7 of 8; `j + i` has none) traps at -O1, e.g.
  `-O1 char g_c[i + 1] store (i=-1, j=0): gcc 7, ctk-c <nothing: exit 134, trap: out of bounds memory access>`.
  Nothing differs at -O0.

### Why
- Csmith's array indices are loop counters from 0 and constants; it never writes `a[i + k]` with i < 0.

### What worked
- A two-minute generator that names the whole extent of the bug for the agent fixing it.

### What didn't work
- My first version used one program per element type: the first trap ended it, and the output showed only the plain
  global array. Split by shape and array kind.

### What I learned
- An excused precondition must be one that the source language guarantees for the exact subtree the rule matches, not
  for the expression it came from. The checker cannot know which subtree was a C pointer; for the offset rules the
  answer is "only if nothing reassociated it", which is not something to assume.

### What was tricky to build
- Keeping the stdout of a trapping program: it is lost when the trap ends the program, so a trap shows as an empty
  first line and a missing second.

### What warrants a second pair of eyes
- Whether other rules in the checker are excused by 'addr-wrap' for the same wrong reason: licm's offset unfolding is
  the other user, and it undoes the fold rather than making it, so it should be safe; worth re-checking after the fix.

### What should be done in the future
- After the fix: run 47 (expect 0) and narrow the 'addr-wrap' excuse in rulecheck.ts to what the fix makes true.

### Code review instructions
- `scripts/47-neg-index.ts`; `apps/c/test/rulecheck.ts` PRECONDITIONS.

### Technical details
- N/A.

## Step 18: 47 tested against the offset-fold fix: it finds the bug before 8b7d3e7 and nothing after

The coordinator reported the offset-fold miscompile fixed in 8b7d3e7 on ctk-011/sqlite-lua (regression tests
`test/programs/neg-index.c`, `test/negindex.test.ts`), and asked for a generator test: `G[e + k]` with G a global
array, e < 0 and e + k ≥ 0 at run time, loads and stores, element sizes 1/2/4/8, structs too, at -O1 with and without
reassoc; it must find the bug on 05c4489 (the commit before the fix). 47 already had most of this shape; I added an
array of structs (`struct E { short a; int b; long long c; }`, accessed through `.b`), a third configuration (-O1
with `passes: { reassoc: false }`), and `--repo CHECKOUT` to run ctk-c from another checkout.

### Evidence and commits
- Detached worktrees at 05c4489 and 8b7d3e7 in my scratch directory (`npm ci` in each), removed afterwards.
- 05c4489: "6 element types, 768 cases, each at -O0, -O1 and -O1 without reassoc: 384 differ from gcc and clang";
  traps at -O1: 28 programs for each of char, short, int, long long, double and the struct (7 shapes × 4 array
  kinds); at -O1 without reassoc: 24 programs, all char (with element size 1 the index is not scaled, so the
  negative part reaches the fold without reassoc); nothing at -O0.
- 8b7d3e7: "768 cases … 0 differ from gcc and clang".
- Commit: the next one (47's extension and this step).

### Noteworthy decisions or failures
- I did not fix anything here: the fix is the other agent's (8b7d3e7). My branch does not have it; 47 on my branch
  still reports the bug (Step 17).

### Remaining requirements and next action
- Batch b1's triage.

## Step 19: Batch b1 on uu — 1,000 Csmith programs, no wrong code; the backends' register allocators; the long rule-checker run

The first full batch (seeds 100–1099, 12 jobs on uu, RV32 emulator on every tenth seed, native compile capped at
60 s) found no program on which ctk-c's output differs from gcc's. Its failures are apps/wasm's: the x86-64 and RV32
register allocators fail to converge on some Csmith functions, the x86-64 backend needs over 60 s for 95 of the
programs, and the RV32 emulator is too slow for 13. The long rule-checker run (5,000 cases per rule) found nothing
either.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Run the campaign; triage; report what it finds.
**Inferred user intent:** Know whether ctk-c miscompiles real-looking C, and what else breaks.
**Commit (code):** N/A (a run; the diary is committed with the next step)

### What I did
- `17-uu.sh <worktree> fuzz node … 40-csmith.ts --count 1000 --start 100 --jobs 12 --rv32-every 10 --work
  ~/ctk-uu/fuzz-work/b1`, about 3 hours (the tree of fd2c1b1 + the scripts). The summary:
  ```
  csmith: 1000 generated, 174 discarded, 803 agreed, 0 differed, 8 crashed, 0 refused, 15 timed out
    discarded: {"slow":138,"sanitizer":32,"ILP32":4}
    crashed in: {"x86-64 backend":11,"rv32 backend/emulator":4}
    native skipped (x86-64 backend over the timeout) for 95: …
  ```
- The 8 crashes: seeds 106, 200, 322, 350, 369, 381, 392, 404; every one is "register allocation did not converge"
  (x86-64: `func_2`, `func_8`, `func_64`, `func_39`, `func_46`, `func_1`, `func_11`, `func_16`; RV32 at -O0 in
  200 and 350, through rv32emu). In each, ctk-c's module runs correctly on the interpreter at -O0 and -O1. Some fail at
  -O0, where no ctk-c optimization runs: apps/wasm's backends, not ctk-c. The modules stay in
  `uu:~/ctk-uu/fuzz-work/b1/seed-N/` (O0.wasm, O1.wasm, repro.sh).
- The 15 timeouts: 13 are the RV32 emulator (240 s); seed 922 at -O0 on the interpreter (over 120 s; -O1 77 s: a
  heavy program); seed 446 at -O1 on the interpreter (over 120 s, -O0 73 s; -O1's compile 55 s): being looked at (Step 20).
- The ILP32 arbiter discarded 4 programs whose ctk-c output differs from gcc's (LP64) exactly as clang
  --target=wasm32's does.
- Discards "slow": gcc -O0's binary runs over 2 s (the interpreter would need minutes). "sanitizer": UBSan/ASan
  reports, among them misaligned loads through Csmith's packed structs.
- `45-rule-check.ts --cases 5000 --probe-seeds 10 --seed 7` (laptop, one process): "67 rules and passes, 5000 random
  cases each (seed 7), 10 seeds per probe, 168.6 s"; 316,276 firings, 313,733 same, 0 differ, 2,543 excused by
  preconditions (addr-wrap: the 23 offset rules and licm; uninit-read: tre 39, inline 6); every rule fired at least
  895 times (store16-mask). "no rule or pass changed what a tree does".
- The batch's processes were pinned to CPUs 0–13, 16–29 from Step 16 on.
- The last line of the batch's log, after the summary: `17-uu.sh: line 22: --exclude: command not found`, `batch
  exit 127`: the coordinator's 17-uu.sh changed on disk while bash still read it, after my command had returned. The
  batch's results are complete.

### Why
- Csmith at its defaults over a thousand seeds is the broad net; the targeted generators (46, 47) are the narrow ones.

### What worked
- The native child with its own timeout (Step 6): 95 slow backend compiles cost 60 s each instead of blocking a job.

### What didn't work
- Nothing of mine; see the 17-uu.sh line above.

### What I learned
- After f3c73b5 and fd2c1b1, and with PR #7's fixes merged, a thousand Csmith programs at default options find no
  wrong code in ctk-c. The bugs found since came from the rule checker (tre, combine-stores) and from targeted
  generators (46: PR #5's two bugs; 47: the offset fold), not from Csmith. Csmith's language subset (no compound
  `/=`, no GNU extensions, indices from 0) explains part of it.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- apps/wasm's register allocators: 8 of 1,000 programs, at -O0 too.

### What should be done in the future
- Hand the backend crashes to whoever owns apps/wasm's backends (seed directories above).

### Code review instructions
- N/A.

### Technical details
- Batch output: `uu:~/ctk-uu/fuzz-work/b1/summary-100-1099.json`, `verdicts.jsonl`.

## Step 20: Seed 446 is slow, not wrong; where P3 stands

Seed 446 (batch b1's interpreter timeout at -O1) runs to the end at -O1 with gcc's output in 127 s, against 73 s at
-O0: slower, not wrong. With each pass after the fixpoint switched off in turn the times are all alike (seven runs at
once on uu, each including a 55 s compile): no single one of them is the cause, unlike seed 2 (Step 8). What remains
is inlining or the fixpoint's rules, which `CompileOptions.passes` cannot switch off; a 1.7× slowdown is a performance
note, not a finding, and I leave it there.

### Evidence and commits
- On uu: `O1 full: exit 0 same 127 s`; `no-sr: exit 0 same 178 s`, `no-cse … 182 s`, `no-licm … 185 s`,
  `no-loads … 191 s`, `no-reassoc … 193 s`, `no-tre … 195 s`.

### Noteworthy decisions or failures
- None.

### Remaining requirements and next action
- **Run so far:** Csmith 1,003 programs through the driver (3 on the laptop, 1,000 on uu) plus seed reproductions;
  the rule checker at 5,000 cases per rule (316,276 firings) and in `npm test`; 46-narrow-ops 8,520 cases; 47-neg-index
  768 cases, also on 05c4489 and 8b7d3e7.
- **Found and fixed here (each with a test):** tre on the basic-block scheme (f3c73b5, `test/programs/tre-goto.c`);
  combine-stores crashing under TK_CHECKS=1 (865d019); licm hoisting without bound (fd2c1b1). The checker joined
  `npm test` (f232007).
- **Found, fixed elsewhere:** PR #7's if-select (the checker's counterexample, Step 3); PR #5's ?: and bit-field
  `/=` `%=` (46, being fixed by another agent); the offset fold with negative index parts (47; 8b7d3e7 on
  ctk-011/sqlite-lua; my 'addr-wrap' excuse in the checker was wrong, Step 17).
- **Found, not ctk-c's:** apps/wasm's x86-64 and RV32 register allocators do not converge on 8 of 1,000 Csmith
  programs; the x86-64 backend needs over 60 s for 95 (seed 2's -O0 module: 94 s); the RV32 emulator is too slow for
  13. Seed directories on uu: `~/ctk-uu/fuzz-work/b1/seed-{106,200,322,350,369,381,392,404}`.
- **Next:** merge the fixes for ?:, the bit-field `/=` `%=` and the offset fold when they reach a branch I merge, then
  run 46 and 47 (expect 0) and narrow the checker's 'addr-wrap' excuse; YARPGen built from source on uu (allowed since
  Step 16; Step 7 says what it takes) as a second generator; more Csmith batches with non-default options
  (`--no-packed-struct`, so the sanitizer discards drop; larger `--max-funcs`).
