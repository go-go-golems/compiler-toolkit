---
Title: Window diary
Ticket: CTK-CL-016
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/run/src/native/build.ts
      Note: Runtime-free assembly and the Node-API loader
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Static range proof and private image lifetime
    - Path: repo://packages/run/src/native/window.c
      Note: Native ABI checks and borrowed buffer
    - Path: repo://packages/run/src/native/window.ts
      Note: Public fixed-memory entry point
    - Path: repo://packages/run/test/window.test.ts
      Note: Typed views, negative cases and repeated release
ExternalSources: []
Summary: Native scratch memory, instructions and lifetime evidence for CTK-CL-016.
LastUpdated: 2026-12-15T21:06:28.769791789-05:00
WhatFor: Review the checked in-process caller and reproduce the two-architecture experiments.
WhenToUse: Before changing generated leaf code, the node addon or the scratch memory contract.
---

# Window diary

## Step 1 — Test whether a generated leaf can own only its code

The original transport experiment bound each generated module directly to a Node addon. Node retains loaded addons, so I measured a separate object lifetime. One addon opens a compiler-owned ELF image, calls its exported function and immediately closes it. The check asks the dynamic loader if it still has that image.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement the Run part of the agreed design at `0c908f6`, including the verification and lifetime obligations of the caller that runs inside Node.

**Inferred user intent** Prove that language-specific decisions can remain in the frontend. Expose a useful calling convention to any compiler constructing the same restricted Mid program.

### What I did

- Ran `npm install --offline --ignore-scripts` in `/tmp/ctk-cl-016-window` and added this diary with `docmgr doc add --ticket CTK-CL-016 --doc-type log --title "Window diary"`.
- Read the guide, transport probes, Run ABI and native preparation passes. The x64 and AArch64 selectors both implement signed high multiplication.
- Built `scripts/10-image.mjs` and `scripts/10-image.c` as a small experiment. One function computes the high signed half of −2 × 2. The compiler emits assembly and the system compiler links with `-nostdlib -Wl,-z,defs`. A typed array was already covered by the preceding experiment, so this check uses a single stack word.
- Linked `gate/60-window.ts` and ran the local and remote Gate commands below.

### Why

Calling the general guest instantiation function would reserve linear memory, register global pointers and install signal handlers in Node. Linking without any guest runtime turns an unexpected dependency on a trap helper into a link failure. The ABI already contains the one entry and memory context this operation needs.

### What worked

Gate on tree `8f6394d49ac2586e` passed locally. Request `r7674` on `765e1297981d0e03` passed on uu and bling. The high half was −1, and `dlopen(IMAGE, RTLD_NOW | RTLD_NOLOAD)` found no mapping after `dlclose`.

### What didn't work

- A search including `packages/mid/src/types.ts` returned `rg: packages/mid/src/types.ts: No such file or directory (os error 2)`. The declarations live in `program.ts`, `module.ts` and `ir.ts`.
- `npm run -s gate -- plan test --base 0c908f6 --suites cl/window-image-probe` first returned `gate: Command failed: git -C /tmp/ctk-cl-016-window add -A`, `error: unable to create temporary file: Read-only file system`, `error: package-lock.json: failed to insert into database`, `error: unable to index file 'package-lock.json'`, `fatal: updating files failed`. I repeated the same command with permission to access the shared Git object store. It planned two demands.

### What I learned

The backend can emit a self-contained memory leaf with its usual ABI v4 array entry on both targets. No host setup callback is necessary.

### What was tricky to build

The module descriptor exports the entry indirectly. The calling convention loads the base from the module context before invoking the selected function. The probe clears that pointer before closing the library.

### What warrants a second pair of eyes

The proof for one generated function is small. The production implementation must check every function that can be selected and the actual view supplied on each invocation.

### What should be done in the future

Add the production call, double-check the prepared Mid operations, and exercise one compiled image through 4,097 independent loads. This exceeds `MAX_INST` in `host.c` by one.

### Code review instructions

Read `scripts/10-image.mjs` for the input and linker flags, then follow the descriptor call and release check in `scripts/10-image.c`. Compare that path to the existing instance setup in `packages/run/src/native/runtime.c`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/60-window.ts
npm run -s gate -- test --here --base 0c908f6 --no-supersede --suites cl/window-image-probe
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 0c908f6 --no-supersede --suites cl/window-image-probe
```

## Step 2 — Link and call a verified scratch prefix

The first full Run path compiles a private copy, proves that each load and store fits a per-function word count, and calls the resulting code in Node. The Lisp compiler supplies only Mid and a width vector. The caller keeps its own array and can reuse it as soon as the operation returns.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Keep the pointer lifetime and ELF ownership in Run. Leave all decisions about the meaning of the words to the frontend.

**Inferred user intent** The same primitive should serve an arithmetic driver and the new compiler.

**Commit (code)** `7947d58` — isolate the lifetime experiment. The following entry records the implementation commit.

### What I did

- Extended the probe to check `napi_wrap`, type tags and non-shared backing buffers. A private tagged holder round-tripped, and `napi_is_arraybuffer` distinguished ordinary and shared buffers. Local Gate on `27a2203b4512c0cc` passed.
- Kept the existing path to `compileMid`. Extracted `assembleSo` from `compileToSo` so the ordinary host and the restricted loader share assembly and system compiler invocation. The restricted link resolves every symbol in the leaf image.
- Applied the operation and module checks before lowering, then on the private Mid left by native preparation. Kept backend verification enabled. Disabled vectorization to keep the memory proof scalar. Reused Mid's integer opcode lists and trapping set, including the separate high-multiply and overflow sets.
- Moved C context offsets and the memory page size to `runtime.h`. Built the loader once per Node environment using `ccTo`. Every image gets a private directory and a distinct basename. The image is opened locally and its file is removed while the loader still owns its mapping.
- Tested two exports in reverse definition order. The dispatcher branches on the high bits, switches on the low bits and writes the signed high or low product through a nonzero base and offset.

### Why

A synchronous call can use a typed array directly if the entry cannot trap, call out or reach outside the proved range. The public operation never accepts an arbitrary library path. A trusted frontend still owns progress and stack use. No separate protocol, guest instantiation or additional runtime dependency is needed.

### What worked

The first Run check on `b68290cde657833a` passed locally. The same suites in `r7677` passed all 19 items on `30f73c464b5d88b2` including 13 Run tests per checks mode on each host, type checking and the updated probe. Both targets handled all switch cases, out-of-range selectors, a negative input, the high product and the short-view rejection.

### What didn't work

No failed implementation request in this step.

### What I learned

The x64 jump table expression emitted as an absolute address enters the relocation-aware read-only segment. In `packages/backend/src/x64/module.ts`, the emitter's `rodata` field refers to the `relro` list. Neither local job emitted a relocation warning.

### What was tricky to build

Function indices determine both the native entries and the required lengths. The order of the exported names cannot establish either. A count vector copied once into the handle also prevents subsequent mutations by the caller from weakening the bound. The byte offset of the view is already included in the pointer returned by Node-API.

### What warrants a second pair of eyes

Check the interval in `window.c` between writing the base and clearing the header. It must remain free of callbacks, allocations and runtime imports. Check that changing a Mid plan cannot sneak a dynamic operation into the final code.

### What should be done in the future

Exercise malformed plans, detached and shared views, repeated releases and simultaneous images. Plant a fault in the new checks to verify that the negative cases fail for the expected reason.

### Code review instructions

Begin with `packages/run/test/window.test.ts`, then read `window.ts`, `window-image.ts`, `window.c` and the shared ABI definitions in `runtime.h`.

### Technical details

```sh
npm run -s gate -- test --here --base 0c908f6 --no-supersede --suites cl/window-image-probe
npm run -s gate -- test --here --base 0c908f6 --no-supersede --suites typecheck/packages/run,test/packages/run,cl/window-image-probe
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 0c908f6 --no-supersede --suites typecheck/packages/run,test/packages/run,cl/window-image-probe
```

## Step 3 — Count mappings and exercise failures at both boundaries

The new tests check Linux executable mappings independently of the loader's own bookkeeping. A successful `close()` must remove the final mapping even when JavaScript still holds the closed object. The caller uses that same method when retiring a compiled unit.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Verify the exact safety properties of the synchronous path and show that an actual release error is detected.

**Inferred user intent** A long-lived session must be able to outlive earlier host limits and repeatedly replace code without growing a native registry.

**Commit (code)** `d6340be` — expose `nativeWindow`, verify generated accesses and bind an image to the synchronous ABI.

### What I did

- Added `scripts/11-views.mjs`. It checks that the count of executable image mappings in `/proc/self/maps` increases by one, that shrinking a buffer invalidates its tail view and that growing the same buffer restores the view. Transferring the backing store detaches it. The final count returns to baseline.
- Exercised 4,097 independent load, invoke and close operations against one assembled image via `withWindowImage`. Retained the count in caller-owned memory between calls. Separately linked two versions of a module, closed the first and invoked the second.
- Tested negative and fractional indices, NaN, infinity, an out-of-range integer that would wrap to zero in u32, unsigned and shared arrays, detached storage, a forged length property, forbidden module state, a wrong signature and a wrong return, unsupported operators, high and negative offsets, dynamic addressing and a sparse switch. One custom Mid plan moves a valid store beyond the declared prefix after the ordinary optimizations.
- Added an explicit native export index and kind check. `scripts/12-descriptor.mjs` deliberately reaches the private addon using known local compiler output. It supplies a version mismatch, a non-exported function, a scalar signature, the wrong function count and an oversized width. Every refusal must release its mapping. The test then opens a valid leaf, mutates the supplied widths, verifies the original bound and closes the handle.
- Related the five implementation and test files with `docmgr doc relate --doc`. Kept the experiment configuration and evidence in the ticket.

### Why

An invocation counter cannot show that a library was unloaded. Even an image repeatedly opened at the same name can continue to work while a lost handle keeps its code mapped. Testing the actual mappings immediately after closing and also comparing two independently compiled images distinguishes these outcomes.

### What worked

The view probe passed locally on `abfa0c4c997a1b08`. The expanded Run suite passed on `87d4b0867fe153d3`. After restoring the planted fault and adding descriptor checks, the complete local request passed 12 items on `a850f579c7dbd75a`. Remote Gate `r7692` passed all **23 items** on `8c40905d204ec64e`. Run passed **19 tests in each checks mode on each host**, including the seven new tests. Both hosts passed the three native probes. Type checking passed on uu.

The Gate test-file records on uu were 1,553 ms with checks off and 1,543 ms with checks on. Each mode completed the repeated image exercise in about 566 ms. These are enforced test costs under the scheduler. The compiler benchmark remains a separate timing request.

### What didn't work

- `sed -n '1,115p' packages/mid/test/plan.test.ts` reported `sed: can't read packages/mid/test/plan.test.ts: No such file or directory`. The actual plan customization examples are in `packages/mid/test/opt.test.ts`.
- I temporarily replaced `dlclose(w->image);` in `release` with a comment. `npm run -s gate -- test --here --base 0c908f6 --no-supersede --suites test/packages/run` on `24f749d9e723ce3e` failed as intended. It reported `checks-off 17 (2 failed), checks-on 17 (2 failed)`. In the log for `7c0c79-j2`, the first close left `2 !== 1` mappings and closing one independent image left `4 !== 3`. I restored the exact statement and verified its file diff was empty before tightening the separate descriptor checks. The planted leak was never committed.

### What I learned

The physical view length is essential even when the backing buffer is large enough to contain the requested prefix. A caller can present a shorter subarray and shadow its JavaScript length property. Node-API reports the actual count and byte offset. The C checks caught both short subarrays and invalidated resizable views.

### What was tricky to build

The addon's lifetime differs from the lifetime of any one image. The observer counts only executable mappings of private `.so` files. The `.node` module stays loaded and supplies future handles. The tests keep a signed word in host memory and increment it once per load, so an implementation that failed to invoke the function would also fail.

### What warrants a second pair of eyes

The trusted input is a compiler-built Mid program. The loader cannot make hostile machine code safe. Any change allowing calls, address calculations, vector accesses or unbounded native recursion would require a new argument for safety before extending the instruction set.

### What should be done in the future

The coordinator will run the integrated checkpoint against the Lisp lowering, pool ownership and callback tests. Reuse the supplied probes if changing the Node header setup or the descriptor ABI.

### Code review instructions

Start with `packages/run/test/window.test.ts` and compare the two mapping tests to `sources/15-planted-leak-local.txt`. Follow `scripts/12-descriptor.mjs` into `valid` and `release` in `window.c`. Read `sources/16-complete-remote.txt` for both architectures and `sources/16-window-file-x64.txt` for the seven test names and costs.

### Technical details

```sh
npm run -s gate -- test --here --base 0c908f6 --no-supersede --suites cl/window-views
npm run -s gate -- test --here --base 0c908f6 --no-supersede --suites typecheck/packages/run,test/packages/run,cl/window-image-probe,cl/window-views
npm run -s gate -- test --here --base 0c908f6 --no-supersede --suites typecheck/packages/run,test/packages/run,cl/window-image-probe,cl/window-views,cl/window-descriptor
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 0c908f6 --no-supersede --suites typecheck/packages/run,test/packages/run,cl/window-image-probe,cl/window-views,cl/window-descriptor
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7692 test/packages/run@x64 --tail 400
```

### Delivery

**Commit (code)** `40096b4` — verify export indices in the addon, exercise the static and runtime bounds and prove mapping release beyond the previous host slot count.

`docmgr validate frontmatter` and `docmgr doctor --ticket CTK-CL-016 --stale-after 30` passed. I ran `npm run -s gate -- unlink` to remove only the local `60-window` link. `git diff --check 0c908f6..HEAD` was clean. The coordinator owns integration, the combined checkpoint, the report and the upload.
