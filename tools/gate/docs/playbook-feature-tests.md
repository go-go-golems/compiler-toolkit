# Playbook: tests and test load for a feature ticket

This playbook says how to build the tests of a new feature and how to run them so that an agent spends its time on the
feature, not on waiting for tests. It is written from the JavaScript engine's tickets (apps/js, CTK-JS-NNN), where
the test load grew to about 20 minutes per architecture per run, and it applies to any workspace. It is a working
document: when a ticket finds a rule that does not hold or a step that is missing, the ticket changes this file in the
same pull request, and the change log at the end says what changed and why.

The gate's mechanics (suites, events, evidence, per-ticket configuration) are in the [user guide](user-guide.md) and
the [configuration API](config-api.md); this playbook only says how to use them for feature work.

## 1. Where test time goes

Every rule below follows from where the time goes. In apps/js on 2026-12-09 (CTK-JS-004's diary, step 10):

| cost | measured |
|---|---|
| lowering one corpus program with the runtime (`compileWhole`) | 1–2 s |
| per engine: copying the program, mid's optimizer, Wasm emission | 0.4 s + 2.3 s + 1.5 s |
| running it | 3–8 s per engine |
| whole.test.ts: every corpus program x 3 engines (mid, Wasm, native), once per checks mode | about 6 min a mode, 2.7 GB |
| generic.test.ts under `TK_CHECKS` | 334 s |
| one whole program compiled under `TK_CHECKS` (CTK-JS-013, laptop) | about 14 s, against about 4 s with checks off |
| `npm test` in apps/js (both modes, 4 workers) | about 20 min on uu, 25 on the laptop |

Three things multiply: the number of programs, the engines each runs on, and the checks modes. A test that compiles
a whole program costs ten seconds or more; a test that calls one runtime builtin costs milliseconds. Most of a
feature's correctness can be shown at the cheap level.

## 2. Principles

1. **Test each property once, at the cheapest level that can show it.** A number fast path is a property of a runtime
   builtin: test the builtin against the host (node) on thousands of random and boundary inputs, without compiling a
   whole program. Whole programs prove that the parts fit together; a few per feature are enough.
2. **The engines are tested by their own suites.** mid's interpreter, the Wasm emitter and the native backends have
   the toolkit's suites (spec, the C corpora). A front end shows that its lowering is right on one engine while it
   works, and on every engine at a checkpoint.
3. **Checks mode where it checks something.** `TK_CHECKS` validates the IR and the compiler's invariants. Those do not
   depend on the engine that runs the result: with checks on, compile and verify everything, run on one engine.
4. **Compile once, run once.** A test file compiles a program once and shares it between its tests. Nothing compiles
   the same program twice for two questions that one compile answers. A property every corpus program must have,
   which costs one run, goes into the loop that already runs each program, not into a new file that runs the corpus
   again (CTK-JS-014: its profile check went into interp.test.ts's loop, +5 s).
5. **No long poles.** A test file takes at most about 90 seconds on uu. A longer one is split (by program group, by
   area), so that a run's wall time is its total work divided by the free cores, not its slowest file.
6. **Each suite owns one question.** The workspace's tests: is the output right. The stress suite: is the collector
   right. The ladder: how much of the real packages runs. The benchmark check: are the timed builds right. A program
   that answers one question is not run again to answer it a second time.
7. **The gate runs the broad tests; the laptop runs the narrow ones.** A full `npm test` of a large workspace never
   runs locally: the gate runs it in parallel on uu and bling.

## 3. Tiers

| tier | when | what | budget |
|---|---|---|---|
| **0, inner loop** (local) | every edit | the property tests of what changed, and two or three whole programs that use it, on one engine; by file and `--test-name-pattern` | 1 min |
| **1, `test`** (gate) | a coherent step, a few times a day | the ticket's own suite (§4.3) and what the change reaches, narrowed with `--suites` | 5 min wall |
| **2, `checkpoint`** (gate, narrowed) | once per milestone or pull request | every suite the plan says the change reaches, with main's configuration, on x86-64 and AArch64 | 15 min wall |
| **timing** | a speed ticket: once before the first change, once after the last | the benchmark protocol (`tools/bench-js`, `tools/bench/uu.sh`), never on the laptop | — |

The budgets are targets. A tier that runs over its budget is a finding: record it in the diary and fix it (split a
file, move a test down a tier, narrow an input) before it costs every later run.

## 4. The procedure for a feature ticket

### 4.1 Before the first line of code

- Write down, in the ticket's design doc, the properties the feature must have, and for each the cheapest level that
  shows it: a runtime builtin against the host, one function on every engine, a whole program, a real package.
- Decide which whole programs prove the integration: usually existing corpus programs, plus one new corpus program per
  feature area. Corpus programs of apps/js are captured only under node 22.23.5 (`npm run corpus -w apps/js -- NAME`
  finds it, and captures only the programs named). A new corpus program also changes the counts of the tests that
  enumerate the corpus (apps/js: tjs.test.ts's integer functions, test/generic.ts's `COVERAGE` and `COVERAGE_SHARES`): find them
  (`grep -ln "PROGRAMS\|corpus" test/*.ts`) and run them at tier 0, or the checkpoint finds them (CTK-JS-013's r3147).
- A regression case goes into a corpus program only after it fails there without the fix (`git stash push` the
  fix, run it with checks on, pop): CTK-JS-007's symbol-key case aborted in a sloppy program and printed the right
  output in a strict one (symbols.js), whose runtime build differs.
- Cases that need no new function (top-level code and loops only) can extend an existing corpus program without
  changing the counts above: a function literal is a new function, a loop at the top level is not (CTK-JS-007's
  inline-cache cases in shapes.js).
- A speed ticket also names the compiled-code properties (no call or allocation in a loop, a direct call) and reads
  them from the optimized mid in a test, without running anything (CTK-JS-013's `test/numbers-code.test.ts`: seconds).

### 4.2 Tier 0: the inner loop

- Property tests take a seed (`CTK_JS_RTQ_SEED`, as `test/rtq-builtins.test.ts` does) and print it on failure, so a
  failure reproduces.
- Run one file, and within it the tests that matter:

  ```sh
  cd apps/js
  node --conditions=ctk-source --test --test-name-pattern 'GenericAdd' test/generic-builtins.test.ts
  TK_CHECKS=1 node --conditions=ctk-source --test --test-name-pattern 'GenericAdd' test/generic-builtins.test.ts
  ```

- Whole programs on one engine: `npm run js -w apps/js -- run corpus/NAME.listing --whole --engine wasm --check`
  (add `--gc-interval 1 --verify-heap` for the collector's stress mode). The whole-program files (`whole-mid-k`,
  `whole-wasm-k`, `whole-native-k.test.ts`, each a share of the programs on one engine, and `whole-other.test.ts`;
  test/whole-helpers.ts) take
  `CTK_JS_WHOLE_ENGINES` (`mid,wasm,native`) and `CTK_JS_WHOLE_PROGRAMS` (`numbers,doubles,…`); narrowed,
  whole-other.test.ts skips its two tests about the other programs. Run them as a glob,
  `'test/whole-*.test.ts'`: a selected program runs in whichever share holds it. The stress suite takes
  `CTK_JS_GC_ENGINES` and `CTK_JS_GC_PROGRAMS`: it compiles every selected
  program at load, so the engine selector alone leaves the whole corpus's compile as a fixed cost (CTK-JS-014);
  `CTK_JS_GC_PROGRAMS=numbers` stresses one program (about a minute). When a test file has no way to select engines
  or programs, add one; the tier-1 suite uses it too.
- The compiled code of a whole program: `npm run js -w apps/js -- tjs|mid|asm FILE [FUNCTION] --whole [-O]` (`mid`
  without `--whole` shows CTK-JS-002's mixed-mode module, which refuses most programs). A benchmark kernel needs its
  `const N = …;` line: `tools/bench-js/out/js/<kernel>-<n>.listing`, which `bench.ts check` leaves, works as it is.

### 4.3 Tier 1: a suite of the ticket's own

A ticket that runs only its own part of a large workspace declares a suite for it in its folder, links it, and runs it
through the gate. Main's configuration does not change (config API §11; user guide §9.2):

```ts
// ttmp/YYYY/MM/DD/CTK-JS-NNN--…/gate/45-numbers.ts, linked as .gate.d/45-numbers.local.ts
// (CTK-JS-013's, abridged: the test files and the programs are the ticket's own)
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const FILES = ['test/numbers-builtins.test.ts', 'test/numbers-types.test.ts', 'test/numbers-code.test.ts', 'test/whole-*.test.ts'];
const run = `${NODE.join(' ')} --test --test-concurrency=$CTK_TEST_JOBS ${FILES.join(' ')}`;

export default (g: GateConfig) => {
  g.suite({
    name: 'js/numbers',
    what: "CTK-JS-NNN's tier 1: the number builtins against node, and the number programs whole on Wasm",
    cwd: 'apps/js',
    // both checks modes: the node-test report keys each `node --test` run by its TK_CHECKS; fewer whole programs with
    // checks on, where each costs several times as much
    argv: ['bash', '-c', `CTK_JS_WHOLE_PROGRAMS=numbers,doubles,mixed ${run}; r=$?; TK_CHECKS=1 CTK_JS_WHOLE_PROGRAMS=numbers ${run} || exit 1; exit $r`],
    report: 'node-test',
    // jobs reaches node --test only through --test-concurrency
    env: { CTK_JS_WHOLE_ENGINES: 'wasm', CTK_TEST_JOBS: '{jobs}' },
    arch: ['x64', 'arm64'],
    jobs: 4,
    // a new suite has no measured time: the laptop's time for its files, times the two checks modes (CTK-JS-014's
    // first run, without it, took 9:05 against the 5-minute budget)
    minutes: 4,
    timeout: 15,
    workspaces: ['apps/js'],
    // a suite whose tests capture programs or kernels against node also needs `fetch: ['node-22.23.5']` and
    // `bench/**` among its inputs (CTK-JS-014)
    inputs: { own: ['package.json', 'src/**', 'runtime/**', 'test/**', 'corpus/**'], tools: NATIVE_TOOLS },
    expect: { 'checks-off': at(14), 'checks-on': at(12) },
    tiers: ALL,
  });
  g.join('test', { suites: ['js/numbers'], when: 'reached', strength: 'required', why: 'CTK-JS-NNN tier 1' });
};
```

```sh
npm run gate -- link ttmp/YYYY/MM/DD/CTK-JS-NNN--…        # every command's config: line now lists the .local file
npm run gate -- config                                  # "… 45-numbers.local.ts -> …: 1 suite, 1 join"
npm run gate -- plan test --base origin/main --suites js/numbers
npm run gate -- test --base origin/main --suites js/numbers
```

Since CTK-JS-010 the workspace suites run per file and checks mode through `tools/gate/node-tests.ts`, which reads
what to run from a package.json script. A ticket's suite can do the same: a script of the ticket's own in the
workspace's package.json (removed at §4.6), of the form the runner reads, `[VAR=value …] node <flags> --test <files>`
per checks mode joined by `&&`:

```json
"test:numbers": "CTK_JS_WHOLE_ENGINES=wasm CTK_JS_WHOLE_PROGRAMS=numbers,doubles node --conditions=ctk-source --test test/numbers-types.test.ts 'test/whole-*.test.ts' && TK_CHECKS=1 CTK_JS_WHOLE_ENGINES=wasm CTK_JS_WHOLE_PROGRAMS=numbers node --conditions=ctk-source --test test/numbers-types.test.ts 'test/whole-*.test.ts'"
```

and the suite as `test/<ws>`'s in `.gate.d/10-suites-packages.ts`: `argv: ['node', '../../tools/gate/node-tests.ts',
'--jobs', '{jobs}', '--script', 'test:numbers']`, `list:` the same with `--list-items`, `report: 'records'`, `batch:
1`, `upTo: 16`, and `tools/gate/node-tests.ts` and `tools/gate/reporter.ts` among its `inputs.paths`. Each file in each
mode is then an item with its own time in the gate's database, and the files run at once; the `bash -c` form above
stays one item. (CTK-JS-013 checked the script form locally, `node ../../tools/gate/node-tests.ts --list-items --script
test:numbers` and a run of two items through `GATED_ITEMS`; its own tier 1 ran before the runner existed.)

- Keep its inputs narrow: what the tests read, nothing else, so that evidence carries over between iterations.
- In the `bash -c` form the suite is one item per architecture: the gate's database keeps its wall time, not each
  file's (§4.5 measures files locally); the script form gives each file its time.
- A whole-program test file runs its programs one after another: its time is the sum of its programs', and under
  `TK_CHECKS` a whole program costs about three times as much. Size the tier-1 selection from that, or the file is the
  run's long pole (CTK-JS-013's first run, 14 programs in both modes: 6:08 wall against a 5-minute budget).
- The gate uploads the worktree as it is, committed or not, and copies it before it runs: a planted fault (§4.4) can
  be reverted as soon as the request prints `submitted`.
- `--suites` keeps the rest of the `test` plan out; the plan names the workspace tests it leaves out, and that is
  intended at tier 1.

### 4.4 One planted fault

Once per ticket, break the feature on purpose (a wrong constant in the fast path, a skipped case) and see the tier-0
and tier-1 tests fail. Record the command and the failure in the diary, then revert. This shows the cheap tests are
not empty, which is what allows running the expensive ones rarely.

### 4.5 What a new test costs

Every new test file states its measured time in the diary. One over about 90 seconds on uu is split, or its sweep
moves to a corpus program, to the stress suite, or to the checkpoint.

### 4.6 Tier 2: the checkpoint

- Unlink the ticket's suite (`npm run gate -- unlink`), or, when main should keep it, move its script into `.gate.d/`
  as a regular numbered file in the same pull request. `pr` refuses `.local` files, and the final verdict runs on
  main's configuration.
- Then: `npm run gate -- plan checkpoint --base origin/main`, and `npm run gate -- checkpoint --base origin/main
  --suites <every suite the plan says the change reaches>` (AGENTS.md: a pull request that reaches no shared compiler
  code gets a narrowed checkpoint, not `pr`).
- Before it: merge main, and when `.gate.d/` changed on either side run `npm run -w tools/gate plans:update` and commit
  `tools/gate/test/fixtures/plans.json` (two pull requests that each pass can break the recorded plans together).
- One checkpoint per milestone. If it fails, fix with tiers 0 and 1, then run it once more.
- Check GitHub Actions on the pushed head (`gh run list --branch <branch>`): it runs every workspace's tests on node 24
  on a runner of about 7 GB, which catches memory and node-version problems the gate's hosts do not.

### 4.7 Rules for the gate

- **One request outstanding per branch.** Batch fixes; do not resubmit while a request of yours runs unless it failed:
  a new request supersedes the running one, and its work is lost.
- **No gate-configuration edits while your checkpoint runs.** A changed suite definition is a new job, and its evidence
  starts over.
- **Native engines only**, unless the user asks for the interpreter or the RV32 emulator.
- **Long jobs on uu or bling run detached**; wait for a request with `npm run gate -- wait ID` in the background.

## 5. Timing

Timing is not a test tier. A speed ticket measures once before its first change (the baseline, on the tree it starts
from) and once after its last, with the benchmark protocol, through a `timing` request on uu's reserved CPU and on
bling for AArch64. Between the two, the effect of a change is read without timing, from the compiled code: the calls,
allocations and guards in a kernel's optimized mid (`npm run js -w apps/js -- mid ../../tools/bench-js/out/js/mandel-2.listing
point --whole -O`, the path relative to apps/js, where npm runs it; `asm … point#direct --whole` for the machine code), which
costs seconds. There is no `perf` on the laptop or on uu (`perf_event_paranoid` is 4 on both): to find where a kernel's time goes,
write micro-programs of one operation each in a loop (a field load, a method call, a literal, `new`, `{}`), compile each
once to a shared object and run it natively three times (CTK-JS-007's scratch `time.ts`: `compileWhole`,
`compileNative`, the WASI host), with and without the change and the profile; a run costs seconds after its compile.
Read the machine code of each kernel's hot loop once before the after run: counting calls in mid misses
an inline expansion that costs more than the call it replaced (CTK-JS-013's gcd: a saturating truncation expanded into
branches on x64). `tools/bench-js/uu.sh LABEL --rounds 5 --builds node,node-sparkplug,ours,ours-wasm` is a speed ticket's
run on uu (about 7 minutes; ign and node-jitless are not what it compares with); its results come back to
`tools/bench-js/out/results/`, which git ignores: copy them into the ticket's `sources/`. bling has no gated timing:
CTK-JS-008's `scripts/01-bling-bench-detached.sh start . NAME LABEL …`, then `fetch LABEL <ticket>/sources`. Feature tickets
report coverage (the ladder, functions compiled) and do not time.

## 6. Change log

- 2026-12-09: first version, from the apps/js tickets CTK-JS-001 to CTK-JS-011 and the gate's per-ticket suites.
  Ticket CTK-JS-013 applies it first and corrects what does not hold.
- 2026-12-09, CTK-JS-013 (the first ticket to apply it): the tier-1 template ran one checks mode and named an
  environment variable no test read; it now runs both modes in one `bash -c`, passes `--test-concurrency`, and selects
  programs with whole.test.ts's `CTK_JS_WHOLE_ENGINES`/`CTK_JS_WHOLE_PROGRAMS` (new). §1 has the cost of a whole program
  under `TK_CHECKS`, and §4.3 how to size a tier-1 selection from it (the first run took 6:08 against 5 minutes; 4:57
  once narrowed). §4.2 and §5: `tjs|mid|asm … --whole` for whole programs (the old command refused them),
  `npm run corpus -- NAME` (it ignored the name), the timing commands on uu and bling and where their results land.
  §4.3: a ticket's suite is one item in the gate's database, so per-file times are measured locally; a planted fault
  can be reverted once the request prints `submitted`.
- 2026-12-09, from CTK-JS-014's application (folded in by CTK-JS-013): "compile once" extends to "run once" (§2 rule
  4); the stress suite's program selector `CTK_JS_GC_PROGRAMS` (§4.2); a new ticket suite's `minutes` from the
  laptop's time, and `fetch`/`bench/**` for suites that capture against node (§4.3).
- 2026-12-09, CTK-JS-013 after CTK-JS-010 (#56): §4.3's script form for the per-file runner; two pull requests that each
  pass can break `tools/gate/test/fixtures/plans.json` together (the second to merge runs `npm run -w tools/gate
  plans:update`); §4.1: a new corpus program changes the counts of the tests that enumerate the corpus; §5: read each
  hot loop's machine code before the after run.
- 2026-12-10, CTK-JS-011 (at the user's direction after r3213, whose apps/js job ended on one core): apps/js's long
  files are split so the per-file runner spreads them: whole.test.ts into whole-mid-k, whole-wasm-k, whole-native-k
  (shares per engine balanced by cost; a test per program and engine) and whole-other; interp.test.ts's corpus loops
  into interp-ign-1 … 4 and interp-wasm-1 … 4; generic.test.ts into thirteen files by
  corpus share (the cost is per program, not per engine); the coverage count into three shares with their own
  expected counts. §4.1 and §4.2 name the new files.
- 2026-12-10, CTK-JS-007: §4.1, a regression case fails before its fix in the corpus program it goes into, and cases
  without new functions extend a corpus program without changing its counts; §5, no `perf` on the laptop or uu, so
  micro-programs compiled once and run natively find where a kernel's time goes.
