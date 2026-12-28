---
Title: Diary
Ticket: CTK-GRAPHICS-GPU
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T11:20:00.144378594-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-28 · Assign compiler ownership

**Request**

> perfect. Create the tickets, you can group I think F12-GPU-VECTOR, F12-NOISE-RENDERER  and CTK-GRAPHICS-GPU + CTK-GRAPHICS-PARTITION. CTK tickets in CTK (look if we need to merge some PRs first), F12 tickets here.

> ok, merge both.

> you can turn it from draft into ok

**Investigation**

The first gh pr list returned "error connecting to api.github.com".
Retrying with network access showed two relevant PRs. An unquoted
GitHub contents path also produced "zsh:6: no matches found". Quoting
the query exposed apps/shader/src. The search for CTK-FX was inconclusive.
Do not assume the compute compiler implements that project.

**Decision**

Merged #149 at 72420a1 and marked #148 ready before merging at
74a0bd2. Verified both heads with git merge-base --is-ancestor against
origin/main. Both PRs had two successful GitHub checks. The draft
noted an SSH issue with the shared gate. No full gate rerun here.

Read CTK-GPU-001 and apps/shader/src/index.ts, ir.ts, portable.ts and xelp.ts from #148. Its unsigned integer compute map does not establish floating point vertex support. Inspect apps/circuit before adding another numerical representation. Use a fixed split as a baseline because conversion and synchronization may outweigh a faster kernel.

This is planning work. See the task list for implementation.

## Step 1: Review the three lowering contracts

We need a test for the affine row layout. A valid binary can calculate the wrong points.

### Prompt Context

> Ok, do it, run review on the design docs, then revise.
>
> Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> And when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).    (also one deepseek review to make sure we are clear and pedagogical)
>
> and as said, any metadata / custom IR / annotations / fragments in the compiler toolkit that allows you to transfer information that makes for efficient lowering / buiilding your own custom optimization passes, anything goes, that's why it's a compiler toolkit

### What I did

Inspected the catalog, Room vertex packing and circuit lowerer. Sent the three guides together to DeepSeek through Pi for a newcomer reading. See design-review.md in sources.

### Why

We need a test for the affine row layout.

### What worked

The integer compute demo compiled. The two Wasm modules validated. The review called for a shear example, cost units, explicit tail ownership and a release rule.

### What didn't work

tools/far.sh run 'true' first reported “ssh: Could not resolve hostname uu: Name or service not known”. The authorized retry worked. A circuit tick(x,y) returning [x,y+dy] with dy zero, block 2 and pack points returned [1,1,3,3] for [1,2,3,4].

### What I learned

The time-kernel input in lower.ts uses loadAll even when the loop advances by two points.

### What was tricky to build

The matrix order changes at the shader boundary. Compare a shear and distinct adjacent inputs.

### What warrants a second pair of eyes

The matrix order changes at the shader boundary. Compare a shear and distinct adjacent inputs.

### What should be done in the future

Qualify the shared expression and execute both lanes.

### Code review instructions

Read the first worked example and compare with host/noise-figures.js lines 403 to 453 in F12-OS. Inspect the loadAll case in apps/circuit/src/lower.ts.

## Step 2: Check the emitted instructions and consumer

The shared expressions must survive both backends. The two lane loads now agree with the scalar inputs.

### Prompt Context

See the design review step above for the user request.

### What I did

In 65760e9 changed point input loads in the circuit lowerer. In 64592d8 recorded the sampler endpoints and multiplier, generated both ordered sums and added named row packing and cost choices. F12 scripts 02-build.mjs and 03-trial.mjs compile and consume both artifacts.

### Why

The shared expressions must survive both backends.

### What worked

The narrowed checkpoint r12572 passed six jobs on uu and bling. Mesa rebuilt 400 bytes matching the installed vertex program. The compiler emitted two buffers with 33 pages each. Two targets matched 6,349,284 reference bytes over 135 cases.

### What didn't work

The first catalog run reported TypeError: F.joints is not iterable. The joints collection is one object, while parts is an array of objects. Using the same traversal as the inventory fixed it.

### What I learned

X and Y require independent loads even when all six matrix coefficients are shared.

### What was tricky to build

The placement descriptor must track changing local positions as well as paint.

### What warrants a second pair of eyes

The placement descriptor must track changing local positions as well as paint.

### What should be done in the future

Compare identical poses on the laptop and keep the control when audio or image qualification fails.

### Code review instructions

Run node --conditions=ctk-source with the F12 renderer ticket script 02-build.mjs and the CTK root argument. Check sources/affine.txt in CTK-GRAPHICS-WASM and compare the vertex source against 10-room.vert.

## Step 3: Verify the generated dispatch on actual hardware

A correct placement still has to earn a place in the full renderer. This experiment led to a no-release decision.

### Prompt Context

See the design review step above for the user request.

### What I did

Generated the native call and typed writes in cc1080b. Ran scripts 09-mixed.py, 05-vector.py and 10-decision.mjs in F12-NOISE-RENDERER. The installed stage was rebuilt on uu with Mesa using the existing F12-GPU-VERTEX scripts 11 through 13. No CTK-FX directory turned up in git ls-files.

### Why

A correct placement still has to earn a place in the full renderer.

### What worked

Both draws matched direct triangles exactly. The measured plan chose scalar for the fixed batch both times. The fixed plan chose the vertex stage. No full-catalog resident cost exists. Targeted gate r12579 passed five drawing tests and eight circuit tests on both architectures and both type checks on x64.

### What didn't work

The initial live script failed with JSONDecodeError: Expecting value: line 1 column 1 (char 0). The browser probe identified EvalError on unsafe-eval. Used the existing browser.run test interface with the complete statement and kept CSP intact. The first short-buffer test returned None until .words() forced encoding. The first local service test used object arguments and reported “onto is an object, not a number”. With positional arguments the receiver refused the non-browser caller. During overlapping UI tests simple_thread.cc(59) reported “Check failed: success.” The browser restarted. See motionfatal and motionviews in notes/hw-runs.

### What I learned

Timing geometry alone favoured scalar in both orders. The live paired window was fastest but had a different number of voice calls. No screen or energy improvement can be inferred for a future release.

### What was tricky to build

The shader controls used identical meshes. Canvas instead assigned partial opacity to 66 circle pixels. GPU times overlap service times and must not be added.

### What warrants a second pair of eyes

The CPU times sum work across threads, and four instantaneous power readings cannot qualify energy. Verify the ordering of playback controls in 04-live.py.

### What should be done in the future

Use deterministic audio and pose replay together. Investigate thread creation failures before editor reload stress. Retain Fluid.

### Code review instructions

Read F12-OS commit 198e5f5 then the generation 26 motiondispatch, motionfixed and motionrun logs. Run 02-build.mjs with the CTK path before the trial generator and hardware scripts. See F12-NOISE-RENDERER/sources/decisions.txt.

## Step 4: Publish the three reviewed results

The three tickets closed with the production renderer unchanged.
The hardware checks and reader entry are in F12-OS 70f0800.
CTK 8c16c7f records the compiler decision and cc1080b contains the
generated driver call.

### Prompt Context

See the initial design review entry for the original request.

### What worked

One joint DeepSeek report review identified the different timing
boundaries. I checked the packet packing deltas against motionfixed
and the failed thread check against the Chromium source. The proposed
correction to the duplicated shift was numerically wrong. The
revision shows both sums. Each rendered HTML table passed the
headless structure check and all vault links resolved locally.
Published the three notes on go-go-parc main at d4554c4.

### Remaining requirements and next action

The F12 remains on generation 26. No candidate passed all gates.
Revisit live comparisons only with synchronized audio, deterministic
poses and a thread allocation trace.
