---
Title: Diary
Ticket: CTK-JS-013
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T16:24:27.820930647-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-013. Steps are chronological. design-doc/01 is the contract; the playbook
(`tools/gate/docs/playbook-feature-tests.md`) governs the testing, and this diary's last section, "Playbook findings",
records where it did not hold.

## Step 1: The brief, the reading, the baseline timings

### Prompt Context

**The coordinator's brief (verbatim):**

> You are building ticket **CTK-JS-013** in the compiler-toolkit monorepo: apps/js's numbers without a profile. That means fast paths in the generic builtins, direct calls to statically known callees, unboxed doubles, and no heap numbers where they don't escape. **You are also the first ticket to apply the new test playbook, and you correct it where it doesn't hold.**
>
> ## Where
> - Worktree: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-013`, branch `ctk-js-013/numbers`.
>   - It starts from `ctk-js-004/objects` (PR #50, the object model, about to merge), plus the playbook branch `ctk-js/test-playbook` (PR #54) merged in, plus the ticket commit b2ba1e4.
>   - Merge `origin/main` once #50 and #54 have landed.
>   - Push only with an explicit refspec: `git push origin refs/heads/ctk-js-013/numbers:refs/heads/ctk-js-013/numbers`.
>   - Open no PR and merge nothing into main; the coordinator does that.
> - Ticket: `ttmp/2026/12/09/CTK-JS-013--apps-js-numbers-without-a-profile-fast-paths-in-the-generic-builtins-direct-calls-unboxed-doubles-no-heap-numbers/`. Read its `index.md` first: Why, Scope and Done when, with the user's words.
> - **The playbook:** `tools/gate/docs/playbook-feature-tests.md`. Read it fully before anything else; it governs how you test.
> - **The design you implement:** CTK-JS-012's, on branch `ctk-js-012/speed-design`, at `ttmp/2026/12/09/CTK-JS-012--…/design-doc/01-…md`. Read it with `git show origin/ctk-js-012/speed-design:<path>`. Your parts are §S0 (number fast paths, direct calls) and §S3/§S5 (unboxed float64, removing heap numbers), restricted to what needs no profile, plus the collector rules for unboxed values and derived pointers.
> - Also read:
>   - AGENTS.md;
>   - `apps/js/README.md`;
>   - CTK-JS-002's architecture doc (tjs, generic ops, two versions, bailouts);
>   - CTK-JS-005's design §5.9 (roots, derived pointers);
>   - CTK-JS-008's ticket and results (the benchmark protocol and kernels in `apps/js/bench/`, `tools/bench-js/`).
>
> ## Applying the playbook (part of the deliverable)
> 1. **§4.1:** in your design doc (`design-doc/`, written before code), list the properties this ticket must have and the cheapest level that shows each. A fast path is a builtin-level property, to be tested against node with random and boundary inputs: Smi, doubles, NaN, −0, ±∞, int32 boundaries, and strings and objects for the slow path. Unboxing is a property of the compiled code, shown whole on a few kernels, plus the compiled-code dump. Also name the whole programs that prove the integration.
> 2. **§4.2, tier 0:** add the selectors the playbook calls for where they're missing. For example, an engine or program filter for `whole.test.ts` like the stress suite's `CTK_JS_GC_ENGINES`. Keep your inner loop at about 1 minute. Never run apps/js's full `npm test` locally.
> 3. **§4.3, tier 1:** write the ticket's own gate suite in `<ticket>/gate/45-….ts`, link it (`npm run gate -- link <ticket dir>`), and iterate with `npm run gate -- test --base <your start> --suites <your suite>,…`. **First validate the playbook's template**: `npm run gate -- config`, `plan`, one real run. Fix the playbook wherever the template or a command is wrong.
> 4. **§4.4:** one planted fault, recorded.
> 5. **§4.5:** measure and record each new test file's time.
> 6. **§4.6:** before the final checkpoint, unlink. Move the number property tests into main's suites (they belong in apps/js's tests) or into `.gate.d/` if a suite of their own earns its keep. Then run the narrowed checkpoint once and check CI.
> 7. **§5, timing:** one baseline timed run of the benchmark set before your first code change, and one after your last.
>    - Use `tools/bench-js` through the timing protocol on uu (`tools/bench/uu.sh` / the gate's `timing` request; read `tools/bench-js/README.md` and `tools/uu/README.md` first). `tools/bench-js/uu.sh` through gated has never been run; if it doesn't work, say exactly what failed and fall back to the documented manual protocol.
>    - Run bling's AArch64 timing the same way, if the protocol allows.
>    - Between the two, judge changes from the compiled code (`npm run js -w apps/js -- mid bench/mandel.js point -O`, `asm`), not from timing.
> 8. **Keep a section of your diary called "Playbook findings":** each rule that didn't hold, each budget missed and why, and each step that was missing. Correct `tools/gate/docs/playbook-feature-tests.md` in this branch, with an entry in its change log.
>
> ## The work
> - **Fast paths in the generic builtins** (`apps/js/runtime/generic.rtq` and friends), Smi and HeapNumber first, the generic path behind them. Error behaviour and results stay node's exactly.
> - **Direct calls** where tjs knows the callee statically, so mid's inliner can work. Watch closures, contexts and the calling convention (CTK-JS-002/003).
> - **Unboxed float64** where types are certain without a profile; box only where a value escapes; remove heap-number allocations that never leave a function. Follow the collector rules: unboxed values are not roots, and no derived pointer stays live across a call that may collect. Add the IR or toolkit checks the design names, if needed.
> - **Toolkit work** (mid, backends) goes into `packages/` with its own tests in both modes (AGENTS.md: a change to `src/` comes with a test; QuickJS-compatible).
>   - Such a change reaches the real-world C suites. That's correct: your checkpoint then includes them because the plan lists them.
>   - If you change `packages/toolkit/src/`, run `QJS=… npm run test:quickjs` if a qjs is available; otherwise say so.
>   - Keep toolkit changes general (they serve every front end) and in separate commits.
>
> ## Gates and constraints
> - Correctness, not identical output:
>   - every corpus program and benchmark kernel prints node's output on mid, Wasm and native, also under the collector's stress mode;
>   - the ladder must not lose rungs.
> - Native engines only (no `--engines interp,rv32emu`).
> - One gate request outstanding at a time; no gate-configuration edits while your checkpoint runs (the playbook's §4.7).
> - Corpus captures only under node 22.23.5.
> - Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
> - Diary in the ticket's `log/` (`docmgr doc add --ticket CTK-JS-013 --doc-type log --title "Diary"`): the request verbatim, what you did, failures with the exact command and error, and commits. Never invent output.
> - Scratch: `/tmp/claude-1000/s/183685462892/scratchpad/js-013/`.
> - **Other agents work in parallel.** Avoid their files where you can, and merge rather than rewrite:
>   - CTK-JS-010 is changing how the gate runs workspace test suites (tools/gate, `.gate.d/`);
>   - CTK-JS-011 is adding the library (JSON, Map, Set, Symbol, String/RegExp methods) on #50's branch;
>   - you both edit apps/js's runtime.
>
> ## Final message
> - What changed (runtime, tjs, mid, backends).
> - The before and after timing table per kernel, with each kernel's change explained from its compiled code.
> - Correctness results (engines, stress, ladder).
> - Your tier timings against the playbook's budgets.
> - The playbook findings and corrections.
> - Test counts, the checkpoint verdict, and the CI run.
> - Open questions.

### What I did

- Read the playbook, the ticket's index, CTK-JS-012's design (`git show origin/ctk-js-012/speed-design:…/design-doc/01-…md`),
  apps/js's README, `src/tjs.ts`, `src/whole.ts`, `runtime/generic.rtq`, `runtime/number.rtq`, the rtq harness and the
  generic-builtins, whole and stress tests, tools/bench-js's README and uu.sh, tools/uu/README.md, CTK-JS-008's diary
  (steps 3, 4 and 7) and its bling script.
- `npm ci` in the worktree (it had no node_modules).
- **The baseline, before any code change** (HEAD b2ba1e4, tree 87a8744242b7c296):
  - uu: `tools/bench-js/uu.sh ctk-js-013-uu-before --rounds 5 --builds node,node-sparkplug,ours,ours-wasm`, the first
    run of `tools/bench-js/uu.sh` through gated. It printed
    `submitted r3052: timing timing/ctk-js-013-uu-before: 1 items, expected about 8 min (measured times)`.
  - bling: `ttmp/…/CTK-JS-008…/scripts/01-bling-bench-detached.sh start . js-013 ctk-js-013-bling-before --rounds 5
    --builds node,node-sparkplug,ours,ours-wasm`, pid 1409716.
  - The builds `node-jitless` and `ign` are left out of both: neither is compared with in this ticket, and ign's cells
    are the slowest of a run.

- **uu's baseline passed**: `PASS timing timing/ctk-js-013-uu-before (r3052) on tree 87a8744242b7c296 after 6:40`,
  timed job j3053 on CPU 15 (3797 MHz before, 3790 after; the group's other CPUs at most 1.2 % busy; 308 s). The results
  came back to `tools/bench-js/out/results/` and are copied to `sources/ctk-js-013-uu-before.*` (with the JS CSV from
  `bench.ts report … --js-csv`). So `tools/bench-js/uu.sh` through gated works as its README says, first time.
  Geometric means of run time: ours / node-sparkplug 1.146, ours / node 4.330 (CTK-JS-008's 1.241 and 4.744 predate the
  collector, as CTK-JS-012 §2.2 warned: mandel 733 → 432 ms, series 750 → 485 ms here).
- The coordinator: PR #50 merged into main as 10e9f8e; merged origin/main (4bdd3c4, no content change). Gate runs use
  `--base origin/main` from now on. Then: PR #54 is this ticket's PR (head `ctk-js/test-playbook`); every push goes to
  both refs.
- Wrote design-doc/01 before any code (the playbook's §4.1): the static number types, representations, direct entries
  and closed functions, the collector's rules, and the properties P1–P10 with the cheapest level of each.
- `npm run js -- mid bench/mandel.js point -O` (the playbook's §5 command) prints only
  `not compiled: main: main@0 CreateFunctionContext [0], [1]: ctx_new is outside the number world`: `mid` shows
  CTK-JS-002's mixed-mode module, not the whole program. A playbook finding (below); this ticket adds `--whole`.

## Step 2: The fast paths, the types, direct calls (commits 62ceb08, 6e7cd05, e9172c4)

### What I did

- **bling's baseline**: `01-bling-bench-detached.sh start . js-013 ctk-js-013-bling-before --rounds 5 --builds
  node,node-sparkplug,ours,ours-wasm` (tree b2ba1e4, rsynced before any change), CPU 7 at 3.9 GHz, governor
  performance, GPU lock free, `exit 0`; fetched into `sources/ctk-js-013-bling-before.*`. Geometric means: ours /
  node-sparkplug 1.470, ours / node 4.715.
- **Fast paths** (62ceb08, design §3.1): a Number × Number path in every arithmetic and comparison builtin of
  `generic.rtq` (written by a small generator: each builtin has the same three paths), HeapNumber paths in
  Increment/Decrement/Negate, an integer path in Float64Mod. `rtq check` ok. Tests: `generic-builtins.test.ts` with
  fmod's integer edges (24.2 s, 8 tests, every engine and tagging), new `numbers-builtins.test.ts` (strings against the
  host on Wasm: 5.0 s, more than 10 000 checks), both passed first time.
- **Types, representations, direct calls** (e9172c4, design §3.2–§3.5): `src/numbers.ts` (the type pass),
  `whole.ts` (two passes: the first finds refusals untyped; the second translates with types), new tjs ops in
  `tjs.ts`, their lowerings, `f#direct` and the adapter `f#call`.
  - First run of `tjs --whole` on mandel showed `bit_to_tagged %closure`: the function's parameters had no `rep` while
    its body was built (fn.meta.reps is set after `tjs.fn` returns); fixed with a parameter-representation table.
  - The closed analysis first missed `fact` in numbers.js: main calls it through `ctx_get %3` where `%3` is main's own
    `ctx_new`, which `knownCallee` (speculate.ts) does not resolve. numbers.ts resolves an immutable slot's closure
    through any known context (a `ctx_new`, or a function's own context when it is made at one site) and counts only
    the loads and stores that may be to that context.
  - `CTK_JS_WHOLE_ENGINES=wasm node --conditions=ctk-source --test --test-concurrency=1 test/whole.test.ts`: 33 pass,
    1 fail, 3:04 wall: `trycatch.js`: `verify-ssa: breaking#direct: 1 problem / jump (jump) in b42 uses %3, which does
    not dominate it`. A handler block that no throwing op reaches any more (the try's ops became unboxed) had no mid
    predecessor. compileWhole now removes unreachable blocks of the program's functions before the root pass.
  - mandel's `point#direct` after mid's optimizer (`npm run js -- mid …/mandel.js point --whole -O`): a loop of
    `f64.mul`, `f64.add`, `f64.sub`, `f64.lt`, `f64.le`, no call, no root-stack store; `point` inlined into `run`. The
    shape of TurboFan's `point` (CTK-JS-012 §2.4).
  - `bench.ts check --builds ours,ours-wasm`: `26 of 26 cells print node's output`, 2:30 wall.
- **corpus/numbers.js** (new, captured with `npm run corpus -- numbers` under node 22.23.5 after giving
  `tools/capture-corpus.ts` a name filter: it captured every program before): passes on wasm, native and mid, and under
  `--gc-interval 1 --verify-heap` on Wasm.
- **Tests**: `numbers-types.test.ts` (6 tests, 2.2 s), `numbers-code.test.ts` (4 tests, 8.4 s; its first run failed on
  `GenericAdd` in `typed#direct`, which is the string concatenation of `show`'s results: the test was wrong).
- **Tier-1 suite** `gate/45-numbers.ts`, linked (`npm run gate -- link <ticket>`); `config` lists it ("1 .local: this
  worktree's own"); `plan test --base origin/main --suites js/numbers`: 2 items (x64, arm64), "about 4 min". First run:
  r3099.
- After e9172c4 (uncommitted, tier 0 only so far): context-slot loads inline (`load_context_slot`: fib's
  `LoadContextSlot` loop is gone), int32 loop counters (`x + 1` under a dominating `x < m`, m an int32), int32 sums
  whose every use truncates, the integer path of `%` inline. numbers.js gained `wrap` and `top` for the last two.

### Planted fault (playbook §4.4)

Two at once, on the tree after e9172c4:

1. `float64ToInt32`'s fast-path bound `2 ** 31` → `2 ** 32` (whole.ts): `npm run -s js -- run
   corpus/numbers.listing --whole --engine wasm --check` → `DIFFERENT from node`, 8.6 s; the diff's first line:
   `< -0 2147483648 … -2147483648 -2147483648 …` / `> … 2147483647 2147483647 …` (`2^31 >> b` saturated).
2. GenericMultiply's Number path `x * y` → `x * y + 0.0` (loses -0): `node --conditions=ctk-source --test
   --test-name-pattern WebAssembly test/generic-builtins.test.ts` → `fail 2`: `WebAssembly, i32 tagging:
   GenericMultiply(0, -0): smi 0, want -0` (and the same for i64), 4.4 s.

Both reverted.

## Step 3: Tier 1, the planted fault through the gate, the ladder, the counts (commits 80b24c0 and after)

### What I did

- **First tier-1 run, r3099** (`npm run gate -- test --base origin/main --suites js/numbers`, the suite with 14
  programs on Wasm and native in both checks modes): `PASS … after 6:08`, `js/numbers @x64 uu checks-off 33 (2
  skipped), checks-on 33 (2 skipped)`, the same on bling. Jobs j3100 (x64) 368 s, 564 s CPU, 2.5 GB peak; j3101 (arm64)
  308 s. Over the 5-minute budget (below, finding 5).
- **Per-file times, measured locally** (the suite is one item in the gate's database, so the gate has no per-file
  times): checks off: numbers-builtins 5.0 s, numbers-types 2.2 s, numbers-code 8.4 s, generic-builtins 24.2 s,
  whole.test.ts with the 14 programs 51 s on Wasm, 54 s on native; checks on: 6.4 s, 0.9 s, 13.6 s, 42.8 s, and
  whole.test.ts with the 14 programs on Wasm 195 s (1.4 GB). Every new file is far below 90 s; the whole-program
  selection under TK_CHECKS is the long pole.
- **Narrowed the suite**: checks off the 14 programs on Wasm only (native at the checkpoint), checks on three programs
  (numbers, doubles, trycatch).
- **The planted fault through tier 1** (§4.4): the float64ToInt32 bound `2 ** 31` → `2 ** 32` again, submitted as
  r3128 (`uu: copied 2866 files of tree 937a0ef11dc95286`), reverted as soon as it printed `submitted r3128`. x64:
  `js/numbers/checks-off on uu: 30 passed, expected at least 33; 3 failed, 2 skipped / js/numbers/checks-on on uu: 21
  passed, expected at least 22; 1 failed`; the log shows numbers.js's diff (`2147483647 2147483647` where node prints
  `-2147483648 -2147483648`). Cancelled r3128 before its arm64 job ran.
- **The ladder, before the checkpoint**: `npm run ladder -- ms cookie semver` and `-- fast-deep-equal picomatch acorn`
  on this branch and on a temporary worktree of origin/main: the compiled columns are identical (ms, fast-deep-equal,
  picomatch pass on mid, Wasm and native; cookie, semver and acorn fail the same way on both: `JSON is not defined`, an
  abort, `TypeError: undefined …`: CTK-JS-006/011's library). React is left to ladder/js at the checkpoint.
- `bench.ts check --builds ours,ours-wasm` again after 80b24c0: `26 of 26 cells print node's output`.
- `corpus/numbers.js` joins whole.test.ts's WHOLE list (every engine in `npm test`); the expected counts go up:
  test/apps/js 365/364 → 377/376 (12 tests: 1 + 6 + 4 + numbers.js whole), stress/js-gc 88 → 90.
- design-doc/01 §3.7 records what was added while building (context loads, int32 counters and truncated sums, `%`
  inline, unreachable handlers).

## Step 4: The compiled code of each kernel, before and after (scripts/01-kernel-census.ts)

`scripts/01-kernel-census.ts` compiles each kernel whole (the listings `bench.ts check` leaves in
`tools/bench-js/out/js/`), runs mid's optimizer, and counts per function the calls by callee and the root-stack
(volatile) accesses: static counts, cold paths included. Run on this branch and on a temporary worktree of origin/main
(same listings): `sources/ctk-js-013-census-main.txt` and `sources/ctk-js-013-census-branch.txt`. The hot functions:

| kernel | origin/main (hot function: values, root-stack accesses, calls) | this branch |
|---|---|---|
| fib | `fib#call`: 585 values, 60 root-stack, CallFunction×2, ToNumber×8, NumberSubtract×2, NumberAdd | `fib#direct`: 30 values, 0, calls `fib#direct`×2 only |
| loop | `run#call`: 570, 124, GenericShiftLeft×2, GenericBitwiseXor×3, GenericShiftRight, GenericBitwiseAnd×2, … | `run#direct`: 29, 0, no calls |
| gcd | `gcd#call`: 131, 7, GenericModulus | `gcd#direct`: 27, 0, Float64Mod×1 on the cold path of the inline `i32.rem_u` |
| collatz | `steps#call`: 363, 38, GenericBitwiseAnd, GenericMultiply, GenericShiftRight, GenericIncrement | `steps#direct`: 69, 0, no calls |
| primes | `isPrime#call`: 632, 49, GenericModulus×2, GenericMultiply | `isPrime#direct`: 59, 0, Float64Mod×2 (cold) |
| mandel | `point#call`: 1064, 205, GenericMultiply×6, NumberSubtract, GenericIncrement, … | `point#direct`: 27, 0, no calls (and inlined into run) |
| series | `run#call`: 1929, 394, GenericMultiply×4, GenericDivide×3, … | `run#direct`: 195, 9, GenericAdd×4 and AllocateRawSlow×3 only for the printed results |
| strbuild | `build#call` 840/161, `hash#call` 457/66 | `build#direct` 209/26, `hash#direct` 281/26: the string and property work stays generic |
| numstr | `digits#call` 907/106, `run#call` 1767/348 | `digits#direct` 298/27, `run#direct` 773/140: String(), charCodeAt stay generic |
| closures | `f0#call` 168/14 … `run#call` 870/196 | `f0#direct` 68/0 … `run#direct` 309/62: the closures escape, calls through CallFunction stay |
| trycatch | `check#call` 119/4, `guarded#call` 379/32, `run#call` 1033/186 | `check#direct` 31/0, `guarded#direct` 185/5, `run#direct` 277/33 |
| strsearch | `text#call` 626/111, `run#call` 1542/363 | `text#direct` 146/12, `run#direct` 620/139: indexOf and the strings stay generic |

`origin/main`'s "values" include the inlined NumberAdd/ToString paths of the `+` that was generic; every kernel's
number loop is now free of builtin calls on its hot path except those named (string and property operations).

## Step 5: The after timing on uu (r3182)

`tools/bench-js/uu.sh ctk-js-013-uu-after --rounds 5 --builds node,node-sparkplug,ours,ours-wasm` on HEAD e3ec057 (the
uncommitted changes are documents only), submitted while the checkpoint's arm64 part waited for bling (the coordinator:
a timing request is a measurement, not a verdict). `PASS timing timing/ctk-js-013-uu-after (r3182) … after 4:49`; job
j3183 started with 2 cores of other work on uu (j3180), ended with none; CPU 15 at 3791–3795 MHz; every cell's result
equal to its expected one. Results in `sources/ctk-js-013-uu-after.*`. Run time, median ms:

| kernel | node | ours before | ours after | × | ours-wasm before | ours-wasm after | × |
|---|---:|---:|---:|---:|---:|---:|---:|
| fib | 337 | 1150 | 321 | 3.58 | 1586 | 286 | 5.55 |
| loop | 450 | 3213 | 173 | 18.57 | 6577 | 245 | 26.84 |
| gcd | 543 | 508 | 611 | 0.83 | 653 | 568 | 1.15 |
| collatz | 245 | 1631 | 915 | 1.78 | 1910 | 709 | 2.69 |
| primes | 1005 | 2268 | 1176 | 1.93 | 2406 | 1050 | 2.29 |
| mandel | 17.3 | 432 | 16.7 | 25.87 | 643 | 22.3 | 28.83 |
| series | 24.2 | 485 | 20 | 24.25 | 1162 | 22 | 52.82 |
| strbuild | 89.3 | 1159 | 857 | 1.35 | 1415 | 1076 | 1.32 |
| numstr | 765 | 4043 | 3703 | 1.09 | 4042 | 2852 | 1.42 |
| closures | 41.2 | 387 | 291 | 1.33 | 580 | 364 | 1.59 |
| trycatch | 1754 | 174 | 58.7 | 2.96 | 259 | 57.6 | 4.50 |
| strsearch | 276 | 1344 | 1398 | 0.96 | 1095 | 1117 | 0.98 |

Geometric means: ours / node-sparkplug 1.146 → 0.376, ours / node 4.330 → 1.440 (ours-wasm / node 1.456).

Each change, from the compiled code (step 4's census, and `asm … --whole`):

- **fib, mandel, series, loop, trycatch**: the hot function is a direct entry with no builtin call and no root-stack
  traffic (fib: `fib#direct` calls only itself; mandel: `point#direct` is f64 registers, inlined into run; loop: `run#direct`
  is i32 adds; series: its sums are f64; trycatch: `check#direct` has no call). mandel and series now run at node's
  speed or faster.
- **primes, collatz**: `%` of positive int32s is `div` inline; collatz's `x` is a phi of `x >> 1` (int32) and
  `3 * x + 1` (number), so it is an f64 and each step converts it for `&` and `>>` (5 cvttsd2si/cvtsi2sd in
  `steps#direct`, no calls). Keeping x an int32 needs an overflow check on `3 * x + 1`, i.e. a speculation (§S1).
- **gcd, slower on native (508 → 611 ms), faster on Wasm (653 → 568)**: `a` and `b` are Numbers (`a % b` of two
  Numbers), so `float64_mod`'s inline integer test converts both with the saturating truncation, which the x64 backend
  expands into NaN, low and high branches per operand (about 60 instructions before the `div`, `b` spilled to the
  stack), where origin/main's GenericModulus took its Smi path on tagged values. A range test (`1 <= x < 2^31`)
  followed by a plain truncation would drop most of it; left open (below), since the code was final for the
  checkpoint.
- **strbuild, numstr, closures, strsearch**: the number parts are unboxed, but the loops are string, property and
  closure calls (`StringAdd`, `GetProperty`, `CallFunction`), which this ticket does not touch; strsearch is unchanged
  within noise.

## Step 6: The narrowed checkpoint r3147, its failure, main's #56 merged

- Unlinked the tier-1 suite (`npm run gate -- unlink`: `removed .gate.d/45-numbers.local.ts`). `npm run gate -- plan
  checkpoint --base origin/main` listed 24 items; the suites it says the change reaches: test/apps/js (x64, arm64),
  test/tools/gate, ladder/js, bench-js, stress/js-gc (the others are the tests of workspaces that depend on nothing
  changed here, and no real-world C: no shared compiler code changed).
- `npm run gate -- checkpoint --base origin/main --suites test/apps/js,ladder/js,bench-js,stress/js-gc,test/tools/gate`
  on e3ec057: `submitted r3147: … 217 items`. After 57.7 min (arm64 queued 35 min behind another ticket on bling's 4
  cores): `ledger: 217 required items: 191 passed, 24 known failures (suites that allow them), 2 fail`. Passed:
  test/tools/gate 255, ladder/js (interp 7, mid/wasm/native 3 with 4 known failures each, both architectures), bench-js
  (13 × 6 builds, both), stress/js-gc 90 (12 skipped, both). Failed: test/apps/js on both, `checks-off: 3 failed (378
  passed)`, and `no record with key "checks-on"` because the old one-job runner stops after the first mode fails. The
  three: tjs.test.ts `random arguments: every integer function of the corpus …` (`77 !== 70`), generic.test.ts
  `coverage of the corpus …` (`actual: [ 320, 77, 108 ], expected: [ 294, 70, 98 ]`) and `generic versions in tjs give
  what the ign interpreter gives …` (`108 !== 98`): counts over every corpus program, changed by numbers.js (finding 10).
- Fixed in 56cc89f (77; 320/77/108); `node --conditions=ctk-source --test --test-name-pattern 'random arguments|generic
  versions in tjs give|coverage of the corpus' test/tjs.test.ts test/generic.test.ts`: `pass 3, fail 0` (32 s), and
  the same with `TK_CHECKS=1`: `pass 3, fail 0` (2:24). No compiled code changed, so r3182's timing stands.
- Merged origin/main (c2ead36, #56: per-file workspace tests) as 720ebe1; `npm run -w tools/gate plans:update`
  (`19 cases, 131 families`), plans.test.ts `pass 2`, committed as 194d7ac.
- The per-file runner with a ticket's script, checked locally: a `test:numbers` script in apps/js's package.json,
  `node ../../tools/gate/node-tests.ts --list-items --script test:numbers` listed 5 items, and two run through
  `GATED_ITEMS` passed (`pass 6` in each mode); package.json restored. Written into the playbook's §4.3.

## Step 7: The after timing on bling, the second checkpoint

- bling: `01-bling-bench-detached.sh start . js-013 ctk-js-013-bling-after --rounds 5 --builds
  node,node-sparkplug,ours,ours-wasm` (pid 1565483, tree e3ec057 + documents), started while the checkpoint's arm64
  jobs held bling; it waited (`waiting: load 2.94 …`) and ran once the load fell; `== done 18:02:33 exit 0`; CPU 7 at
  3.9 GHz, governor performance, GPU lock free; every cell's result equal to its expected one. Fetched into
  `sources/ctk-js-013-bling-after.*`. Run time, median ms:

| kernel | node | ours before | ours after | × | ours-wasm before | ours-wasm after | × |
|---|---:|---:|---:|---:|---:|---:|---:|
| fib | 292 | 923 | 189 | 4.88 | 1242 | 216 | 5.75 |
| loop | 294 | 2678 | 87.1 | 30.75 | 5021 | 285 | 17.62 |
| gcd | 370 | 376 | 324 | 1.16 | 460 | 372 | 1.24 |
| collatz | 110 | 914 | 326 | 2.80 | 1266 | 385 | 3.29 |
| primes | 382 | 1518 | 409 | 3.71 | 1512 | 731 | 2.07 |
| mandel | 11.9 | 270 | 9.43 | 28.63 | 409 | 16 | 25.56 |
| series | 7.71 | 275 | 9.43 | 29.16 | 642 | 14.6 | 43.97 |
| strbuild | 49.1 | 536 | 405 | 1.32 | 844 | 627 | 1.35 |
| numstr | 293 | 1887 | 1528 | 1.23 | 2267 | 1754 | 1.29 |
| closures | 23.5 | 201 | 149 | 1.35 | 369 | 260 | 1.42 |
| trycatch | 782 | 91.3 | 23.9 | 3.82 | 166 | 36.1 | 4.60 |
| strsearch | 324 | 654 | 653 | 1.00 | 734 | 726 | 1.01 |

  Geometric means: ours / node-sparkplug 1.470 → 0.376, ours / node 4.715 → 1.197 (ours-wasm / node 1.787).
  gcd is faster on AArch64 (376 → 324) where it was slower on x64: AArch64's `fcvtzs` saturates in one instruction,
  which supports step 5's reading that x64's expansion of the saturating truncation is gcd's cost there.
- Second narrowed checkpoint after the fix and the merge: the plan now also lists every workspace's tests (tools/gate
  changed: plans.json); the suites the change reaches are apps/js's and tools/gate's tests and type-checks, ladder/js,
  bench-js, stress/js-gc. `npm run gate -- checkpoint --base origin/main --suites
  test/apps/js,typecheck/apps/js,test/tools/gate,typecheck/tools/gate,ladder/js,bench-js,stress/js-gc` on 21d…:
  `submitted r3188: … 341 items, expected about 2 h (measured times)` (every item is new evidence after #56).

## Step 8: main's #55 (trace-repl) merged; mandel, collatz and gcd beside V8

- r3188 passed (`PASS checkpoint ctk-js-013/numbers (r3188) on tree 83b598df35544b53 after 13:25: 341 items, 341
  run`; test/apps/js 381 / 380 (1 skipped) on uu and bling, test/tools/gate 266, the type-checks, ladder/js, bench-js
  13 × 6, stress/js-gc 90, both architectures).
- Merged origin/main (82502c2, #55) as 84346d6. One conflict, apps/js/src/whole.ts: main's `Refusal` now carries the
  refused op's `loc` (`refuse(v, why)`), this branch's `wholeFunction` takes the number types; resolved by keeping
  this branch's function and main's `refuse`.
- `stages` (src/stages.ts) recorded `f#call`, which on this branch is the adapter: it now records `f#direct` when a
  function has one (46ab6af). stages.test.ts asserted main's code for point (a `generic_binary` at offset 21, a call of
  `GenericAdd` at 24 that `inline` removes): now `float64_mul` / `f64.mul` at 21, and the inlined-builtin test reads the
  top level's `LdaGlobal` (LoadGlobal inlined, 9 → 54 ops); its share of sited ops is 82% there (prologue ops have no
  instruction), so the bound is 75%. `pass 7` in both modes.
- Captures (scripts/03-trace-capture.sh, compared with scripts/02-trace-compare.js): each program under node 22.23.5
  with V8's tracing flags (no timing), through origin/main's apps/js (82502c2) and through this branch. Per instruction
  with a feedback slot: V8's feedback, TurboFan's typed ops in its last graph, and our mid after the optimizer (ops
  charged to the instruction; the calls among them).

**mandel-900, point** (stage sizes, main → branch: lower 267 → 34, inline 1122 → 38, simplify 1092 → 30, gvn 1064 → 27;
run: gvn 1065 → 93):

| offset | instruction | feedback | TurboFan | main | branch |
|---:|---|---|---|---|---|
| 8 | `TestLessThan r2, [0]` | SignedSmall | Uint32LessThan | 193 ops; ToPrimitive×2, ToNumber×2, StringCompare | 1 op |
| 15 | `Mul r0, [2]` | Number | (merged) | 16 ops; GenericMultiply | 1 op |
| 21 | `Mul r1, [3]` | Number | Float64Mul | 16 ops; GenericMultiply | 1 op |
| 24 | `Add r4, [1]` | Number | Float64Add | 141 ops; ToPrimitive×2, ToNumber×2, NumberAdd, ToString×2, StringAdd | 1 op |
| 30 | `TestLessThanOrEqual r4, [4]` | Number | Float64LessThanOrEqual | 193 ops; … | 1 op |
| 37 | `Mul r0, [7]` | Number | Float64Mul | 16 ops; GenericMultiply | 0 ops (merged with 15) |
| 43 | `Mul r1, [8]` | Number | (merged) | 16 ops; GenericMultiply | 0 ops (merged with 21) |
| 46 | `Sub r4, [6]` | Number | Float64Sub | 69 ops; ToNumber×2, NumberSubtract | 1 op |
| 52 | `Add r4, [5]` | Number | Float64Add×2, CheckedTaggedToFloat64 | 141 ops; … | 1 op |
| 61 | `Mul r4, [10]` | Number | Float64Add (2 * zr as zr + zr) | 16 ops; GenericMultiply | 1 op |
| 67 | `Mul r4, [11]` | Number | Float64Mul | 15 ops; GenericMultiply | 1 op |
| 73 | `Add r4, [9]` | Number | Float64Add×2, CheckedTaggedToFloat64 | 140 ops; … | 1 op |
| 82 | `Inc [12]` | SignedSmall | Int32Add | 15 ops; GenericIncrement | 2 ops |

The colleague's three findings on main: (1) no speculated doubles: **gone**, every arithmetic instruction is one f64
op, from the static types alone (no feedback read); (2) products computed twice: **gone**, `zr * zr` and `zi * zi` at
37 and 43 have no ops left: once the multiplies are pure `f64.mul`, mid's existing gvn merges them with 15 and 21, as
TurboFan's value numbering does; (3) inlining copies whole generic builtins: **gone** for point, nothing is inlined
because nothing is called (point#direct is itself inlined into run). The one difference left from TurboFan in point:
`2 * zr` stays a multiply (TurboFan: `zr + zr`).

**gcd-20000** (the kernel with N = 20000, so that TurboFan optimizes it):

| offset | instruction | feedback | TurboFan | main | branch |
|---:|---|---|---|---|---|
| gcd 1 | `TestEqualStrict a1, [0]` | SignedSmall | CheckedTaggedToTaggedSigned, Int32Constant | 84 ops; StringEqual | 1 op |
| gcd 8 | `Mod a0, [1]` | SignedSmall | CheckedTaggedSignedToInt32×3, CheckedInt32Mod×2 | 8 ops; GenericModulus | 17 ops; Float64Mod (cold) |
| run 17 | `MulSmi.Wide [7919], [4]` | SignedSmall | CheckedInt32Mul | 17 ops; GenericMultiply | 1 op |
| run 23 | `ModSmi.ExtraWide [1000003], [3]` | SignedSmall | CheckedInt32Mod | 17 ops; GenericModulus | 13 ops; Float64Mod (cold) |
| run 60 | `CallUndefinedReceiver2` | MONOMORPHIC | (no typed op) | 37 ops; CallFunction | 9 ops (gcd#direct, inlined) |
| run 68 | `BitwiseOrSmi [0], [1]` | SignedSmall | (no typed op) | 14 ops; GenericBitwiseOr | 20 ops |

Why gcd got slower on uu: `a % b` is the loop's only work. V8 speculates SignedSmall and does an int32 `mod` with a
deopt check. Main calls GenericModulus, whose Smi path is an integer division on the tagged values. This branch knows
only that `a` and `b` are Numbers (a `%` of Numbers is a Number; `a`, `b` start as the call's arguments), so it keeps
them as doubles and its `float64_mod` tests for two positive int32s before the `div` (17 ops: two saturating
truncations, two conversions back, the compares). On x64 each saturating truncation is a NaN, a low and a high branch
around `cvttsd2si` (step 5), and `b` is spilled across them; on AArch64 `fcvtzs` saturates in one instruction, and gcd
is faster there (376 → 324 ms). The fix without a profile is a cheaper test (one range compare and a plain truncation);
the fix with one is V8's: int32 `a` and `b` from SignedSmall feedback, a guard, no conversions.

**collatz-3000, steps**:

| offset | instruction | feedback | TurboFan | main | branch |
|---:|---|---|---|---|---|
| 4 | `TestEqualStrict a0, [0]` | SignedSmall | Word32Equal | 86 ops; StringEqual | 1 op |
| 11 | `BitwiseAndSmi [1], [1]` | SignedSmall | CheckedTaggedSignedToInt32, Word32And×2 | 9 ops; GenericBitwiseAnd | 22 ops |
| 23 | `ShiftRightSmi [1], [3]` | SignedSmall | Word32Sar×2 | 9 ops; GenericShiftRight | 21 ops |
| 30 | `MulSmi [3], [5]` | SignedSmall | CheckedInt32Mul×2 | 9 ops; GenericMultiply | 1 op |
| 33 | `AddSmi [1], [4]` | SignedSmall | CheckedInt32Add×2 | 132 ops; … NumberAdd … | 2 ops |
| 40 | `Inc [6]` | SignedSmall | CheckedInt32Add | 8 ops; GenericIncrement | 2 ops |

Why collatz is still 3–3.7× slower than V8: `x` is a phi of `x >> 1` (int32) and `3 * x + 1` (a Number: it may leave
int32 range), so without a profile it is a double, and `x & 1` and `x >> 1` each convert it to int32 (ToInt32 of a
double: a range test, a truncation, a slow path: 21–22 ops each, no call). V8 speculates `3 * x + 1` stays SignedSmall
(`CheckedInt32Mul`, `CheckedInt32Add`: an overflow deopts), so x is an int32 register and `&`, `>>` are one
instruction each. That is the profile's work (CTK-JS-012 §S1: int32 speculation with an overflow guard), not this
ticket's.

## Playbook findings

(Each rule that did not hold, each budget missed and why, each missing step; the playbook's corrections are in this
branch's `tools/gate/docs/playbook-feature-tests.md`.)

1. **§5's compiled-code command did not exist for whole programs.** `npm run js -w apps/js -- mid bench/mandel.js point
   -O` prints `not compiled: main: … ctx_new is outside the number world`: `mid`, `asm` and `tjs` show CTK-JS-002's
   mixed-mode program, which refuses every kernel with a context. Fixed in this ticket: `--whole` on `mid`, `asm` and
   `tjs`; the playbook's command gains it.
2. **§5's timing through gated works as written** (`tools/bench-js/uu.sh LABEL --rounds 5`, r3052, 6:40 wall for four
   builds); worth saying in the playbook that the results land in `tools/bench-js/out/results/` (ignored by git) and
   belong in the ticket's `sources/`, and that `--builds node,node-sparkplug,ours,ours-wasm` keeps a speed ticket's run
   short (ign and jitless are not what it compares with).
3. **`npm run corpus -w apps/js -- NAME` captured every program**, not NAME: `tools/capture-corpus.ts` ignored its
   arguments. Fixed (a name filter); a capture of one program now takes 3.6 s.
4. **The §4.3 template needs three changes to run as written**: (a) it runs one checks mode; `report: 'node-test'`
   keys a run by its `TK_CHECKS`, so both modes need `bash -c '… ; TK_CHECKS=1 …'`; (b) `CTK_JS_ENGINES` is no
   selector: whole.test.ts had none (this ticket adds `CTK_JS_WHOLE_ENGINES`, `CTK_JS_WHOLE_PROGRAMS`); (c) `jobs`
   only reaches `node --test` through `--test-concurrency` (`CTK_TEST_JOBS: '{jobs}'`), as `npm test`'s suites do.
5. **The tier-1 budget (5 min) was missed on the first run: 6:08.** whole.test.ts runs its programs one after another
   in one file, so a 14-program selection is one long pole, and under `TK_CHECKS` a whole program compiles about three
   times slower (14 programs: 195 s against 51 s on the laptop). Fix: fewer programs with checks on, one engine at tier 1.
   The playbook's template now shows that shape, and §1's table has the cost of a checked whole program.
6. **Per-file times are not in the gate's database for a ticket's suite**: the suite is one item (`items` has one row,
   `js/numbers`, with the job's wall time), so §4.5's measurement is local. Said in §4.3.
7. **Reverting a planted fault right after `submitted`** is safe: the gate copies the worktree (committed or not)
   before it runs. Said in §4.3.
8. **Two pull requests that each pass can still break the recorded plans together** (`tools/gate/test/fixtures/plans.json`):
   #56 recorded them before #50's `.gate.d` sizes landed, the merge had no textual conflict, and main failed
   plans.test.ts. The second to merge regenerates them (`npm run -w tools/gate plans:update`).
9. **A slowdown found only by the after timing** (gcd native, step 5): the compiled-code census counted calls and
   root-stack traffic, not the instructions of an inline expansion. Reading the machine code of each hot loop (`asm
   … --whole`) before the after run would have caught it; the playbook's §5 now says to read `asm`, not only `mid`.
10. **A new corpus program changes counts in test files that are not the ticket's.** r3147's test/apps/js failed three
    tests that count every corpus program's functions (tjs.test.ts `functions` 70 → 77; generic.test.ts's `COVERAGE`
    294/70/98 → 320/77/108). Neither tier 0 nor tier 1 ran them: they are not number tests. The playbook's §4.1 now says
    to grep the workspace's tests for what enumerates the corpus (`PROGRAMS`, `readdirSync('corpus')`) and run those at
    tier 0 when a program is added (32 s here, against the checkpoint's 19 minutes).
