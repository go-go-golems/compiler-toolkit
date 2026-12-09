---
Title: 'Diary: the exn-poll slowdown'
Ticket: CTK-039
Status: active
Topics:
    - backend
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T18:01:21.32585293-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: the exn-poll slowdown

Entries in chronological order.

## 1. The request and the setup (2026-12-08, 18:00)

The request, as the coordinator relayed it, verbatim: "launch a subagent to address the slowdown", and, confirming,
"yes, do both" (the other half, overcommit in the gate's scheduler, is CTK-040's: tools/gate is left alone here).

The brief: PR #35 (CTK-032, Wasm exception handling) slowed the `ours` build (clang's Wasm through apps/wasm's backend)
on uu's reserved CPU: geometric mean 1.038 over 39 workloads against pre-EH main 9f3b7f5 (r1379 against r1454), with
micropython-nothrow 1.53, embench/wikisort 1.34, chibicc 1.19, picojpeg 1.12; clang (the control) 1.009, ctkc 1.006.
The modules throw nothing. The suspected cause: the pending-exception test after every `call_indirect` and every call
that can reach an import is a call into the C runtime. The goal: `ours` back within noise of 9f3b7f5, exception
handling exactly as correct as now. Gates native only (no interpreter, no RV32 emulator).

Done:
- `git fetch origin`; `git worktree add -b ctk-039/exn-poll ../compiler-toolkit-wt/exn-poll origin/main` (7f56903,
  the merge of PR #35); `npm ci`.
- `docmgr ticket create --ticket CTK-039 …`, a design doc and this diary (`docmgr doc add`).
- Read AGENTS.md, tools/gate/README.md and docs/cli.md (timing), tools/bench/README.md, tools/uu/README.md, CTK-032's
  landing diary and apps/wasm/README.md's exception paragraphs.
- The result files of r1379 and r1454 were still on uu (`~/ctk-uu/results/eh-base-9f3b7f5.*`,
  `eh-final-9fb10f8.*`); copied into `results/`. `scripts/01-compare.py` (ratios of medians per build, geometric
  means) reproduces the brief's numbers from them:

```
$ python3 scripts/01-compare.py results/eh-base-9f3b7f5.json results/eh-final-9fb10f8.json --show 0.03
clang: geomean 1.009 over 40 workloads
ctkc: geomean 1.006 over 40 workloads
ours: geomean 1.038 over 39 workloads
    1.534  micropython/micropython-nothrow               880126781.0 1350315107.0   spread 0.01 0.01
    1.343  embench/wikisort                              68964054.0 92611334.0   spread 0.05 0.03
    1.190  chibicc/chibicc                               458890176.0 545894936.0   spread 0.01 0.03
    1.116  embench/picojpeg                              702088111.0 783237013.0   spread 0.01 0.05
    1.078  embench/nbody                                 13052175.0 14068937.0   spread 0.11 0.11
    1.062  embench/huffbench                             467195095.0 496195077.0   spread 0.01 0.05
    1.053  kernel/fib                                    808174820.0 850751487.0   spread 0.12 0.13
    1.043  doom/doom                                     1084259237.0 1131109306.0   spread 0.00 0.00
```

## 2. What PR #35 changed on the `ours` path (reading `git diff 9f3b7f5 7f56903`)

Everything that can cost time in a module that throws nothing, found by reading the diff:

1. **The poll.** `translate.ts`'s `checkCall` follows every `call_indirect`, and every direct call whose callee the
   call-graph walk (`throwingFunctions`) marks, with `br(ref.is_null(exn.pending), call_ok, dispatch|uncaught)`. The
   walk seeds with every import and every function containing a `call_indirect`, so in a WASI program nearly every
   call that reaches I/O or a function pointer is marked. On x86-64 and AArch64, `exn.pending` is
   `rtcall('ctkw_exn_pending')`: `call ctkw_exn_pending@PLT`, which clobbers every caller-saved register (the call's
   own result included, so it moves to a callee-saved register or a spill), reloads the pinned memory size after it,
   and in the runtime reads a `static __thread` of a `-fPIC` shared library.
2. **The `eh` attribute on calls** stops mid's inliner (`inline.ts`: `!v.attrs.eh`). Not on the `ours` path:
   `compileMid` runs legalize, hoist, vectorize, unroll and retdup, never `optimizeMid` (ctk-c's pipeline), so no
   inlining happens to clang's modules. ctk-c's mid is not translated from Wasm, so it has no `eh` calls either.
3. **GC root stores in MicroPython's `ours` build.** tools/bench's program builds now compile the reference through
   `referenceModule` (realworld/run.ts), which applies the manifest's `-fgc-roots=gc_collect` to clang's module after
   translation (`keepGcRoots`). Before, `ours` had no root stores. micropython-nothrow (MPY_NO_COLLECT) gets them too:
   a second candidate for its 1.53.
4. Array entries for every `ref.func` and element-segment target (tail-call targets), the descriptor's tags: code
   size, not time.

Host imports cannot raise: a host function (wasi-host.c, host.c) is a C function with the internal calling convention
and no context; only compiled code makes an exception (`ctkw_exn_new` takes the instance's context and a tag index) and
raises it (`exn.raise`). A host that calls back into Wasm does it through `ctkw_call`, which saves and clears the
pending exception and restores it on return.

## 3. Confirming the cause cheaply: counting polls (laptop, nothing timed)

- Built the selection's `ours` modules on the laptop (`node --conditions=ctk-source --stack-size=4000
  tools/bench/bench.ts build --workloads micropython/micropython-nothrow,embench/wikisort,chibicc/chibicc,embench/picojpeg,embench/huffbench,doom/doom,coremark,zlib/zbench --builds ours --work $SCRATCH/bw`, 1:39).
- `scripts/02-count-polls.ts` (decode, validate, translate; counts calls marked `eh`, `call_indirect`s, `exn.pending`
  values): none of these modules uses exception handling, yet

```
chibicc/chibicc/ours.wasm: 401 functions, 17 imported; tags 0, throws 0, uses EH false; calls 3406 (eh 1704), call_indirect 44, exn.pending 1748
coremark/coremark-2k-performance/ours.wasm: 105 functions, 8 imported; tags 0, throws 0, uses EH false; calls 330 (eh 134), call_indirect 14, exn.pending 148
doom/doom/ours.wasm: 842 functions, 18 imported; tags 0, throws 0, uses EH false; calls 4397 (eh 2875), call_indirect 75, exn.pending 2950
embench/huffbench/ours.wasm: 33 functions, 3 imported; tags 0, throws 0, uses EH false; calls 51 (eh 13), call_indirect 0, exn.pending 13
embench/picojpeg/ours.wasm: 41 functions, 3 imported; tags 0, throws 0, uses EH false; calls 78 (eh 35), call_indirect 49, exn.pending 84
embench/wikisort/ours.wasm: 41 functions, 3 imported; tags 0, throws 0, uses EH false; calls 60 (eh 18), call_indirect 4, exn.pending 22
micropython/micropython-nothrow/ours.wasm: 1602 functions, 23 imported; tags 0, throws 0, uses EH false; calls 6631 (eh 5591), call_indirect 354, exn.pending 5945
zlib/zbench/ours.wasm: 120 functions, 10 imported; tags 0, throws 0, uses EH false; calls 360 (eh 113), call_indirect 28, exn.pending 141
```

- The kernels: zero polls in all thirteen (`02-count-polls.ts` on `bk/base/*.wasm`), and their generated `.s` differs
  between 9f3b7f5 and 7f56903 only in the descriptor's data (ABI version 1 → 3, the C-exports bit, the tags fields):
  their code is byte-identical, so their deltas in r1379/r1454 (fib 1.05, matmul 1.04) are noise.
- Polls executed: `scripts/03-count-pending.c`, an `LD_PRELOAD` interposer of `ctkw_exn_pending` that counts and
  returns NULL (correct only for programs that never throw). First attempt printed nothing: the runner captures the
  programs' stderr; the second version appends to `$COUNT_PENDING_OUT`. One untimed `bench.ts check` run:

```
268 polls: ctkc-wasi …/coremark-2k-performance/ours.so coremark-2k-performance
5 polls: ctkc-wasi …/embench/huffbench/ours.so huffbench
16573391 polls: ctkc-wasi …/embench/picojpeg/ours.so picojpeg
7203610 polls: ctkc-wasi …/embench/wikisort/ours.so wikisort
148 polls: ctkc-wasi …/zlib/zbench/ours.so zbench 8192 5
18243561 polls: ctkc-wasi --env SOURCE_DATE_EPOCH=0 …/chibicc/chibicc/ours.so chibicc -cc1 -Isys
101887829 polls: ctkc-wasi …/micropython/micropython-nothrow/ours.so micropython-nothrow perfbenc…
check: 16 of 16 cells equal clang's results (8 workloads × 2 builds)
```

  (doom wrote no line: it may end with `_exit`; not pursued, its regression is 1.04.)
- Time lost (r1454 − r1379 medians) per poll: micropython-nothrow 470.2 ms / 101.9 M = 4.61 ns, chibicc 4.77 ns,
  picojpeg 4.90 ns, wikisort 3.28 ns. One cause, the same cost per poll in four unrelated programs.
- Also seen in the r1454 file: `micropython/micropython` (real setjmp) on `ours` fails with `trap: wasm trap:
  unreachable`; on 9f3b7f5 it failed `malformed section id`. Not this ticket's; recorded in the design doc.

## 4. The experiment: polls removed, timed (r1538, r1543, r1545)

Three timing requests on the same narrow selection, submitted back to back (`--detach`, distinct labels so none
supersedes another): `--workloads micropython/micropython-nothrow,embench/wikisort,chibicc/chibicc,embench/picojpeg,embench/huffbench,coremark,zlib/zbench --builds clang,ours --rounds 5`.

- r1538 `ctk039-x-base`: 9f3b7f5, from a worktree of my own (`git worktree add --detach ../compiler-toolkit-wt/exn-poll-base 9f3b7f5`, `npm ci`).
  (A first `npm run gate -- plan timing --label …` answered `gate: unknown argument --label`: `plan` takes no label.)
- r1543 `ctk039-x-main`: 7f56903 as is.
- r1545 `ctk039-x-nopoll`: 7f56903 with an uncommitted change to translate.ts: no `eh` call and no poll in a module
  for which `usesExceptionHandling` is false (`scratchpad/nopoll-experiment.diff`), reverted after the upload.
  `02-count-polls.ts` on wikisort and micropython-nothrow with it: `eh 0`, `exn.pending 0`.

## 5. The design (design-doc/01)

Written before the code. In short: the embedder states, at compile time, that the module's imports cannot throw
(`importsThrow: false`); the translation then polls only where the module's own throws can reach, and a
`call_indirect` only if the module throws or a function reference can enter from outside; the descriptor records the
statement (features bit 2, ABI 4) and `ctkw_instantiate` refuses any import that is not a host function. The default
is unchanged. The inline load (PR #35's first proposal) is not done: at even 0.5 ns a poll it would leave about 6 % on
micropython-nothrow, it needs static TLS in two backends, and no timed workload throws.

## 6. The implementation

- packages/mid: `ModuleMeta.importsThrow`.
- apps/wasm: `TranslateOptions { unwind, importsThrow }` replaces `translate`'s and `compile`'s positional `unwind`
  (callers: compile.ts's roundTrip, rv32/compile.ts, rv32/engine.ts); `throwingFunctions` seeds imports only when they
  may throw, `call_indirect`s only when an indirect call may (`referencesEnter`, or a throw of the module's own);
  `WasmCompileOptions` (the backend's options and `importsThrow`) for `compileWasm` and `compileToSo`.
- packages/backend: `EmitOptions.importsThrow` from the meta; descriptor `features` bit 2; `ABI_VERSION` 4.
- runtime.h/.c: `CTKW_ABI_VERSION` 4, `CTKW_F_*` names for the feature bits, the link check.
- apps/c: `compileNative` compiles a binary with `importsThrow: false`; `nativeModule`'s GC-roots path too.
  tools/bench/kernels.ts: the kernels as well (their driver links no imports).
- apps/wasm/README.md: a paragraph on imports that cannot throw.
- Tests: `apps/wasm/test/imports-throw.test.ts`, 4 tests (polls with and without the statement; six ways a function
  reference can enter, each keeping the `call_indirect` test; a module that throws keeps its throw's tests and its
  exception still unwinds through a direct and an indirect call on the interpreter and natively; the runtime refuses a
  compiled module's function and links a host's). All four passed on the first run. Mutation check: with
  `referencesEnter` returning false the second test fails (`AssertionError [ERR_ASSERTION]: an exported table`).
- Type-checks of packages/mid, packages/backend, apps/wasm, apps/c, tools/bench: clean.

## 7. The experiment's numbers (r1538, r1543, r1545)

All three PASS (3.5, 7.4 and 11.0 minutes including the wait; about 2.5 minutes of timed run each, CPU 15 at
3797 MHz, other reserved CPUs at most 0.5 % busy). Results copied from `~/ctk-uu/results/ctk039-x-*` into `results/`.

```
$ python3 scripts/01-compare.py results/ctk039-x-base.json results/ctk039-x-main.json --show 0
clang: geomean 1.002 over 7 workloads   (0.995 … 1.008)
ours: geomean 1.176 over 7 workloads
    1.673  micropython/micropython-nothrow               878041120.0 1468924113.0   spread 0.01 0.01
    1.342  embench/wikisort                              67109467.0 90040732.0   spread 0.02 0.02
    1.204  chibicc/chibicc                               453088472.0 545674472.0   spread 0.01 0.03
    1.117  embench/picojpeg                              697967894.0 779833481.0   spread 0.01 0.00
    1.052  embench/huffbench                             465826549.0 489933196.0   spread 0.01 0.01
    1.008  zlib/zbench                                   1914306509.0 1929285167.0   spread 0.01 0.02
    0.974  coremark/coremark-2k-performance              4539427221.0 4422118759.0   spread 0.01 0.01
$ python3 scripts/01-compare.py results/ctk039-x-base.json results/ctk039-x-nopoll.json --show 0
clang: geomean 1.004 over 7 workloads   (chibicc 1.020, the rest 0.998 … 1.006)
ours: geomean 1.025 over 7 workloads
    1.113  micropython/micropython-nothrow               878041120.0 977559227.0   spread 0.01 0.01
    1.031  embench/wikisort                              67109467.0 69218917.0   spread 0.02 0.06
    1.020  chibicc/chibicc                               453088472.0 462161388.0   spread 0.01 0.01
    1.007  coremark/coremark-2k-performance              4539427221.0 4572016306.0   spread 0.01 0.01
    1.004  embench/picojpeg                              697967894.0 700635874.0   spread 0.01 0.03
    1.002  embench/huffbench                             465826549.0 466762706.0   spread 0.01 0.01
    1.000  zlib/zbench                                   1914306509.0 1913800649.0   spread 0.01 0.01
```

The polls were the cause of everything but 11 % on micropython-nothrow. Main's micropython-nothrow (1.67) is worse
than r1454's (1.53): `git log 9fb10f8..7f56903` shows b9110ee, which compiles tools/bench's `ours` programs through
`referenceModule`, so `ours` MicroPython got the manifest's `-fgc-roots=gc_collect` root stores. b9110ee's message:
without them the collector of `micropython/micropython` on `ours` freed live objects (r1454's trap, entry 3).

apps/wasm's `npm test` on the branch (both modes): `tests 278, pass 278, fail 0` twice.

## 8. micropython-nothrow's root stores (a design change, written into the design doc first)

- MPY_NO_COLLECT (`apps/c/realworld/micropython/port/main.c`): `gc_auto_collect_enabled = 0`, "no collection unless
  the program asks"; micropython-nothrow's runs are `hello.py` and the perfbench (manifest), and
  `grep gc.collect` finds nothing in `bench/perfbench.py` or upstream's `tests/perf_bench`. Its root stores keep
  nothing alive.
- Design doc: §6 with the table above, the summary's second paragraph, two more alternatives (keep the stores; drop
  them from tools/bench only), §7 corrected (r1454's `micropython/micropython` trap is the missing root stores, fixed
  by b9110ee).
- The manifest: `-fgc-roots=gc_collect` moved from the project to `micropython` and `micropython-gcstress` (the file
  round-trips through `json.dumps(indent=1)` byte for byte, so it was edited that way); the note on micropython-nothrow
  says why. `flags()` per program afterwards: `micropython ["-fgc-roots=gc_collect"]`, `micropython-gcstress
  ["-fgc-roots=gc_collect"]`, `micropython-nothrow []`. apps/c/docs/testing.md's MicroPython paragraph updated.
- apps/c `test/gcroots.test.ts`: 8 pass.
- Untimed laptop check of the branch (`bench.ts check`, the selection plus `micropython/micropython`, with the poll
  counter preloaded): `check: 16 of 16 cells equal clang's results`; `ours.s` of micropython-nothrow, wikisort and
  chibicc has 0 calls to `ctkw_exn_pending`. `micropython/micropython` (real setjmp: it throws) keeps 5797 polls in its
  `.s` and executed 305,032,994 in one run; a second check run without the counter: `clang: 1846.5 ms`,
  `ours: 6315.2 ms` (laptop, one run: not a timing, but a pointer to where the next cost is).

## 9. Commits

- a9f96c6 CTK-039: no pending-exception test where no exception can be pending
- 6232b43 CTK-039: micropython-nothrow without GC root stores: it never collects

## 10. The gate's `test` event (r1595)

The brief's `npm run gate -- affected` does not exist in this tree's gate (its events: test, checkpoint, pr,
integrate, timing, sweep, campaign); AGENTS.md's agent event while working is `test --base`. The plan
(`npm run gate -- plan test --base 7f56903`): 11 demands, the package tests of mid, backend, apps/c, apps/wasm (x64,
arm64), tools/bench, the workbench's type-check, spec/native and bench on both hosts.

```
PASS  test ctk-039/exn-poll (r1595) on tree 2d43017eb1a4c9f4 after 6:41: 803 items, 803 run, 0 shared, 0 already proven
pass  test/packages/mid @x64               uu        checks-off 63, checks-on 63
pass  test/packages/backend @x64           uu        checks-off 12, checks-on 12
pass  test/apps/c @x64                     uu        checks-off 223 (1 skipped), checks-on 223 (1 skipped)
pass  test/apps/wasm @x64                  uu        checks-off 276 (2 skipped), checks-on 276 (2 skipped)
pass  test/apps/wasm @arm64                bling     checks-off 278, checks-on 278
pass  test/tools/bench @x64                uu        checks-off 4
pass  typecheck/apps/workbench @x64        uu        ok 1
pass  spec/native @x64                     uu        v1 18830 (430 skipped), v2 52811 (1112 skipped), eh 205 (9 skipped)
pass  spec/native @arm64                   bling     v1 18830 (430 skipped), v2 52811 (1112 skipped), eh 205 (9 skipped)
pass  bench @x64                           uu        clang 13, … ours 13, … ctkc-rt 13
pass  bench @arm64                         bling     clang 13, … ours 13, … ctkc-rt 13
```

(I started a second `wait r1595` beside the submitting client by mistake; both returned the same verdict.)

Then f311346: the `TranslateOptions` comment says who checks the statement (the native runtime; the interpreter,
whose host functions can throw, takes the embedder's word). Comment only.

## 11. The `pr` gate (r1607) and the full timings

`npm run gate -- pr --base 7f56903 --detach` on 57ed1bf (tree 289c6c148605abbd):

```
PASS  pr ctk-039/exn-poll (r1607) on tree 289c6c148605abbd after 19:13: 5989 items, 5979 run, 0 shared, 10 already proven
pass  spec/native @x64            v1 18830 (430 skipped), v2 52811 (1112 skipped), eh 205 (9 skipped)
pass  spec/native @arm64          v1 18830 (430 skipped), v2 52811 (1112 skipped), eh 205 (9 skipped)
pass  spec/native-checked @x64    … eh 205 (9 skipped)        (and @arm64 the same)
pass  corpus/c-testsuite/native @x64       native 219 (1 known failures)
pass  corpus/torture/native @x64           native 1518 (126 known failures)
pass  libc-test/native @x64                native 120
pass  realworld/lua/native @x64            lua/native 8, lua/ref 35
pass  realworld/micropython/native @x64    micropython/native 387 (4 known failures), micropython/ref 386 (5 known failures)
pass  realworld/xz/native @x64             xz/native 20, xz/ref 20
… (every realworld and realworld-rt project, bench on both hosts, every package test in both modes: pass)
ledger: 5979 required items: 5834 passed, 145 known failures (suites that allow them); 10 recommended or diagnostic
```

The counts are CTK-032's (its r1421: 5,989 items, 145 known failures; Lua ref 35, xz ref 20, MicroPython ref 386).
I ran a second `wait` beside one already running twice by mistake and stopped the extra one each time; one wait
timed out at its own `timeout 580` (exit 124) and was started again.

The full timings, submitted back to back with `--detach -- --workloads kernels,programs --builds clang,ours,ctkc
--rounds 5` (r1379's configuration: 40 workloads): r1661 `ctk039-full-base-9f3b7f5` (worktree exn-poll-base),
r1663 `ctk039-full-branch-57ed1bf` (this worktree), r1665 `ctk039-full-main-7f56903` (a worktree of main,
exn-poll-main). (A first loop over them in zsh failed: `cd: no such file or directory: …/exn-poll-base
ctk039-full-base-9f3b7f5`; zsh does not split `$spec`; run again under `bash -c`.) The branch's upload had one
untracked file, `scripts/05-table.py` (ttmp, inert), so its tree is 003c0219330d70da, not the `pr` gate's 289c6c14;
the code is the same.

## 12. The full timings shortened (the user's decision, 2026-12-08)

The coordinator relayed the user's request: cancel r1665 (main) and resubmit r1663 (the branch) with `--builds
clang,ours`, leaving r1661 (the base, measuring then) as it is. The reason given: the runs share uu's one timing CPU,
one after another; main's slowdown was measured already (r1454; this ticket's narrow r1543); the slowdown concerns only
`ours`, and clang is the control for uu's drift, so ctkc is not needed in the branch run.

- `npm run gate -- cancel r1665` (from exn-poll-main) and `cancel r1663` (from this worktree): `status` then showed
  `CANCELLED after 33.6 min … (r1663)`, `CANCELLED after 33.5 min … (r1665)`, both `0 items run, 1 not run
  (cancelled)`; r1661 ACTIVE.
- Resubmitted: `npm run gate -- timing --label ctk039-full-branch-57ed1bf-co --detach -- --workloads kernels,programs
  --builds clang,ours --rounds 5` → `submitted r1672` (tree 5ff33e21337e593b, HEAD c8cef7d: the code of 57ed1bf, only
  ticket files since).
- Consequence: ctkc's micropython-nothrow without root stores (6232b43) is not timed; the PR says so.

## 13. Base against branch (r1661, r1672)

`npm run gate -- wait r1661 r1672`: r1661 `FAIL … after 56:07` (its timed run, 1831 s, exited 1) and r1672 `PASS …
after 64:35` (1158 s; it waited for r1661). r1661's one failed cell is the one r1379 had:
`('micropython/micropython', 'ours', 'malformed section id')` (9f3b7f5 cannot decode a tag section); r1672 has all 80
cells. Both on CPU 15 at 3797 MHz, other reserved CPUs at most 0.2 % busy. Files copied into `results/`.

```
$ python3 scripts/01-compare.py results/ctk039-full-base-9f3b7f5.json results/ctk039-full-branch-57ed1bf-co.json --builds clang,ours --show 0.025
clang: geomean 0.998 over 40 workloads
    1.059  zstd/zbench                                   554973795.0 587932513.0   spread 0.00 0.01
    0.950  embench/nbody                                 13574582.0 12892817.0   spread 0.10 0.05
ours: geomean 0.998 over 39 workloads
    1.056  embench/nettle-sha256                         480566256.0 507715542.0   spread 0.02 0.00
    0.975  embench/wikisort                              70535881.0 68772309.0   spread 0.03 0.05
    0.953  embench/nbody                                 13821073.0 13166289.0   spread 0.09 0.03
```

The workloads CTK-032 slowed, branch/base (clang's beside), and r1454/r1379 for comparison:

| workload | ours branch/base | clang branch/base | ours r1454/r1379 | clang r1454/r1379 |
|---|---:|---:|---:|---:|
| micropython-nothrow | 0.988 | 0.993 | 1.534 | 1.012 |
| wikisort | 0.975 | 0.984 | 1.343 | 1.033 |
| chibicc | 1.013 | 1.001 | 1.190 | 1.003 |
| picojpeg | 0.996 | 0.995 | 1.116 | 1.004 |
| huffbench | 1.003 | 1.003 | 1.062 | 1.003 |
| doom | 0.998 | 1.000 | 1.043 | 1.001 |

nettle-sha256 (1.056 on `ours`, 0.997 on clang; 1.005 in r1454/r1379): built on the laptop in both trees (`bench.ts
build --workloads embench/nettle-sha256,embench/wikisort,chibicc/chibicc --builds ours`), the text between
`__ctkw_text_start` and `__ctkw_text_end` of its `ours.s` has the same md5 (8063fab20c41) on 9f3b7f5 and the branch:
the same code, so noise. wikisort's and chibicc's text differ only by array entries (`__ctkw_a<N>`, CTK-032's entries
for functions in tables, after the bodies); their function bodies hash the same on both trees (bbc3fe02377e,
61d124e87040). These programs compile, function for function, to what they compiled to before CTK-032.

`micropython/micropython` (real setjmp, the one workload that throws; no number on 9f3b7f5): `ours` 6350 ms against
clang's 1972 ms on the branch, 3.22×.

## 14. The pull request

`gh pr create --base main --head ctk-039/exn-poll …`: https://github.com/go-go-golems/compiler-toolkit/pull/38 (not
merged). Its body: what changed and why, the gate lines (r1607, r1595), the speed table (r1661 against r1672, with
r1454/r1379 beside), and what is left.
