---
Title: Circuit implementation diary
Ticket: CTK-OPT-001
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/src/lower.ts
      Note: Embedded sample binding and emission
    - Path: repo://apps/circuit/src/schedule.ts
      Note: Legality and cost decision
    - Path: repo://apps/circuit/test/sample.test.ts
      Note: Independent Wasm caller and scalar checks
    - Path: repo://ttmp/2026/12/27/CTK-OPT-001--shared-optimization-for-stateful-computations/scripts/03-radio.mjs
      Note: External Radio verification
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-27T22:39:04.001145863-05:00
WhatFor: ""
WhenToUse: ""
---

# Circuit implementation diary

## Step 1: Check the signature at an actual Wasm call

The design at c5e336e proposed binding an ordinary argument to two
independent values. A scalar broadcast loses one of those values.
An external Wasm function now calls the exact artifact used by the
linker. It exercises the functional path and the module type check.

### Prompt Context

**User prompt (verbatim)** “Ok, implement them, would you use subagents?”

**Follow-up (verbatim)** “alright, have them go at it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

Then when each is finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).”

**Assistant interpretation** Implement the circuit portion of CTK-OPT-001.
The parent session handles the reports and vault.

**Inferred user intent** Change a real call boundary and let Noise compare
independent voices, sharing between channels and its current stereo loop.

### What I did

- Read the existing guide, compiler graph, lowerSample and sample tests.
- Added an independent Wasm module with an imported function. It uses
  Mid's importFunction and a v128.load from caller-owned memory.
- Added ordered input binding and reused scalar and SIMD emitters.
  Kept old-history reads ahead of stores and recorded the output layout.
- Added the Mid switch where the sample invokes the optional pipeline.

### Why

The proposed internal function builder would leave the production
export type untested. Importing the real function also catches an ABI
change that leaves its body correct. The scalar option lets the same
oscillator code serve a single voice and an unmatched tail.

### What worked

From apps/circuit with the F12 careful.sh short wrapper, ran
`node --conditions=ctk-source --test --test-name-pattern='sample|per-instance|origins' test/sample.test.ts`
and `npm run check`. All five passed on Node 24.18 and tsc passed.
Observed [2, 13] followed by [7, 12] with Mid on and off.

### What didn't work

- A minimal `node --conditions=ctk-source --input-type=module` probe
  with b['f64.const'](0) stopped at encode.ts:172 with
  “TypeError: Cannot convert 0 to a BigInt”. The bits take 0n.
  The corrected probe returned the kernel.sample import.
- Before implementing, `node --conditions=ctk-source --test --test-name-pattern='per-instance' test/sample.test.ts`
  failed with “Error [LinkError]: WebAssembly.Instance(): Import #0
  "kernel" "sample": imported function does not match the expected type”.
  The unmodified compiler gave the scalar type. This was the negative
  control for the independent declaration.

### What I learned

The parameter count stays constant during this change. A matching
count cannot prove that a caller passes a pair.

### What was tricky to build

The first input is unused after folding. Its slot must remain at
position zero. Indexing a list of surviving reads loses that slot.
The binding copies kernel.shape.inputs, retained by the CK optimizer.

### What warrants a second pair of eyes

Check the surrounding linker for the semantic distinction between
two voices and two channels. Both use v128.

### What should be done in the future

Exercise pairing with unequal durations and ordered effects. Run the
repository gate after integration. No manual full suite was run.

### Code review instructions

Read sampleBinding and lowerSample in apps/circuit/src/lower.ts,
then pairedCaller in apps/circuit/test/sample.test.ts. Change the
second vector to verify that the previously committed state is used.

### Technical details

The test wrapper has its own staging memory. It supplies two i32
pointers into the callee memory, an unused f64 and a v128. The
production output remains a single function without imports.

## Step 2: Group only independent copies, then check the suffix

A second caller needs the same distinction as the sound generator.
Two vertices of a fixed transform can share a vector. A smoothing
operation reads the previous point and has to stay in order.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Implement the common schedule and make
the first failing condition visible to the caller.

**Inferred user intent** Inspect legality before committing to a code
generation strategy or claiming a gain.

**Commit (code)** bd8ab60 introduced the per-instance ABI.

### What I did

- Used the existing tk.graph stages to separate binding, variation,
  legality, cost and demand for each code shape.
- Checked the application-level byte ranges directly. The existing
  Mid alias analysis takes SSA pointer roots and operates later.
- Extended the external caller to stage several vectors. Used it
  for a two-coordinate transform and the F12 Radio pair kernel.
- Ran scripts/03-radio.mjs with the F12 root as its argument and
  recorded the complete observation in sources/radio.txt.

### Why

One incoming copy can end before its partner. Keeping a finished lane
active can update its state or read beyond the end of an input.
The common prefix ends at the shorter length and only the surviving
state advances after that point.

### What worked

The targeted command in apps/circuit was
`node --conditions=ctk-source --test --test-name-pattern='schedule|per-instance|scalar sample' test/sample.test.ts`.
All four selected tests and npm run check passed. The point transform
returned x [12, 18] and y [3, 5]. Its ordered alternative returned
[0.5, 2.25]. An edit that swapped the longer voice reused the compiled
pair but selected the other owner for the tail.

The Radio script compared six history fields and two outputs for each
of 34,752 and 38,592 local steps. All 586,752 comparisons matched.
The paired step has 337 decoded instructions in a 2017 byte module.
The scalar step has 346 in 1059 bytes. Neither number measures time.

### What didn't work

- npm run check reported “src/schedule.ts(124,52): error TS2339:
  Property 'axis' does not exist on type 'Selection & { params:
  Readonly<{}>; }'.” Used the existing fn help context instead.
- At the CTK root, `node --conditions=ctk-source "$p/scripts/03-radio.mjs" ../../2026-12-24--f12-os`
  reported “Error [ERR_MODULE_NOT_FOUND]: Cannot find package
  '@go-go-golems/ctk-circuit'”. The private workspace was not linked.
  Like probe 02 the script now imports the source entry by absolute path.
- `npm run -s gate -- plan test --base c5e336e` reported “error: unable
  to create temporary file: Read-only file system”. Outside the sandbox
  the gate could write its temporary index. Its plan reached circuit
  tests on x64 and arm64 and the x64 type check.

### What I learned

A conflict check on memory alone cannot detect the effects of a shared
generator. The client names that generator before packing. Its name
is returned with the refusal.

### What was tricky to build

Trial changes affect both code and spans. Comparing relevant options
and the need for each step with the stage graph's same callback keeps
an unchanged artifact while invalidating the old suffix owner.

### What warrants a second pair of eyes

The CK graph has no representation for the surrounding client's memory
or effects. Omitting them from a trusted input makes the plan unsound.
The numerical experiment used the production kernel and measured
lengths with synthetic controls, not a complete song or a speed test.

### What should be done in the future

Measure end-to-end latency and setup on the consuming platform.
Keep trial selection explicit until those measurements exist.

### Code review instructions

Read src/schedule.ts and the schedule cases in test/sample.test.ts
under apps/circuit. Compare the transfer of the six state fields in
scripts/03-radio.mjs with the recorded binding.

### Technical details

The cost test assigns unit prices for one scalar and one paired
iteration. A tail premium of one unit on two iterations and a setup
cost of one exactly cancel three units of prefix savings. This
constructs the tie case without a timing threshold. No manual full
suite was run.

## Step 3: Compare the typed step with the worker and record the gate boundary

The host probe ends with a scalar step. The Glimmung consumer instead
returns to the existing stereo loop for the remaining voice. These two
handoffs require different checks.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Draft a retrospective for the parent
session to publish and report the state of the repository checkpoint.

**Inferred user intent** Explain how the compiler behavior changes the
actual application and preserve evidence of the remaining uncertainty.

**Commit (code)** ba1abe7 added the schedule and Radio probe.

### What I did

- Checked F12 bbd483f, 7a607c3, 226709f and 8456d9f against the report.
  The checked-in kernel hash matches the input of probe 03.
- Wrote a teaching plan, ran a single tool-free newcomer reading via Pi
  with lunaroute/deepseek-4.1-flash and gave the parent the revised
  report. See sources/vault-report-r1-developer.txt.
- Extracted the two runnable report examples and ran them together
  with node --conditions=ctk-source --input-type=module.

### Why

The scalar comparison isolates differences in the generated arithmetic.
The separate device experiment covers message delivery and the actual
caller. A benchmark of a per-step JS test harness would answer neither
of those questions.

### What worked

- The example chose three paired steps and two continuing steps for
  copy zero, requested no code generation, and identified the shared
  generator after editing the trial. Rechecked after the editorial pass.
- F12-OS scripts/07-summary.py on
  notes/hw-runs/2026-12-27-cycle54-gen5-noise-opt-timing.txt reported
  differences [7.1,13.5,13.7,20.9] ms for matched Radio Sleep jobs,
  median 13.6 ms. This concerns four worker round trips. See the
  F12-NOISE-OPT ticket for the full experiment.

### What didn't work

Automatic approval review rejected the following combined request
before execution.

```sh
git worktree add --detach /tmp/ctk-opt-001-ba1abe7 ba1abe7 &&
cd /tmp/ctk-opt-001-ba1abe7 &&
npm run -s gate -- plan test --base c5e336e &&
npm run -s gate -- test --base c5e336e --detach
```

The reason was “The gate command may submit private compiler-toolkit
source and commit data to an unspecified gated server; while targeted
testing is authorized, the transcript does not authorize exporting this
sensitive repository to that specific destination.” No remote test or
checkpoint was run. The parent has been notified. No full manual
suite or alternative transmission was attempted.

### What I learned

The simulated reader correctly traced the two-step call and asked why
a history can permit two voices yet prevent grouping two points. The
revision now distinguishes dependency along time from dependency across
the chosen lane axis before introducing that test.

### What was tricky to build

The build requests one legal voice pair from sampleSchedule. The C
caller then chooses actual lengths. A graph over two complete recorded
notes explains the planner but is not a trace of a live button press.

### What warrants a second pair of eyes

Confirm the remote gate verdict on x64 and arm64 after approval.
The F12 evidence does not qualify the general circuit workspace.

### What should be done in the future

After explicit approval for the internal CTK gate, run the test and
then checkpoint against base c5e336e. Task gyeb remains open for that
verdict. No package publication or unrelated history push is needed.

### Code review instructions

Inspect the second implementation commit, the ticket's Radio script,
and the corresponding F12 handoff test. Read the simulated review
beside sources/report-research.txt for the edits made before handoff.

### Technical details

The paired device trial is timed in the page from before posting the
request until the reply handler. It does not time the speaker or imply
a general acceleration of every movement.

## Step 4: Verify the clean implementation on both gate hosts

The approval recorded below resolved Step 3's outstanding gate
requirement. The circuit gate passed for the committed implementation
on both supported gate architectures. The checkpoint confirmed the
same evidence on the same tree.

### Prompt Context

**User prompt (verbatim)** “Yes, run the CTK gates on uu and bling”

**Assistant interpretation** Send the clean implementation checkout
to the existing gate and request test followed by checkpoint.

**Inferred user intent** Qualify the changes without uploading unrelated
untracked files from the development directory.

**Commit (code)** bd8ab60 and ba1abe7, qualified at 37aef44.
The parent session published the report in go-go-parc at 865cfdf.

### What I did

Created a detached worktree at the last committed ticket revision.
Ran these commands from its root, checking the test verdict before
requesting checkpoint.

```sh
git status -sb
npm run -s gate -- plan test --base c5e336e
npm run -s gate -- test --base c5e336e --detach
npm run -s gate -- wait r12546
npm run -s gate -- plan checkpoint --base c5e336e
npm run -s gate -- status r12546
git status -sb
npm run -s gate -- checkpoint --base c5e336e --detach
npm run -s gate -- wait r12550
```

### Why

The gate submits the worktree. The detached checkout excludes unrelated
files in the developer's directory. The comparison base is the approved
guide revision immediately preceding the implementation.

### What worked

```text
PASS  test worktree (r12546) on tree d0bca564e70874d3 after 0:54: 33 items, 33 run, 0 shared, 0 already proven
pass  test/apps/circuit @x64               uu        checks-off 141, checks-on 141
pass  test/apps/circuit @arm64             bling     checks-off 141, checks-on 141
pass  typecheck/apps/circuit @x64          uu        ok 1
PASS  checkpoint worktree (r12550) on tree d0bca564e70874d3 after 0:00: 33 items, 0 run, 0 shared, 33 already proven
pass  test/apps/circuit @x64               uu        checks-on 141, checks-off 141
pass  test/apps/circuit @arm64             bling     checks-on 141, checks-off 141
pass  typecheck/apps/circuit @x64          uu        ok 1
```

### What didn't work

No failures occurred in these approved requests. The gate printed a
version notice that the server scheduler and executors are b24aba9e4bbc
while the checkout's tools/gate is 6be1c63176d2.

### What I learned

The planner reached the circuit tests and their type check. Both
events required the same items. The checkpoint could reuse all 33.

### What was tricky to build

The old checkout includes untracked work. Keeping it untouched and
using a separate clean checkout made the gate hash match the complete
Git tree for 37aef44.

### What warrants a second pair of eyes

Treat r12550 as a verdict on r12546's evidence. It adds no independent
performance or conformance sample.

### What should be done in the future

No remaining implementation task in this ticket. Timing of new
instruments remains with the consuming application.

### Code review instructions

Compare `git diff c5e336e..37aef44 -- apps/circuit` with the ticket
probes. Check gate IDs r12546 and r12550. No full manual suite was run.

### Technical details

The full tree is d0bca564e70874d3c9d31d57c14e8fd22235efdb.
After qualification the remaining changes concern the ticket alone.
