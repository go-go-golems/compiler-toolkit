---
Title: 'Diary: tensor port'
Ticket: CTK-004
Status: active
Topics:
    - compiler
    - typescript
    - tensor
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T18:53:18.619323163-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: tensor port

Chronological, oldest first. Each step follows the investigation format of the diary skill.

## Step 1: Survey of the reference, the toolkit and the plan

I read the workbench's Tix compiler (`src/tensor/`, 19 files, 5,721 lines at origin/main 49c5da5, checked out
read-only at `/tmp/claude-1000/s/143966256292/scratchpad/wb-main`), the parts of `src/stdlib/` it imports (affine
forms, distances, directions; the binary32 FMA, min/max profiles and the running error bound), the corpus and the
CPU tests, and the toolkit's README, guide (sections 1-14, 17, 18) and the sources of `lower.ts` and `rules.ts`.
While I was surveying, the coordinator announced a GPU; that changes the plan for the execution check (below).

### Prompt Context
**User prompt (verbatim), in order, as the coordinator relayed them:**
1. "ok, can we port the typed / tensor language / query language from the compiler-workbench as concrete examples of the new compiler-toolkit in like, examples/ or something? to sow ow things work / give concrete examples? would you put them into compiler-toolkit.git or in a separate repository"
2. "can we make the toolkit typescript, actually?"
3. "i do want full featured ports, minus the checking complexity and such. but input language and output should be solid, and they should be more tan examples more like \"real applications of the toolkit\""
4. "different packages thoughi guess ?"
5. "ok,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).      \n Commit and push the bsidian vault when done (go-go-parc vault).   \n\nThen, build all 3 compilers. each with their own ticket. Make a PR before that"

**Coordinator's change of plan (verbatim, received during this step):** "A real GPU is now available: run the
generated CUDA on manuel@bling.local. This changes the \"No GPU here\" part of your brief. [...] 1. **Execution
check.** The main check of the CUDA output is now to compile and run the generated kernels on that GPU, compared
against the f32 evaluator within the error bound, for every corpus program and its schedules. Do it the way the
workbench's `tests/tensor/*-gpu.test.mjs` do [...] Port the remote runner into apps/tensor, or a script, as a small
tool, with the host taken from `CUDA_REMOTE_HOST`. Put the GPU tests behind their own npm script, e.g. `test:gpu`
[...] 2. **Measured autotuning** by GPU time is now possible. If it fits your scope after the compiler itself is
solid, port it with the `--timed` exclusive lock (`flock ~/irwb-cuda/.gpu.lock`) [...] 3. **The C target.** If you
have already built it, keep it as the network-free check in `npm test`. If you have not, it is now optional; decide
and say why in the diary. Etiquette on the shared machine: work only under your own remote working directories, the
way cuda-remote.mjs does (~/irwb-cuda/<dir>). Install nothing there. Do not leave processes running."

**Assistant interpretation:** Port Tix (language, IR, passes, fusion, scheduling, CUDA lowering) to `apps/tensor` on
the toolkit, without the workbench's checking framework; check the CUDA on the GB10, and keep a network-free check in
`npm test`.
**Inferred user intent:** A real compiler that shows what the toolkit is good for, and where it is not.
**Commit (code):** none yet.

### What I did
- Read `src/tensor/*.ts` and the stdlib pieces: parser (324 lines), model, IR validation, evaluator with running
  error bounds, passes (inline, split-sum, contract), split-k/split-max, fusion (thread and block modes, staged rows,
  term passes, in-place rows, the launch gate), schedule (contraction forms, loop variants, accumulation-order
  legality via direction vectors, warp lanes), strategy (the rules: `chooseFusion`, `chooseLoops`, `chooseWarps`,
  tile table and launch `selection`), cuda-source and cuda-contraction (the emitters), cuda-runtime and
  `tools/cuda-remote.mjs` (the GPU runner), autotune (measured GPU time only; no static cost model).
- Read the toolkit README and guide; `lower.ts` (a lowering is value by value in block order, arguments lowered
  first) and `rules.ts` (a rule's `.when`/`.to` see the bindings only, not the matched value).

### Why
- The port must reproduce the workbench's CUDA; reading the emitters closely is what makes byte-identical output
  possible, and byte-identical output is the strongest structural check there is.

### What worked
- The reference is self-contained: everything Tix needs from `src/stdlib/` is ~400 lines (affine forms, distances,
  directions, fma, minmax, error bound).

### What didn't work
- N/A (reading only).

### What I learned
- The workbench's CUDA lowering is checked bit for bit (NaN as a class) against the f32 evaluator of the program it
  lowers, in every gate and variant mode (`modesOf` in `cuda-contract.ts`); passes that change rounding (`split-sum`,
  `split-k`, `contract`) are checked against the origin under a tolerance (`fixed`: 2e-6 + 2e-5|a|; `running`: the
  per-element error bound).
- The autotuner has no cost model: it times alternatives on the GPU. The schedule choices that are rules are
  `chooseFusion`, `chooseLoops` (+ `selection`, a launch-time rule over blocks per SM and term counts) and the
  block-mode gate (a launch-time rule over row lengths and occupancy).

### What was tricky to build
- N/A yet. Two fit questions for the toolkit, to be settled while building: (1) a reduction binds index variables
  over its body; the toolkit has no regions, and an op's `eval` is call-by-value, so a reduction cannot be evaluated
  by `IR.eval`; (2) `tk.lower` lowers value by value with arguments first, which suits instruction selection but not
  a fusion grouping (many statements to one kernel) or a loop nest (the loop header before its body).

### What warrants a second pair of eyes
- N/A yet.

### What should be done in the future
- See the plan below.

### Code review instructions
- N/A.

### Technical details
Plan, in order: (1) reference outputs from the workbench's `dist/` (CUDA sources and manifests per corpus program and
option set); (2) a matmul vertical slice: parse -> Tix IR -> schedule -> CUDA, byte-identical to the reference, and
run on the GB10; (3) the whole language, every pass and schedule feature, all six corpus programs and the
schedule-features fixture; (4) the CLI and README. Decision on the C target, given the GPU: deferred to after step 2;
the GPU run becomes the main execution check, and the byte-identical comparison with the workbench's CUDA is the
network-free structural check in `npm test`.

## Step 2: The whole compiler, byte-identical to the workbench on 120 units

The plan's vertical slice (matmul) and its broadening came together: once the scheduler and the emitter were
ported, all six corpus programs and the six functions of the schedule-features fixture compiled, so I compared all
of them at once. The comparison is against the workbench's own output in ten configurations of passes and schedule
plans. 110 of 120 units were identical on the first run. The ten that differed were the `contract-split-k4`
configuration, and one missing guard fixed them. Now all 120 CUDA sources are identical byte for byte, and so are
their kernel manifests and the optimized modules.

This step also carries the toolkit change made in Step 1's session: commit 08752d5, "toolkit: a rule's .when and .to
receive the matched value". It was recorded in the task brief's list but had no diary entry until now.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build the Tix compiler on the toolkit (parse, IR, passes, fusion, scheduling, CUDA)
and show that its output is right.
**Inferred user intent:** A real application of the toolkit. Its output should be solid, and checked against the
workbench it is ported from.
**Commit (code):** 08752d5 — "toolkit: a rule's .when and .to receive the matched value"; the app is debf2fe.

### What I did
- **Toolkit change (08752d5).** `Rule.when(b, matched)` and `Rule.to(b, builder, matched)` now receive the matched
  value. The change adds:
  - a test in `packages/toolkit/test/more.test.ts` (a two-attribute `clamp` op);
  - a `types.test.ts` case (the matched value is `ValueOf<typeof IR>`);
  - guide section 7, its reference table row, and a section 17 bullet.

  The toolkit's `npm test` (33/33, also with TK_CHECKS=1) and `npm run test:dist` passed.
- **`src/schedule.ts`.** The kernels IR (`pointwise`, `rows`, `contraction`, `out`) and the legality checks, ported
  from the workbench's schedule.ts and strategy.ts:
  - `contractionForm`;
  - `accumulationViolation`, built on the affine helpers' distance and direction vectors and strip-mining;
  - `variantViolation`, `selectionViolation`, `warpViolation`.

  The schedule is built by plain code (`unfused`) and then three passes: `fusePass`, `tilePass` and `warpPass`.
- **`src/strategy.ts`.** The rules (`chooseFusion`, `chooseLoops`, `chooseWarps`, `tiles`, `selection`,
  `splitSelection`), the `SchedulePlan` and `STAGE2`, and `schedule(tix, plan)`. Each stage of `schedule` is a clone.
- **`src/cuda.ts` and `src/cuda-support.ts`.** A port of `cuda-source.ts` and `cuda-contraction.ts` that reads the
  IR values. The fixed text (includes, helpers, `main`) is cut out of the workbench's file with `sed -n 25,160p` and
  `sed -n 451,476p` and exported.
- **`src/passes.ts`.** The passes:
  - `inline` (`.run`, `replaceWith` + `copyExpr`, `eraseAll`);
  - `split-sum`, `split-k:W[:stmts]` and `split-max:W[:stmts]` (one rule factory, using the matched value);
  - `contract` (three rules);
  - each rule pass followed by `tk.std.dce`;
  - `optimize`, which applies the passes to a clone.
- **`src/index.ts`.** A `tk.graph` with the stages source, options, parsed, optimized, fn, scheduled, schedule and
  cuda.
- **Script 02 (`scripts/02-compare-reference.ts`).** It compares the port with script 01's output. With
  `--fixture`, it writes `apps/tensor/test/fixtures/reference.json` (82 KB), which holds, per unit:
  - the sha256 and length of the CUDA source;
  - the manifest;
  - the sha256 of the module.
- **Corpus.** Copied the corpus programs and the schedule-features fixture into `apps/tensor/corpus/`.

### Why
The workbench's CUDA was checked on the GB10 in every gate and variant mode. A port that prints the same text
inherits that check. Byte identity is also the strictest network-free test this port can have.

### What worked
- `node --conditions=ctk-source ttmp/.../scripts/02-compare-reference.ts /tmp/claude-1000/s/143966256292/scratchpad/ref`
  printed `identical 110, different 10` before the fix below, and `identical 120, different 0` after it.
- Most of the workbench code is a function over JSON trees. Porting it meant reading the same fields from values:
  - `e.attrs.indices` for `e.indices`;
  - `e.arg(0)` for `e.body`;
  - `loadName(e)` for `e.name`;
  - `e.spec.cuda` for the emitter's operator table.

### What didn't work
- The first comparison listed ten units of `contract-split-k4` with `source false module false`, for example
  `matmul/matmul.contract-split-k4: source false module false manifest false`. In the workbench a fused sum is
  another operator (IRWB-078-A), so `split-k` never matches it. My rule matched `reduce.sum(body)`, whose fused mark
  is an attribute. The fix is in `.when`: a split refuses a value with `attrs.fused`, and so does the nested-split
  check. This is the kind of condition the toolkit change exists for.
- `tsc` reported `src/cuda-support.ts(141,1): error TS1128: Declaration or statement expected.` The cause was a
  stray `}` that `sed -n 25,160p` had cut along with the support text; I deleted it.
- `tsc` reported `src/cuda.ts(24,10): error TS2459: Module '"./fusion.ts"' declares 'outerReductions' locally, but
  it is not exported.` I import it from `ir.ts` instead.

### What I learned
How well each toolkit feature fits, in order:
- **Fits well.** `f.builder(value)` (a builder that inserts before a value), `replaceUses`, `eraseAll`,
  `replaceWith` and `setAttr` are enough to write fusion and tiling as passes over a schedule IR. `v.trace()`
  follows clones, so `--print history` shows that the matmul `contraction` was made by `tile` from the `pointwise`
  that `fuse` made.
- **Fits.** The stage graph recomputes only what an option change reaches (a test checks `runs('parsed') === 1`).
  `tk.analysis` caches the statement list.
- **Needed a toolkit change.** A rule could not read the matched value's attributes: a pattern binds an attribute
  only for an op with exactly one.
- **Does not fit (plain code, as Step 1 expected).**
  - *Evaluation.* An op's `eval` is call by value, and the IR has no regions, so a reduction's body is the subtree
    before it. The evaluator therefore walks the trees and calls only the scalar ops' `eval` lambdas.
  - *CUDA emission.* `tk.lower` lowers value by value with arguments first. A kernel is written top-down, a fused
    kernel prints one expression several times, and a statement grouping is many-to-one. The emitter is plain code
    over values, and the ops carry their CUDA templates.

### What was tricky to build
- **`fusePass`.** It builds each new kernel before the first kernel of its statements, using `f.builder(oldKernel)`.
  The new kernels read the newest value for each tensor, through a `tensors` map updated as the `out`s are built.
  Then the old `out`s hand their uses to the new ones, and the old kernels and `out`s are erased in one `eraseAll`
  call (they use each other).
- **Kernel names.** The emitter takes kernel names from the fusion group (`k0`…), not from the value names. The
  manifests matched only once this was so.

### What warrants a second pair of eyes
- **`scheduleOf`.** It turns values back into the workbench's `ScheduleKernel` objects for the emitter, so the
  emitter's input is plain data again. A reviewer could check that this boundary is the right place.
- **`chooseFusion`.** It calls `contractionForm` per statement alone. The workbench does the same, but a contraction
  whose operand is computed in the same kernel is refused only later, by `contractionOf`.

### What should be done in the future
- N/A for this step.

### Code review instructions
- Start with `apps/tensor/src/index.ts` (the stage graph). Then read:
  - `schedule.ts`: `fusePass`, `tilePass`;
  - `strategy.ts`: `schedule`;
  - `passes.ts`.
- Run `node --conditions=ctk-source --test apps/tensor/test/reference.test.ts` (7 tests, about 2 s).

### Technical details
- Configurations (`test/reference.ts`), each with its passes and plan:

  | Configuration | Passes | Plan |
  |---|---|---|
  | stage2 | none | `STAGE2` |
  | fused | none | `{}` |
  | unfused-tiled | none | `{fusion: 'unfused'}` |
  | fused-untiled | none | `{loops: 'none'}` |
  | inline-split-sum | inline, split-sum | `{}` |
  | inline-split-sum-stage2 | inline, split-sum | `STAGE2` |
  | contract | contract | `{}` |
  | split-k4 | split-k:4, split-max:4 | `{split: true}` |
  | split-k4-unsplit-schedule | split-k:4, split-max:4 | `{}` |
  | contract-split-k4 | contract, split-k:4 | `{split: true}` |

## Step 3: The GPU runner, the checks, the CLI; every unit run on the GB10

This step ported the workbench's remote runner and its CUDA check, and ran every distinct unit of Step 2 on the GB10
in every launch mode. That is 95 units and 8,900 case-runs, and all of them equal the f32 evaluator bit for bit. It
also added the network-free tests, the CLI and the README.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator's GPU message is quoted in Step 1.
**Assistant interpretation:** The main execution check is to compile and run the generated CUDA on
manuel@bling.local, compared with the f32 evaluator, behind `npm run test:gpu`. The C target is optional.
**Inferred user intent:** Evidence that the emitted CUDA computes the language's meaning, not only that it looks
like the workbench's.
**Commit (code):** debf2fe — "CTK-004: apps/tensor, Tix compiled to CUDA on the toolkit".

### What I did
- **`src/check.ts`.** Plain functions ported from the workbench's `contract.ts` and the compare of
  `cuda-contract.ts`:
  - `seededRandom` (mulberry32, seed 20) and `cases`/`cudaCases`, for the shape assignments and the streams;
  - `fixedVerdict` and `runningVerdict`;
  - `compareMeaning`, `checkMeaning` (exact passes against the revision before, tolerance passes against the
    origin's f64 result under the running bound), `compareCuda` (NaN as a class) and `modesOf`.
- **`src/remote.ts`.** `tools/cuda-remote.mjs` and `cuda-runtime.ts` as async functions:
  - tar upload over `ssh -o BatchMode=yes`;
  - the compile cache with a per-entry flock, and `--timed` behind `flock ~/irwb-cuda/.gpu.lock`;
  - a retry for connections that sshd dropped, and at most four jobs at a time;
  - `encodeCases`/`decodeResults`, `runCuda`, `checkCuda` and `describeGpu`.

  The host comes from `CUDA_REMOTE_HOST`. Remote work is confined to my own directory, `~/irwb-cuda/ctk-tensor/`
  (`run/<uuid>`, which the fetch removes, and `build/<hash>`).
- **Tests.**
  - `test/language.test.ts`: the workbench's language tests, plus the source locations.
  - `test/passes.test.ts`: every pass and some pipelines on every corpus program against the meaning, and the rule
    edges.
  - `test/schedule.test.ts`: the stages, the fission rule, refused nests and launch rules, warp lanes, the stage
    graph's recomputation, and the CLI.
  - `test/reference.test.ts`: byte identity.
  - `test/gpu/corpus.test.ts`: every distinct unit of every configuration in every mode, and a mutant test.
- **`bin/tix.ts`.** The CLI, with `--print` per stage, `--check`, `--gpu` and `--gpu-describe`.
- **`README.md`.**
- **`npm test`.** It now runs the suite with `TK_CHECKS=1` (the toolkit's invariant checks after each pass).

### Why
- The GPU run checks the CUDA that is actually emitted. Byte identity checks that it is the workbench's. Together
  they pin both the text and its behaviour.
- **The C target: not built.** A C emitter would be a second lowering, so it would check a different program than the
  CUDA. The network-free suite already pins the CUDA text to the workbench's, which the workbench ran on the same
  GB10, and every unit has now been run there by this port too. A C target would add a code path to maintain and no
  evidence about the CUDA.

### What worked
- The first GPU run, matmul through a scratch script, printed:
  `{"host":"manuel@bling.local","gpus":[{"name":"NVIDIA GB10","driver":"580.178.04"}],"nvcc":"/usr/local/cuda-13.0/bin/nvcc","nvccRelease":"13.0 V13.0.88",...}`
  and then `{"fusion":"unfused","loops":"none"} {"ok":true,"compared":36,"modes":[{}]} 2496 ms` and
  `{} {"ok":true,"compared":144,"modes":[{"variant":0},{"variant":1},{"variant":2},{"variant":3}]} 3591 ms`.
- `CUDA_REMOTE_HOST=manuel@bling.local npm run test:gpu` gave `ℹ tests 9`, `ℹ pass 9`, `ℹ fail 0` and
  `ℹ duration_ms 181792`. The units per program are:

  | Program | Units | Case-runs |
  |---|---|---|
  | attention | 10 | 1,120 |
  | conv2d | 7 | 616 |
  | layernorm | 7 | 384 |
  | matmul | 7 | 684 |
  | mlp | 10 | 1,080 |
  | schedule-features | 47 | 4,632 |
  | softmax | 7 | 384 |
  | **Total** | **95** | **8,900** |

  The counts come from a scratch count over `cudaCases × modesOf` with the same deduplication as the test.
- `npm test` at the root ran the toolkit (33 pass, twice) and the app (30 pass).

### What didn't work
- **`passes.test.ts`, layernorm.** The first run failed with
  `layernorm inline: signed [1,1]: at [0,0] expected NaN, got NaN`. The exact check compared words. The workbench
  does the same for passes, but in this evaluator a NaN stored in an intermediate tensor and the same NaN computed
  inline differ in their words: JavaScript does not keep a NaN's sign and payload. `compareMeaning` now compares NaN
  as a class, as the CUDA check does. This is a deliberate difference from the workbench's pass gate.
- **The CLI test.** It first passed `/dev/stdin` as the file, and the CLI failed with
  `tix: ENXIO: no such device or address, open '/dev/stdin'`. The test now writes a temporary file.
- **Two of my own test expectations were wrong about the printer.** It prints `sum.fused(i2)`, and it prints no
  extent for a `dim` axis (`sum(i1)`).
- **`tail -40` on the first GPU run.** It cut the per-program lines from the saved output, so the table above comes
  from the scratch count. The test itself passed.

### What I learned
- One nvcc compile (about 2 s) dominates a unit. Running modes concurrently against one cache entry costs one
  compile, because of the cache lock.

### What was tricky to build
- **Running the remote steps concurrently.** The workbench's runner is a process per call, built on `spawnSync`.
  As async functions in one test process, the steps need their own concurrency cap: sshd allows ten unauthenticated
  connections, and other users share the machine.

### What warrants a second pair of eyes
- **`remote.ts` cleanup.** The `finally` block that removes a run directory after a failed attempt (`rm -rf
  ~/irwb-cuda/ctk-tensor/run/<uuid>`) runs only while `cleaned` is false. A reviewer could check that it never runs
  on a path outside that directory.

### What should be done in the future
- Measured autotuning (optional in the coordinator's message) is not ported. `runCuda(..., {benchmark: true, timed:
  true})` already takes the GPU lock and returns `gpuMs`. An autotuner would time the `SchedulePlan` alternatives with
  it.

### Code review instructions
- Read `src/check.ts` and then `src/remote.ts`.
- Run `CUDA_REMOTE_HOST=manuel@bling.local npm run test:gpu` in `apps/tensor` (about 3 minutes).

### Technical details
- Remote layout:
  - `~/irwb-cuda/ctk-tensor/run/<uuid>` for each job, removed by its fetch;
  - `~/irwb-cuda/ctk-tensor/build/<sha256>/prog` for the compile cache;
  - the timed lock, `~/irwb-cuda/.gpu.lock`, is shared with the workbench on purpose.
- Nothing was installed on the machine, and no process was left running.

## Step 4: Commit hashes recorded

I recorded the hashes of the two code commits in Steps 2 and 3: 08752d5 for the toolkit change and debf2fe for the
app. `npm test` at the root passed before the commit: the toolkit 33/33, twice, and the app 30/30. `npm run
test:gpu` passed (9/9) on the GB10 before the commit.

### Evidence and commits
- 08752d5 — "toolkit: a rule's .when and .to receive the matched value"
- debf2fe — "CTK-004: apps/tensor, Tix compiled to CUDA on the toolkit"

### Noteworthy decisions or failures
- The C target was not built; the reasons are in Step 3.
- In exact pass checks, NaN is compared as a class, which differs from the workbench's pass gate; see Step 3.

### Remaining requirements and next action
- Measured autotuning (optional) is not ported. No push, PR or publish, per the brief.

## Step 5: The README as a showcase of the language, the compiler and the toolkit

The coordinator passed on a new request from the user: rewrite `apps/tensor/README.md` as a showcase. The README now
follows the attention program through every stage. Every output block in it comes from a real run, and every code
excerpt is quoted from the current source. A new script regenerates both kinds of block, or checks that they are
current. Writing it turned up one gap in the language's bounds check, which the port inherits from the workbench, and
one wrong description of `TK_CHECKS` in my own Step 3.

### Prompt Context
**User prompt (verbatim):** "4for each, also make a really nice ReADME to showcase the framework and the language and the way its compiller works"
**Assistant interpretation:** The request came through the coordinator. "For each" means each of the three
compilers, so this one is Tix's. The coordinator's brief fixes:
- **Audience:** a developer who knows compilers but not the toolkit.
- **Style:** the textbook-authoring skill.
- **Structure:** opening, language tour, one program through every stage with real output and code excerpts,
  toolkit table and misfits, checking, running, layout, relation to the workbench.
- **Rules:**
  - every output comes from a real run;
  - a numbered script regenerates or checks the outputs;
  - each excerpt is quoted from a named file;
  - the root README stays untouched.

**Inferred user intent:** Three READMEs that read as a set and show what the toolkit is for, using compilers that
actually work.
**Commit (code):** the commit after this entry — "CTK-004: apps/tensor README as a showcase; tix --eval, stdin,
--print passes/notation, schedule in words; script 03".

### What I did
- **Rewrote `apps/tensor/README.md` (1,212 lines).**
  - The opening shows matmul's source and its stage-2 kernel.
  - The language tour covers shapes and binder extents, the bounds check, explicit indices, reductions and their
    order, empty extents, binary32 semantics and errors, and ends with the grammar.
  - Section 2 follows attention. It shows:
    - the Tix IR after parsing, and a mermaid graph of one statement;
    - each of `inline`, `split-sum` and `contract`, with the toolkit's diff;
    - `fma`, on layernorm;
    - the unfused and fused kernels IR;
    - the schedule in words (loop nests, launch rules, the gate);
    - split-k with warp lanes;
    - the kernel traces;
    - the CUDA kernel list, the tiled inner loop, and the host's launch rules.
  - Section 2 also has 16 excerpts of 7 to 25 lines each, covering `tk.ir`, the matched-value rule, the passes, the
    analysis and the stage graph.
  - Then the toolkit table and its three misfits, the checks (with the GB10 output), running, the layout, and the
    relation to the workbench.
- **Added CLI features the README needed, all real features:**
  - `-` reads the program from stdin.
  - `--eval NAME=JSON` evaluates on nested-array inputs, and `--f64` evaluates in binary64.
  - `--print notation` prints the function after the passes, in Tix notation.
  - `--print passes` prints, per pass, `mod.diff(snapshot)` and the function after it.
  - `--print schedule` now prints `scheduleText`, a new function in `src/schedule.ts`: the kernels with their reasons,
    gates, loop nests and launch rules.
  - Syntax errors are printed as `file:line:col: message`, followed by the source line and a caret.
  - Without `--print`, a command with `--check`, `--gpu` or `--eval` no longer prints the CUDA unit.
  - The GPU verdict now reads `N case-runs, C cases in M modes`.
- **Tests.** `test/schedule.test.ts` covers stdin, `--eval`, `--print passes`, the caret output and `scheduleText`.
  `npm test`: 30/30.
- **Script `scripts/03-readme-outputs.ts`.** It understands three markers, each an HTML comment above a fenced
  block:
  - `<!-- output: CMD -->`: the block is `$ CMD` and what CMD printed (bash, in `apps/tensor`);
  - `<!-- output gpu: CMD -->`: the same, run only with `--gpu`;
  - `<!-- excerpt: FILE /START/ /END/ -->`: the file's lines from START through END.

  It has two modes, `--write` and check (the default). With `--only TEXT` it runs only the blocks whose command
  contains TEXT. The last check printed `47 blocks, 0 not current (GPU blocks not run)`. The two GPU blocks were run
  with `--gpu` on the GB10 (2 min 45 s).

### Why
- The rule that every output comes from a real run is easiest to keep when a script owns the blocks. Writing output
  by hand would drift from the compiler on its next change.
- The new CLI stages exist so that the README can show each stage with a command a reader can type, rather than
  with a scratch script.

### What worked
- `CUDA_REMOTE_HOST=manuel@bling.local npx tix corpus/attention.tix --gpu` printed
  `tix: GPU agrees with the f32 meaning: 160 case-runs, 40 cases in 4 modes [{"gate":"fused","variant":0},...]`.
- `npm run test:gpu | grep` printed the units per program (attention 10, conv2d 7, layernorm 7, matmul 7, mlp 10,
  schedule-features 47, softmax 7), then `ℹ tests 9`, `ℹ pass 9`, `ℹ fail 0`.

### What didn't work
- **The script's first `--write` mangled the README.** Its block pattern, `\n([\s\S]*?)\n````, needs a newline
  before the closing fence, so an empty block (` ```text ` followed directly by ` ``` `) matched through to the next
  block's fence and swallowed the prose between them. The script reported `23 blocks, 22 rewritten` where the
  README had 45 markers. The pattern now stops at the first line that is only ` ``` `. I restored the README by
  writing the template again.
- **My first `shift` example, `y[i]: f32[N-1] = x[i+1] - x[i]`, is not a valid program.** The CLI printed
  `stdin:1:61: Inconsistent extent`. A binder used alone as an index takes that axis's extent, and the annotation
  says `N-1` while `x[i]` says `N`. The README now shows the valid shift and this error, with the rule.
- **`--gpu` printed the whole CUDA unit before its verdict,** because `cuda` was the default stage. Fixed as above.

### What I learned
- **The bounds check has a gap.** `checkBounds` in `src/parser.ts` decides only when the distance between an index's
  range and its axis is a constant: `(!excess.terms.length && excess.constant >= 0)`. A bound that depends on the
  symbols is accepted unchecked. The workbench's parser has the same line (its `src/tensor/parser.ts:69`).
  `fn f(x: f32[N], w: f32[M]): f32[M] { y[i]: f32[M] = x[i+0] + w[i]; return y; }` parses, and
  `--eval 'x=[1]' --eval 'w=[1, 2, 3]'` gives `y: f32[3] = [2, NaN, NaN]`. The CUDA for it would read past the end
  of `x`'s buffer. The README states the gap and shows this run. Fixing the parser would mean refusing reads whose
  bound is undecided, and every corpus program's bounds would need checking against that.
- **Correction to Step 3** (note by the same agent, Step 5): Step 3 says `npm test` runs "with `TK_CHECKS=1` (the
  toolkit's invariant checks after each pass)". Guide section 15 says the checks mode is different: proxies that
  turn a misspelled member into an error, analysis results that throw once their function has changed, and an error
  for an analysis read a pass did not declare in `.needs`. The README describes it that way.
- **The fusion rule matters on attention.** Run alone, `decideFusion` gives
  `block[score,shift,e,z,weight,out]`, and `chooseFusion` gives `thread[score] block[shift,e,z,weight] thread[out]`.
  The README states that, measured, instead of saying that the tiled kernel is faster.

### What was tricky to build
- **The README must read well with the outputs in place, while the script owns the blocks.** I wrote the prose
  against outputs captured beforehand. After each `--write` I reread the blocks the prose describes, and corrected
  three explanations to match them:
  - the coordinate decode order in the opening;
  - the fusion decision;
  - the way modes pair variants with gate sides.

### What warrants a second pair of eyes
- **The bounds-check gap.** It is real and inherited. Whether to fix it, which would break byte identity only if a
  corpus program relies on it, is a decision for the user.
- **Long command lines.** Some output commands (the `sed` that cuts the tiled inner loop) are long. They are honest,
  but not pretty.

### What should be done in the future
- Decide on the bounds-check gap. The fix would be to refuse a read unless its excess is a negative constant.

### Code review instructions
- Read `apps/tensor/README.md` on GitHub, where the mermaid blocks render.
- Run `node --conditions=ctk-source ttmp/2026/12/05/CTK-004*/scripts/03-readme-outputs.ts`. It should print
  `0 not current`.
- Look at `scheduleText` in `src/schedule.ts` and the new options in `bin/tix.ts`.

### Technical details
- The README has 47 marked blocks: 31 outputs, of which 2 need the GPU, and 16 excerpts. The counts come from
  `grep -c` on each marker kind (29, 2 and 16).
