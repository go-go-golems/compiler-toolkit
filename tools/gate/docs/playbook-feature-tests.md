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
4. **Compile once.** A test file compiles a program once and shares it between its tests. Nothing compiles the same
   program twice for two questions that one compile answers.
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
  finds it).

### 4.2 Tier 0: the inner loop

- Property tests take a seed (`CTK_JS_RTQ_SEED`, as `test/rtq-builtins.test.ts` does) and print it on failure, so a
  failure reproduces.
- Run one file, and within it the tests that matter:

  ```sh
  cd apps/js
  node --conditions=ctk-source --test --test-name-pattern 'GenericAdd' test/generic-builtins.test.ts
  TK_CHECKS=1 node --conditions=ctk-source --test --test-name-pattern 'GenericAdd' test/generic-builtins.test.ts
  ```

- Whole programs on one engine: `npm run js -w apps/js -- run corpus/NAME.listing --whole --engine wasm --check`.
  When a test file has no way to select engines or programs, add one, as the stress suite's `CTK_JS_GC_ENGINES` does;
  the tier-1 suite uses it too.

### 4.3 Tier 1: a suite of the ticket's own

A ticket that runs only its own part of a large workspace declares a suite for it in its folder, links it, and runs it
through the gate. Main's configuration does not change (config API §11; user guide §9.2):

```ts
// ttmp/YYYY/MM/DD/CTK-JS-NNN--…/gate/45-numbers.ts, linked as .gate.d/45-numbers.local.ts
// (an example: the test files and CTK_JS_ENGINES are the ticket's own)
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NODE, at } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'js/numbers-fast',
    what: "CTK-JS-NNN's tier 1: the number builtins against node, and the number kernels whole on Wasm",
    cwd: 'apps/js',
    argv: [...NODE, '--test', 'test/numbers.test.ts', 'test/whole-numbers.test.ts'],
    report: 'node-test',
    env: { CTK_JS_ENGINES: 'wasm' },
    arch: ['x64', 'arm64'],
    jobs: 2,
    minutes: 2,
    timeout: 10,
    workspaces: ['apps/js'],
    inputs: { own: ['package.json', 'src/**', 'runtime/**', 'test/**', 'corpus/**', 'bench/**'], tools: ['node'] },
    expect: { 'checks-off': at(40) },
    tiers: ALL,
  });
  g.join('test', { suites: ['js/numbers-fast'], when: 'reached', strength: 'required', why: 'CTK-JS-NNN tier 1' });
};
```

```sh
npm run gate -- link ttmp/YYYY/MM/DD/CTK-JS-NNN--…        # every command's config: line now lists the .local file
npm run gate -- plan test --base <start> --suites js/numbers-fast,test/tools/gate
npm run gate -- test --base <start> --suites js/numbers-fast
```

- Keep its inputs narrow: what the tests read, nothing else, so that evidence carries over between iterations.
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
allocations and guards in a kernel's optimized mid (`npm run js -w apps/js -- mid bench/mandel.js point -O`; `asm` for the machine code), which costs seconds. Feature tickets
report coverage (the ladder, functions compiled) and do not time.

## 6. Change log

- 2026-12-09: first version, from the apps/js tickets CTK-JS-001 to CTK-JS-011 and the gate's per-ticket suites.
  Ticket CTK-JS-013 applies it first and corrects what does not hold.
