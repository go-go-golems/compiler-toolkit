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
RelatedFiles: []
ExternalSources: []
Summary: "Native scratch memory, instructions and lifetime evidence for CTK-CL-016."
LastUpdated: 2026-12-15T21:06:28.769791789-05:00
WhatFor: "Review the checked in-process caller and reproduce the two-architecture experiments."
WhenToUse: "Before changing generated leaf code, the node addon or the scratch memory contract."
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
