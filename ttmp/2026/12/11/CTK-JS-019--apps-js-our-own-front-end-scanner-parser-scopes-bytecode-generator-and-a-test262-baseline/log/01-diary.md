---
Title: Diary
Ticket: CTK-JS-019
Status: active
Topics:
    - compiler
    - javascript
    - front-end
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T19:27:38.887066515-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-11 - Entry Title

<!-- Log entry content -->

## 2026-12-11 - Entry Title

<!-- Previous log entry -->

## 2026-12-11 — the request

The user, 2026-12-11, asked what comes next "in the big scheme of things to getting to run full javascript through our
compiler … (so, not just optimizing, but real JS input)", and after the coordinator's answer (apps/js has no front end of
its own; step 12 of CTK-038's roadmap), said, verbatim:

> then create CTK-jS_019 and implement, and make sure to tell the workers not to overtest and instead move swiftly with
> targeted tests (using the gate runner scripting capabilities to the best of your abilities, and assessing midcourse
> how well the testing is going or if it's slowing us down).

The coordinator's brief: the front end (source → scopes → ign's bytecode, every function, constants exact), checked by
node's output on ign and a compiled engine (bytecode equality a diagnostic only), a test262 baseline (pinned fetch,
items per test file, ign and native, counts per directory, reported not gated except it must not fall), the CLI from
source without node; design first; phases committed and pushed; targeted tests on the laptop, a ticket gate script, one
narrowed checkpoint (x86-64) at the end; PR, vault report.

Worktree `compiler-toolkit-wt/js-019`, branch `ctk-js-019/front-end` from origin/main c028429.

## Step 1 — reading, the ticket, the design

Read AGENTS.md, apps/js/README.md, the CTK-038 handoff (step 12; the guide's §"inexact constants" and the note that
step 12 can move earlier), CTK-JS-001's design (§4.1 acorn, §5 exceptions in ign, §6 the mapped-arguments rule), the
gate user guide ch. 8 and config-api §1.1, §3, §8.5. Read the code the front end must feed: `program.ts` (the `Program`
and `BytecodeFunction` structures), `decode.ts`, `verify.ts`, `translate.ts` (which bytecodes ign supports: no
generators, classes, super, new.target, GetTemplateObject, CreateMappedArguments), `runtime.ts` (closures, contexts),
`whole.ts` (context sizes: `2 + slots`), `speculate.ts` (`knownCallee` needs immutable context loads).

Captured V8's own bytecode for reference shapes (for-of with iterator close, for-in, destructuring, spread, `arguments`)
with `npm run -s js -- bytecode /tmp/…/forof.js <fn>`: e.g. `args` is `CreateMappedArguments` — a bytecode ign does
not translate, so sloppy `arguments` never ran through the listing path.

`npm install` in the worktree (esbuild's postinstall is held by allow-scripts; esbuild is used by the ladder's bundling
and worked in earlier tickets as is).

`docmgr ticket create --ticket CTK-JS-019 …`, a design doc and this diary. Design doc 01 written: acorn as parser (D1),
V8 12.4 bytecode as output (D2), scopes and generator of our own after V8's (D4, D5), per-function refusals for what
ign cannot run (D6), CLI default to our front end with `--v8` (D9), test262 plan (§5), phases (§6).

## Step 2 — the front end: assembler, scopes, generator (phases 1–4 in one pass)

Wrote `apps/js/src/front/`:
- `assembler.ts`: instructions with label operands, the constant pool (strings and numbers shared), feedback slots,
  closure cells, switch tables, the handler table, positions; the layout iterates until no jump needs a wider scale
  (`Wide`/`ExtraWide`), then encodes, `decodeAll`s and `verifyFunction`s the result like an imported function.
  Runtime ids from node 22.23.5's own encodings in the corpus listings (ThrowIteratorResultNotAnObject 0xce,
  DefineAccessorPropertyUnchecked 0xfc, HaveSameMap 0x1dd, the intrinsics 0x0e/0x0f) and one capture for
  ThrowPatternAssignmentNonCoercible (`68 d1 00 f9 01 CallRuntime [ThrowPatternAssignmentNonCoercible], r0-r0` → 0xd1).
- `scopes.ts`: declarations (var/function hoisting, lexical, Annex B.3.3), resolution, capture → context slots,
  hole checks, `assigned` for immutable loads.
- `generate.ts`: the generator (design D5). `source.ts` now exports `shapeOf`, `boilerplateOf`, `isProto` so both
  front ends build boilerplates by the same (V8's) rules.
- The CLI: `.js` through our front end by default, `--v8` for the capture; `stages` keeps V8's unless `--ours`.

First runs: `npm run -s js -- run corpus/{sum,fib,gcd}.js --check` → `same output as node` for all three.

`tools/front-check.ts` (corpus × {ign, native}, records for the gate, `--jobs`). First full ign run: 25 of 54. Two
bugs explained almost all of it:
- `args()` returned "the last argument is a spread" for an empty list (`spreadAt === list.length - 1` with both -1):
  every call without arguments became a CallWithSpread (`TypeError: args[(args.length - 1)] is not iterable`), and an
  empty Construct list became register NaN (`DecodeError: register operand NaN`). One-line fix.
- the harness: program output went to the real stdout (the host runtime's console); captured by swapping
  `process.stdout.write`, as the CLI does; and compared after a UTF-8 round trip (node wrote a lone surrogate as U+FFFD).
Then: `maps.js` uses `%HaveSameMap` (natives syntax): when the text does not parse, `%Name(` becomes a call of
`ᐅName` (one UTF-16 unit for one, positions kept), compiled to CallRuntime. `[...x]` alone is V8's
CreateArrayFromIterable (its error message, "x is not iterable", is what iterators.js prints).

Result: **corpus through our front end: ign 54/54, native 53/54** (2:57 for both columns with `--jobs 6`; the native
failure is conversions.js, `BigInt is not defined`: the compiled runtime has no BigInt; the listing path does not run
it compiled either, it is not in whole-helpers' WHOLE).

The ladder: `ladder.ts` gained the columns `front` (ign) and `front-native` (`runFront`); ticket script
`scripts/01-front-ladder.ts` runs only the front-end column on cached bundles. **All seven rungs (ms, fast-deep-equal,
cookie, semver, picomatch, acorn, React's renderToString) print node's output on ign through our front end**, 7.7 s.

## Step 3 — test262: fetch and runner

Pinned test262 at 380d42b73e4b (2026-11-30, older than a week). GitHub's codeload archive of that commit stalled
at 5.8 MB after two minutes (`curl … codeload.github.com/tc39/test262/tar.gz/380d42b…`), so the fetch is a shallow,
sparse git fetch of the commit (`--depth 1 --filter=blob:none`, `harness/ test/language/ LICENSE`), 51–55 s, pinned
additionally by a SHA-256 over the files (`<path> <sha256>` lines, sorted): 77e4030c…, 24180 files, 24115 tests.
(An aside that cost a minute: `pkill -f "curl … t.tgz"` matched its own shell and killed the command — the memory's
"no self-matching" note.)

`tools/test262.ts`: items `ign/<path>` and `native/<path>` (18229 per engine after module/async/fixtures),
frontmatter (includes, flags, negative), worker processes with time limits, native batches per directory (failing
batches split in halves; a run that stops reruns the rest). First run on two directories: workers died with
`TypeError: msg.paths is not iterable` — a test had replaced `Array.prototype[Symbol.iterator]` in the worker
(ign runs on the host's own objects). Fix: the worker snapshots the host's built-ins (index loops only) and ends
after any test that changed them. Node itself adds `Symbol(undici.globalDispatcher.1)` to the global object lazily:
ignored. Refused functions now carry why (`Program.refused`, the stub's name `g (not compiled: a generator
function …)`).

`language/expressions/addition` + `language/statements/for-of` on ign: 651/796 in 13 s; failures: 103 generator
functions refused, 9 classes, 8 direct eval, 6 BigInt, 15 Test262Error and 3 TypeError (real bugs, next).

### Testing cost, phases 1–3 (midcourse note)

All on the laptop, nothing sent to the gate yet. Waiting on tests: corpus ign ~3 s per run (several runs), corpus
native 3 min once (in the background while writing the ladder columns), ladder front column 8 s, test262 subsets
13–16 s; one slow run of 3 min that turned out to be the pollution guard restarting a worker after every test (killed
and fixed). Total wall time waiting: about 6 minutes of roughly 90 minutes of work. What caught real bugs: the corpus
on ign (the spread bug, in one run, 29 failures with one cause), maps.js (natives syntax), iterators.js
(CreateArrayFromIterable). Noise: the harness's own output capture and UTF-8 comparison. The corpus native column
caught nothing ign had not (one expected failure); it stays in the gate suite but not in the laptop loop.

## Step 4 — the full test262 run on ign, and what it found

Commit fd82bd6 (ladder columns, test262 runner), then merged origin/main (CTK-JS-018 and CTK-044 had landed): 1ef25ba.

Full `language/` on ign, `--jobs 7`: **9,629 of 18,229 in 186 s**. Workers crashed now and then with node's own
`TypeError: Cannot assign to read only property '1' of object '[object Array]'` (in `async_hooks`: a test froze
`Array.prototype` or similar, node's internals then failed); the parent respawns and requeues, the run completed.
Reasons, counted: refused class 5,518, generator 1,400, direct eval 553, with 258, BigInt 167, import()/import.meta
134, tagged template 42, mapped arguments 31, super 25, new.target 11; real failures: uncaught Test262Error 252,
TypeError 43, String 34, ReferenceError 32, stack overflow 30 (`tco-*` tests: ign recurses on the host stack).

The real ones, grouped by directory, were mostly five bugs of ours:
- `__proto__-permitted-dup.js` and `accessor-name-*` (41): ign's `DefineAccessorPropertyUnchecked` defined the other
  half of a pair as undefined (a `set` after its `get` erased the getter). Fixed in `ir.ts`: null leaves the other
  half alone, unless the property is still a boilerplate's placeholder (otherwise corpus/inspect.js printed
  `[Getter/Setter]` for a getter alone: the one corpus regression, caught by the 3-second corpus run).
- `dstr/array-elem-*-thrw-close*`, `array-rest-*` (~30): ECMAScript evaluates a destructuring target's reference
  (`[o[f()]] = it`) before stepping the iterator; we evaluated it after. `prepare(target)` now evaluates the
  reference first and returns the store.
- `compound-assignment S11.13.2_A7*`, `postfix-increment S11.3.1_A6*`, `logical-assignment *-lhs-before-rhs` (~60):
  the base must be checked (TypeError for null) before the key is converted, and the key converted once
  (`ToName`) for both the read and the write.
- `statements/return S12.9_A1_*` (11): `return` at the top of a script; our parse options allow it (for the corpus's
  driver programs), test262 compiles with `{ script: true }`.
- `statements/using` (16): acorn parses `using` declarations; refused now.
Left: per-function strictness (`function-code/10.4.3-1-*gs`, 34 "uncaught String": D7, revised), indirect eval's
global declarations (ign runs eval on the host, which does not see ign's globals), `arguments` objects' details
(caller/callee on unmapped arguments: node's own strict arguments object), tail calls.

After the fixes, the six directories involved: 1,403 → (assignment etc. 857/1,059) — the full rerun is the baseline.

### Testing cost, step 4

Full ign run 3:06 in the background while reading failures; subsets of 1–6 directories 13–36 s each, four of them.
The corpus ign run (3 s) after each fix. Unit tests (`test/front.test.ts`, 2 s): the assembler's Wide layout, scope
allocation, refusals, exact constants, and one semantics program (per-iteration bindings, finally under
break/continue/return, iterator closing, destructuring, accessors, TDZ) checked against node on ign and once,
by hand, compiled whole on native (same output). test262 is by far the most productive check per minute: five real
bugs in under ten minutes of runs, none of which the corpus or the ladder had shown.

## Step 5 — the baseline, the real programs, the ladder on native, the gate

**test262, the first full run on both engines, abandoned.** `tools/test262.ts --jobs 7` (every test on both
engines): ign done in 196 s, then native crawled: 392 tests actually compiled in 57 CPU-minutes, workers at 3–4 GB.
Two causes: a whole compile carries the runtime and takes 20–35 s whatever the program, and a grouping bug (tests
directly in a directory were grouped by their own path: one compile each). All ~9,600 tests that pass on ign would
have been hours of CPU per run. Killed (the ign half kept), and changed: native batches by kind
(`language/expressions`, …) and strictness, and native runs **a sample, every 8th test by path**
(`--native-every 1`: all); 2,279 native items.

**The baseline** (test262 380d42b73e4b, `sources/test262-baseline-380d42b73e4b.json`), `--jobs 7` on the laptop,
10:07 wall (ign 170 s, native 435 s), 54 CPU-minutes:
- **ign: 9,688 of 18,229 (53.1%)**; asi, keywords, punctuators, reserved and future-reserved words, import 100%,
  block-scope 99%, types 92%, literals 91%, expressions 54.0%, statements 46.7%, eval-code 13.6%.
- **native (sample): 1,163 of 2,279 (51.0%)**: of the sampled tests that pass on ign, all but ~27 pass natively:
  `eval is not defined` (the compiled runtime has no eval), 7 aborts ("a feature this build does not support yet"),
  2 `bit_constant has no mid value` (a compile failure in the lowering), 4 Test262Errors.
- Out of reach, counted on ign: classes 5,517, generators 1,400, direct eval 553, with 258, BigInt 167, import.meta
  84 and import() 53, tagged templates 42, `using` 37, mapped arguments 31, super 25, new.target 11, delete of a
  global name 11, `__proto__` in literals 9, async functions 6 (most async tests are skipped as `flags: [async]`).

**The real programs** (phase 6): tools/bench-js gained the build `ours-front` (compiled from the source by our front
end, natively). `bench.ts check --workloads programs --builds ours-front --jobs 3`: **11 of 11 print node's output**
(startup, richards, deltablue, navier-stokes, splay, crypto, acorn-parse, react-ssr, semver-many, picomatch-many,
cookie-many), 2:29. Compiles 13–77 s each (react-ssr 77 s, acorn-parse 70 s).

**The ladder on native through the front end:** `scripts/01-front-ladder.ts --native`: **7 of 7 on ign and 7 of 7
compiled whole on native** (3:11 for the four large rungs, 27 s for the three small ones).

**The gate.** The ticket's script is now `.gate.d/46-js-front-end.ts` (unlinked; `gate/README.md` says where it
went). `front/js` expects ign 56, native 55 (the corpus grew by CTK-JS-018's closureis.js and retype.js, both pass
on both engines); `test262/js` expects ign 9,688 and native 1,163; ladder/js expects `front` and `front-native` 7;
bench-js-programs expects `ours-front` 11. A finding: a `g.join('test', …)` does not carry into `checkpoint`
(`plan checkpoint` did not list the suites); the script joins both events.

### Testing cost, step 5

The abandoned native run cost ~25 minutes of wall time before I looked at what it was doing; the lesson is to look at
throughput (records per minute, ms per record) after the first minutes of any long run rather than waiting on it.
The sample keeps native's share of a gate run to ~7 laptop-minutes at 7 jobs. Real programs 2.5 min, ladder native
3.5 min, both once. Nothing in this step found a bug: the front end's output was already right for every real
program; the cost bought the baseline numbers and confidence for the gate's expectations.

## Step 6 — the PR, and the first checkpoint (r4306)

PR #78 opened (https://github.com/go-go-golems/compiler-toolkit/pull/78). Narrowed checkpoint, x86-64 only, the
suites the change reaches among the JS ones (the full checkpoint plan listed every workspace because the shared
`.gate.d/10-suites-packages.ts` changed, only for the ladder's expectations):

    npm run gate -- checkpoint --base origin/main --arch x64 --suites test/apps/js,typecheck/apps/js,test/tools/bench-js,typecheck/tools/bench-js,test/tools/gate,typecheck/tools/gate,ladder/js,bench-js,stress/js-gc,bench-js-programs,front/js,test262/js --detach
    submitted r4306: checkpoint ctk-js-019/front-end: 650 items, expected about 30 min

Three failures, each fixed in its own commit, resubmitted after r4306's verdict (no resubmits mid-request):
- `test/tools/bench-js`: `bench-js.test.ts` lists the default builds; `ours-front` added (7658abb).
- `test/tools/gate`: 29 items `read outside its inputs: apps/js/tools/test262-pin.ts`: the configuration now reads
  the pin; added to `GATE_READS` in `.gate.d/lib.ts` (7658abb).
- `test262/js`: `fetch js-test262 failed on uu`: `error: RPC failed; curl 92 HTTP/2 stream 0 was not closed
  cleanly: CANCEL (err 8)` … `fatal: early EOF`. GitHub again (as with codeload). The fetch and the checkout are now
  retried up to five times; a fetch into an empty directory on the laptop took 2:00 this time (55 s before).
Also: test262/js could not list its items at submission (`--list-items` needs the data, which the fetch makes on the
host), so it runs whole, as one item; its records still carry every test.

## Step 7 — the final checkpoint (r4321)

r4306's verdict: 650 required items, 618 passed, 1 known failure (front/js conversions/native, allowed), 30 failed
(test/tools/bench-js 1, test/tools/gate 29: the two configuration slips), 1 error (test262/js: the fetch). Everything
else passed on x86-64: test/apps/js (180 items, 33 min on a loaded uu), ladder/js with its front columns,
bench-js-programs with ours-front, stress/js-gc, bench-js, front/js, the type-checks. Resubmitted on the fixed head as
r4321, the same narrowed checkpoint. The coordinator relayed the user's "again, minimal testing, let's move forward":
r4321 is the last verification round; nothing else is run.

### Testing cost, overall

Laptop: corpus runs (seconds each), test262 subsets and three full runs (one abandoned), the real programs once, the
ladder on native once: about 1 h 10 min of waiting across the ticket, roughly a third of it the abandoned unsampled
native run. Gate: r4306 (~45 min wall, 650 items) and r4321. What paid: the corpus on ign (fast, caught the bugs that
broke everything) and test262 on ign (five real bugs). What did not: native runs, which found nothing ign had not,
and waiting on a slow run without checking its throughput.

## Step 8 — the verdict

r4321 (tree 203855b): 650 required items, 646 passed, 1 known failure, 3 failed: test/tools/gate's `plan.test.ts`
("#27 inline-a64: checkpoint": my `g.join('checkpoint', …)` pushed a checkpoint past half of a pr) and `plans.test.ts`
(the recorded plans, 66 differences: the new suites), and test262/js (`read outside its inputs:
apps/js/tools/test262-pin.ts`, and the module then missing in the enforced tree). Everything else passed: test/apps/js
(checks-on 578, checks-off 685), ladder/js (front 7, front-native 7), bench-js (ours-front 17), bench-js-programs
(ours-front 11), stress/js-gc 126, front/js (ign 56, native 55).

Fixed in 1ad765f: the checkpoint join dropped (the suites join `test`; a narrowed checkpoint names them), the pin in
test262/js's inputs, `npm run -w tools/gate plans:update`. Resubmitted only the two suites whose inputs changed. A
first try, `--suites test/tools/gate,test262/js`, left test262/js out (no longer in checkpoint's plan); `--also
test262/js` adds it by name:

    npm run gate -- checkpoint --base origin/main --arch x64 --suites test/tools/gate --also test262/js --detach
    PASS  checkpoint ctk-js-019/front-end (r4494) on tree 8aca46648a0fcaa1 after 18:58: 20537 items
    pass  test/tools/gate @x64   uu   checks-off 279 (5 skipped)
    pass  test262/js @x64        uu   ign 9688 (8541 known failures), native 1163 (1116 known failures)

test262 on uu gives the laptop's counts exactly (9,688 and 1,163), in 19 minutes with 4 workers under the gate's
read tracing.

## Step 9 — the design report, and the steps made traceable

The coordinator relayed two requests from the user: a full design report in the ticket, and every script and
important intermediate file saved in the ticket. The design doc (`design-doc/01-…`) now has §10–§16 beside the
original design (what was built with file references, D10–D12, results, the test262 baseline per area and by failure
category, the gate, the testing cost, open questions); key files related with `docmgr doc relate`.

What I had run as inline commands is now in `scripts/`:
- `01-front-ladder.ts`: the ladder's front columns alone (steps 2, 5).
- `02-front-corpus.sh`: the corpus through the front end, ign or native or items (steps 2, 4).
- `03-test262-baseline.sh`: fetch and run test262 with records and summary (steps 3–5).
- `04-test262-failures.mjs`: the failure queries I ran by hand (reasons, real failures by directory, native-only).
  Run on the saved baseline records it gives 10,851 of 20,508 (9,688 + 1,163) and, natively, **1,163 of the 1,186
  sampled tests that pass on ign** (23 failures: 7 aborts, 5 `eval`, 3 typed arrays missing, 4 Test262Error, 2
  `bit_constant`, 2 regexp `u` flag); step 5's "about 27" was an estimate from the summary.
- `05-front-programs.sh`: the real programs with `ours-front` (step 5).
- `06-front-example.sh`: the report's worked example (`sources/example-sum.js`).
- `07-gate-checkpoint.sh`: the two narrowed checkpoint forms (steps 6–8).

Intermediate files, copied from the session's scratch directory:
- `sources/`: `test262-baseline-380d42b73e4b.json`
  (its summary), `gate-r4306.txt`, `gate-r4321.txt`, `gate-r4494.txt` (the verdicts as `gate wait` printed them),
  `front-programs-ours-front.log` (11 of 11), `example-sum.js`.
- `various/`: `test262-baseline-run.log`, the first full ign run (`test262-first-ign-run*.{log,json}`, 9,629
  before step 4's fixes), `test262-unsampled-native-run-abandoned.log`, `ladder-front-native-large-rungs.log` (the
  last lines of the native ladder run: the small rungs' lines are in this diary, step 5), `semantics-probe-native.out`.
Not kept: the one-off Python edits of the sources (their result is the commits), and the scratch files of other
agents in the same scratch directory.

## Step 10 — no raw per-test files in the repository

The user: "big files that don't relaly have to be committed, no real need". Removed again before the PR:
`sources/test262-baseline-records.jsonl.gz` and `various/test262-first-ign-run-records.jsonl.gz` (one record per
test, 3.7 MB and 3.3 MB uncompressed). What stays is the summary: `sources/test262-baseline-380d42b73e4b.json`
(pass counts per directory and the failure reasons, counted), the design doc's §12 tables, and the run's log.
**To regenerate the records:** `scripts/03-test262-baseline.sh OUT_DIR` writes `OUT_DIR/records.jsonl` (10 minutes
at 7 jobs; the gate's test262/js job writes the same records as `results.jsonl`), and
`node scripts/04-test262-failures.mjs OUT_DIR/records.jsonl native` gives step 9's counts again (1,163 of 1,186).

## Step 11 — wrapping up after the laptop's reboot: the verdict, and corrections to what I had written

The coordinator asked for the paperwork only, with no local builds or test runs. **r4494 passed** (step 8,
`sources/gate-r4494.txt`): a narrowed checkpoint, because the change reaches no shared compiler code; it reran the two
suites r4321 had failed. `git diff --stat 6aba456 1ad765f -- . ':!ttmp'` lists only `.gate.d/46-js-front-end.ts` and
`tools/gate/test/fixtures/plans.json`, and `1ad765f..HEAD` nothing outside `ttmp/`, so r4321's passes hold for the head.
Neither request ran AArch64.

Rereading the report against the code and the records, these were wrong or missing, and are corrected in the design doc,
PR #78 and the vault report:
- **The test262 totals needed splitting.** Parse-negative tests pass when acorn rejects the text, and the native column
  records them as passed without compiling them. From r4494's records on uu (`scripts/08-test262-what-passes.py`):

      ign     parse-negative    4272 of   4272  100.0%
      ign     runs              5416 of  13957  38.8%
      native  parse-negative     531 of    531  100.0%
      native  runs               632 of   1748  36.2%

  So step 9's "1,163 of the 1,186" natively is 632 of 655 for the tests that were really compiled (the same 23 fail).
- The real programs and the native ladder had not "passed with all five bugs": they first ran after the fixes.
- "392 tests in 57 CPU-minutes" (step 5) is the sum of the workers' wall times, on a loaded machine, and partly the
  grouping bug.
- codeload stalled once on record, not twice. Failures by `features` were never recorded. The reason given for V8's
  shorter `sum` was a guess. Not every gate failure was a configuration slip: r4306 also had a cut-off GitHub transfer.
- `scripts/02`, `03`, `05`, `06`, `07` were written after the fact from the commands I had typed inline. They were
  syntax-checked (`bash -n`), not run in that form. `01`, `04` and `08` were run.
