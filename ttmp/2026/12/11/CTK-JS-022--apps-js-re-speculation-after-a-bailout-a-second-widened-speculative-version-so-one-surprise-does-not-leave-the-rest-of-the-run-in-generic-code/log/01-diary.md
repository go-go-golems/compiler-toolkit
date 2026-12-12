---
Title: Diary
Ticket: CTK-JS-022
Status: active
Topics:
    - compiler
    - js
    - speculation
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T21:23:10.066316564-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The diary of CTK-JS-022, oldest step first. Each step records the request, the commands with their real output, what
failed, and the commits.

## Step 1: The request, the worktree, the V8 trace of props and the bailout census

The ticket asks for re-speculation after a bailout: apps/js compiles ahead of time, and a failed guard sends the rest
of the invocation to the function's generic region, which for props's one long invocation of `run` is 88 % of the
timed run. Before choosing a design I measured what V8 does on props at the bench size, and which of our workloads
bail out at their timed size, and where.

V8 deoptimizes `run` twice for `overflow` and reoptimizes it by OSR each time; its last version computes the
accumulator chain in float64. Our census (all kernels, then the programs) found the same cliff in gcd, a different
kind (one bailout per invocation of a short function, thousands of times) in deltablue and navier-stokes, and
one-off bailouts at the end of most kernels.

### Prompt Context

**User prompt (verbatim):** The coordinator asked: "Should I open the allocation-regression ticket and the
re-speculation ticket next?" The user said "yes". The standing rules, from the user's earlier messages: "don't
overtest / test just barely enough / set up gate setup up front (and make it part of the design doc)"; "commit at
appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"; "make sure to
tell the workers not to overtest and instead move swiftly with targeted tests (using the gate runner scripting
capabilities to the best of your abilities, and assessing midcourse how well the testing is going or if it's slowing
us down)"; "we can break any backwards compatibility that would make the design more elegant / streamlined /
composable / consistent". Mid-task, the coordinator relayed: the user said "again, minimal testing, let's move
forward."

**Assistant interpretation:** Design and build re-speculation for apps/js (CTK-JS-022): measure the bailouts, compare
with V8, recommend one of the designs (a)–(d), build it with just enough testing, one narrowed native checkpoint, one
uu timing request, one PR, a vault report.

**Inferred user intent:** props (and any workload like it) should not lose most of its run to generic code after one
surprise; the fix should be a clean part of the speculation machinery, not a props special case.

### What I did

- Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/respeculate`, branch `ctk-js-022/respeculate`
  from origin/main `08bafb2` (the laptop's main checkout was behind origin), `npm install`.
- `docmgr ticket create --ticket CTK-JS-022 …`, the design doc and this diary.
- Read AGENTS.md, the gate user guide ch. 1 and 8, CTK-JS-018's Q3, §4.6, §5.3 and Track 2's step 7 (props's
  overflow), and whole.ts's speculative and generic regions, the bailout states, narrow.ts, and the passes after
  translation (inline.ts, virtual.ts, access.ts, maps.ts, retype.ts).
- V8 on props at N = 40,000,000 (node v22.23.5, `tools/bench-js/js/node-run.cjs`, as the node build runs it):
  `--trace-opt --trace-deopt` (sources/02-v8-props-40m-trace-opt-deopt.txt), `--print-bytecode` of `run`,
  `--print-opt-code --print-opt-code-filter=run` (sources/v8/props-40m-run-opt-code.txt).
- scripts/02-props-overflows.js: every add of `run`'s accumulator chain, where it first leaves int32 and how often.
- scripts/01-bailout-census.ts: each workload as tools/bench-js builds ours-pgo (trained at its train size), compiled
  with `countBailouts`, run natively at the timed n on the laptop (a count, not a timing):
  `node --conditions=ctk-source --max-old-space-size=8192 scripts/01-bailout-census.ts $SCRATCH/census` →
  sources/01-bailout-census-main.txt.

### What worked

V8 (`--trace-opt --trace-deopt`, abridged to the lines about `run`):

```
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, mode: ConcurrencyMode::kConcurrent]
[bailout (kind: deopt-eager, reason: overflow): begin. deoptimizing … <JSFunction run …>, … opt id 4, bytecode offset 79, …]
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, …]
[bailout (kind: deopt-eager, reason: overflow): begin. deoptimizing … <JSFunction run …>, … opt id 5, bytecode offset 67, …]
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, …]
[completed optimizing … <JSFunction run …> (target TURBOFAN) OSR]
```

Bytecode offsets: `@67 Add r1` is `t + step(acc, a)`, `@79 Add r5` adds `step(acc, b)`; @90, @101, @109 the rest of
the chain before `| 0`. The overflow count (scripts/02-props-overflows.js, node):

```
{"first":{"@79":932725,"@90":932725,"@101":932725,"@109":932725,"@67":4660587},"count":{"@79":18,"@90":21,"@101":21,"@109":21,"@67":7},"t":1966809600}
```

So the chain leaves int32 rarely (7 times at @67 in 40,000,000 iterations), and never for long: `t` is an int32 again
after `| 0`. V8's three versions of `run` (`--print-opt-code`, per optimization id): id 4 adds int32s with 10 overflow
branches (`jo`) and no double add; id 5 (after the @79 deopt) has 6 `addsd`; id 6 (after @67) 9 `addsd`, 4 `jo` left
(the inlined `step`'s field sums and `i++`), and 2 truncations (`cvttsd2si`, the `| 0`). V8 ends with the chain in
float64: its feedback for @67 and @79 went from SignedSmall to Number.

The census (ours-pgo, timed n, laptop), the lines that matter:

```
gcd n=3000000 train=10000: 2 sites, 2 bailouts, same output as node, 10 guards, 10 s
  run#9ac4b932a624@36 checked_int32_mul x1
props n=40000000 train=20000: 3 sites, 3 bailouts, same output as node, 31 guards, 16 s
  run#b0ef7b0d4edd@67 checked_int32_add x1
deltablue …: 6 sites, 203007 bailouts, same output as node, 1279 guards, 54 s
  ScaleConstraint.markInputs#4281dfff603a@8 named_load x101000
  ScaleConstraint.addToGraph#0270f16d9da6@8 named_load x100000
navier-stokes …: 11 sites, 1336 bailouts, same output as node, 479 guards, 62 s
  Field.setVelocity#aca37797571f@28 keyed_store x576
  addFields#afe394b78b01@17 keyed_load x87
  project#7452b4b4cf55@159 keyed_store x60
```

gcd's `@36` is `MulSmi [104729]`: `i * 104729` leaves int32 at i = 20,506 and the training run stops at 10,000, so
99 % of gcd's timed run is `run`'s generic region, as 88 % of props's is. Every kernel also has a `deopt x1` in the
program's top-level function (`console.log` of the result, a site the training run reached but with another
receiver) and some a `string_add x1` at the end: once, after the work.

### What didn't work

- `cp …/scratchpad/props-overflows.js` failed (`No such file or directory`): the script was in `scratchpad/v8/`;
  copied from there.
- `npm install` warned that esbuild's postinstall did not run (`allow-scripts`); the programs' bundling worked
  without it.

### What I learned

- The bailout counter exists (`compileWhole({ countBailouts })`, `cli.ts run --whole --count-bailouts`); the bench
  harness does not use it, hence the census script.
- Three kinds of bailout at the timed sizes: (1) a long invocation whose loop meets one surprise (props, gcd; also
  navier-stokes's loop functions); (2) a short function that bails out on every invocation (deltablue's two
  `ScaleConstraint` sites never reached in training; navier-stokes's setters); (3) once, at the end (harmless).
- whole.ts's passes after translation (inline, virtual, access, maps, retype) take a function's speculative region to
  be the blocks its entry reaches by edges. A second version entered from a bailout's resume block would be outside
  it, and would get none of inlining, virtual objects, split accesses or load elimination: the things that make
  props's loop 716 instructions instead of 2,157.

### What was tricky to build

- N/A (measurement only).

### What warrants a second pair of eyes

- The census runs on the laptop, loaded by other agents: its seconds are not timings, only its counts matter.

### What should be done in the future

- Kind (2) needs re-speculation at the next invocation (the design doc's E1), not within one.

### Code review instructions

- `scripts/01-bailout-census.ts`, `scripts/02-props-overflows.js`; the sources named above.

### Technical details

- Training sizes are js.ts's `train` column (props 20,000, gcd 10,000); timed n its `n`.
