---
Title: Native execution and integration diary
Ticket: CTK-HALIDE-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/halide/src/io.ts
      Note: Transfer loop over successive byte ranges
    - Path: repo://apps/halide/src/native.ts
      Note: Compile once and execute multiple images
    - Path: repo://apps/halide/test/native.test.ts
      Note: Native differential and buffer checks
    - Path: repo://packages/run/src/native/wasi-host.c
      Note: Short transfer semantics
ExternalSources: []
Summary: Native image execution, runtime integration and measured validation.
LastUpdated: 2026-12-14T00:39:19.585721928-05:00
WhatFor: ""
WhenToUse: ""
---

# Native execution and integration diary


## Step 1 — Choose the native interface

The two tickets start at `2543d3b`. I created separate worktrees for the implementations and a clean third checkout for integration. My part of the compiler is the boundary between a scheduled image kernel and the native host. The image compiler diary covers the other side of the boundary.

### Prompt Context

**User prompt (verbatim)**

> ok, create 2 docmgr tickets, and for each: Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then implement in parallel, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Design, deliver and implement the multi-stage image and recursive logic compilers concurrently after the guides are uploaded.

**Inferred user intent** Establish which existing toolkit components suffice when these applications have real memory and execution requirements.

### What I did

- Created CTK-HALIDE-002 and CTK-MK-002 with `docmgr ticket create-ticket`. Installed all workspaces with `npm install --offline --no-audit --no-fund`.
- Inspected `packages/run/src/native/instance.ts`, `packages/run/src/run/native.ts` and `packages/run/src/native/wasi-host.c`.
- Probed `mid.program()` through `node --conditions=ctk-source --input-type=module`. Importing `fd_read` produced handle 0. Declaring `filter` next produced handle 1. The probe found `MidControl`, `buildWasiHost`, `compileNative` and `runNative` as functions.

### Why

A persistent native instance exposes scalar calls over pipes. Calling a setter and getter for each pixel adds one process round trip per element. The existing WASI command runner accepts an entire input buffer, uses a fresh instance on each call and lets us keep the compiled shared object for the session. This addresses image transfer without extending the shared runtime.

### What worked

The local npm cache supplied all 36 packages per worktree. The toolkit has typed labels for loop-carried byte offsets and a program builder that assigns import handles before local functions.

### What didn't work

No blocking failure in setup. npm warned that esbuild's installation script lacks approval. It is unnecessary for these source-mode applications.

### What I learned

The host's `rw` deliberately stops a read after one successful system call. A short read is a valid partial transfer. The compiled entry point needs a loop advancing the data pointer and reducing the bytes left.

### What was tricky to build

The memory layout has to agree across two independent implementation tasks. Bytes 0–7 form a WASI iovec and bytes 8–11 hold the count. Input starts at 12. The compiler aligns output before allocating scratch. Only the frontend needs to know those offsets.

### What warrants a second pair of eyes

Check exact byte counts on input and output, signed coefficients, short reads and the lifetime of the compiled file. A test spanning several pages will exercise larger transfers.

### What should be done in the future

Exercise the same compiled module with different input buffers and compare the pixels to independent fixture values. Measure compile costs separately from execution including host startup.

### Code review instructions

Start in `packages/mid/src/program.ts` at `importFunction` and `declare`. Read `MidControl.branchOut` and `rw` in the native WASI host before inspecting the planned `apps/halide/src/io.ts`.

### Technical details

The command entry point has signature `_start() -> ()`. It calls `fd_read` on standard input, calls the parameterless filter and calls `fd_write` on standard output. Each import returns an errno. The data format is one byte per input pixel and either two or four little-endian bytes per output pixel. The existing runner captures at most 256 MiB on stdout and defaults to 60 seconds per process.

## Step 2 — Emit a complete byte transfer and test the native command

The [compiler guide](../design-doc/01-compiling-a-shared-image-pipeline-to-native-code.md) was checked in as `b716f91`. I uploaded both design documents before starting implementation. The Halide upload reported `OK: uploaded CTK-HALIDE-002 Compiling Shared Image Pipelines to Native Code.pdf -> /ai/2026/12/14/CTK-HALIDE-002`. This records cloud delivery.

### Prompt Context

See Step 1 for the user request and goal. My task here is to connect the mixed image schedule to Linux x64 and Arm64 via one code path.

### What I did

Added `importIO` and `emitIO` to `apps/halide/src/io.ts`. Reused `MidControl` to construct one loop per direction and one trap block. Added a session around `compileNative` and `runNative`, declaring the native toolchain as an input to the existing Gate suite. Tests use the directional, asymmetric and impulse fixtures. They also request a multi-page image to exercise the loop with nonzero input offsets.

### Why

Calling `runNative` for each frame adds a process launch. It also gives every invocation private linear memory. The compiled artifact can be reused without storing frame-specific state. The two existing CTK native APIs supply the shared runtime cache and command execution. We do not need a custom protocol or changes to the host.

### What worked

`node --conditions=ctk-source ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/scripts/10-io.mjs` ran `verifyMid` on an identity kernel with the generated transfers. The import and export order was `fd_read, fd_write, filter, _start`. The verified command had 55 Mid values.

### What didn't work

No failure observed in the builder probe. Test execution awaits the image kernel lowerer. The entry-point probe alone does not check native execution.

### What I learned

`runNative` returns a byte view. Constructing an Int32Array directly from a Uint8Array would convert each byte numerically. Copying the actual span and using its buffer preserves little-endian words, including negative direction responses.

### What was tricky to build

A successful read can deliver fewer bytes than requested. The loop carries both address and remaining count, branches to the next stage on an exact transfer, and traps on an I/O error, zero progress or an impossible count. The host also checks that the command returned exactly one output image.

### What warrants a second pair of eyes

Check output element width against the layout used by `mid.ts`. Review resource lifetime through compilation failures and caller `finally` blocks.

### What should be done in the future

Compare scheduled, native and independently generated pixels before timing. The test matrix includes a last-pixel impulse on an otherwise full image so a short transfer cannot silently pass through zero filling.

### Code review instructions

Trace the two `transfer` calls in `emitIO`. Follow the count at address 8 through a partial read and check the next address. Inspect the negative expected value obtained by moving a single impulse.

### Technical details

The input count for the unsigned test is 258 squared, exceeding one Wasm page by the halo around the 256 squared output. Its unsigned result fills two pages. The impulse's signed coefficient changes from 5 to −3 when the image is reversed.

## Step 3 — Check the common layout and plan verification

Commit `379ca5b` added the command and native tests. Commit `c05bfef` introduced the image compiler’s rectangle helpers. I replaced the initial host-side size calculation with `area` from that shared module.

### Prompt Context

See Step 1. The integration needs to use the same image contract throughout the host and compiler.

### What I did

Inspected the compiler’s use of `IO_BYTES` and the dependencies of the `mid` node, then checked the exports of a minimal compiled image.

### Why

Repeating the rectangle formula makes it easy to accidentally use an absolute endpoint for a size when the input has a negative origin.

### What worked

`node --conditions=ctk-source -e "import { compile } from '@go-go-golems/ctk-halide';const g=compile({width:1,height:1}); console.log(g.names, g.get('mid').module.exports)"` returned the expected program with `filter` at index 2, `_start` at 3 and memory 0. Both transfer imports come first.

### What didn't work

The first `npm run -s gate -- plan checkpoint --base 2543d3b` reported `error: unable to create temporary file: Read-only file system` followed by `error: apps/halide/package.json: failed to insert into database`. Gate needs the shared Git store to fingerprint uncommitted changes in a linked worktree. The same command with permission to access the shared store succeeded.

### What I learned

Gate attributed the lockfile change to `apps/halide`. The preliminary plan showed 68 demands, including workspace tests for other clients.

### What was tricky to build

The original documentation describes result type selection using a magnitude bound. The native session must use precisely the constructor the compiler selected even if all actual outputs happen to be positive and small.

### What warrants a second pair of eyes

A mixed schedule omits storage for the blur and derivative while retaining the producer. Check the scratch size representation and first and last output rows.

### What should be done in the future

Measure typed outputs with the CPU reservation and record the final plan on the integrated branch.

### Code review instructions

Inspect `layout`, `address` and the two calls to `area`. Compare `buffers.outputBytes` against the host's output size check.

### Technical details

Memory starts with the iovec, then a byte input and an aligned output. Each materialized non-output stage has its own scratch span. The element width comes from the absolute-sum analysis.
