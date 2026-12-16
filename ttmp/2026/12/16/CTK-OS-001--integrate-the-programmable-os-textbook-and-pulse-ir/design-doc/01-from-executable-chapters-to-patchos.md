---
Title: From executable chapters to PatchOS
Ticket: CTK-OS-001
Status: active
Topics:
    - js
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://.gate.d/45-os.ts
      Note: Shared scheduler registration
    - Path: repo://os/pulse/os/kernel.ts
      Note: Broker quoted by two chapters
    - Path: repo://os/pulse/pulse/src/ctk.mjs
      Note: Verified DSP lowering
    - Path: repo://os/textbook/tools/ctk-entry.ts
      Note: Compile the reader from current workspaces
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T08:19:03.331279162-05:00
WhatFor: ""
WhenToUse: ""
---

# From executable chapters to PatchOS

## Your first hour

Start with a question. If I give a compiler permission to charge for a job, can a client trick it into writing the job's output over the billing file? Open `os/textbook/checks/10-capabilities.js`. The ACL case writes PROGRAM HELLO to the bill. The capability case can append a charge while denying an output operation. Both runs use the compiler. What changes is how it learns which object the client designated.

This is the purpose of `os/`. In `apps/` a language implementation decides how source becomes executable. Here a system also decides who may install that executable, what it may name, how it communicates, where it can run, and what survives a move. The book gives you small machines you can stop after one instruction. Pulse and PatchOS give you a working client of the compiler with a browser, workers, audio deadlines and persistent user state. Keep the distinction between a model and an enforcement boundary visible in every experiment.

Use a checkout of the OS branch with Node 24 and npm. From the root, install once and build these targets.

```sh
npm install
npm run build -w os/textbook
npm run build -w os/pulse
npm run os -w os/pulse
npm run workstation -w os/pulse
```

Open `os/textbook/dist/index.html` and choose chapter 10. Follow a sketch link into the bench. Compare the listing in the chapter with `lib/programs-10.js`. Then open `os/pulse/workstation/dist/patchos.html` and choose Service Lab. Simulate a scheduler policy and inspect its plan before installing anything. In Synth Studio audio needs a user gesture. Use trusted code and a disposable browser profile for experiments that change files. The desktop can run JavaScript with access to host objects.

### Where a change travels

```text
                one checkout + root lock
                          |
       +------------------+-----------------+
       |                                    |
 apps/wasm -- Mid -- run           apps/js -- hosted Wasm
       |                                    |
 book/tools/ctk-entry.ts             ctk-js-wasm/
       |                                    |
 browser bundle                  compiler workers
       |                                    |
 reader + chapter checks           PatchOS workstation
                                            |
                                  Pulse wire program
                                            |
                                  verifier -> Pulse SSA
                                            |
                                    Mid -> Wasm -> audio
```

In this diagram book means `os/textbook` and the desktop paths start at `os/pulse`. The shared toolkit supplies IR construction, operation definitions, SSA checks and lowering. Mid is a particular IR used by multiple compilers. A Wasm module is an executable artifact. Those three concepts have different validation requirements. For example, a well-formed SSA graph can still describe a write into an input region the author has no right to modify.

## The book as an executable specification

The migration input is the supplied programmable-os-workspace.zip. The publication unit is the book directory, with sibling handbook material retained as `hb/` inside the workspace. There are 24 entries in work/status.json, numbered 00 through 23, and 23 chapter check scripts. The preface has no matching check. The source of a diagram may be a generator even when its rendered SVG is present in Markdown.

- `plan.js` supplies order, slugs and parts. `build.js` intersects that plan with files under chapters and keys in work/status.json. A missing status can silently hide a finished chapter.
- `reader/renderer.js` handles inline markup and SVG. A walk marker calls a generator under figs. Frames carry an SVG and caption. The reader switches visibility as you advance.
- `sketches/<slug>/` supplies modules. The build collects source and metadata, orders by first use and resolves demo IDs against refs.js. `reader/reader.js` runs the interactive side. `harness/book-require.js` maps the same book: names for Node. It changes module resolution in its process, so run chapter checks in separate processes.
- `lib/wat.js` and `lib/machine.js` are the teaching assembler and machine. Keep them visible. Replacing them with the browser's engine would hide the stack that makes an instruction-level migration possible.
- `tools/ctk-entry.ts` imports decode, validate and translate from ctk-wasm. Its `lift(bytes)` uses the same WASM3 features at each stage and returns module, ir and features. The entry also exposes the toolkit, Mid verification and profiling, and instantiate. `lib/ctk.js` selects window.CTK in the page or evaluates the generated bundle in Node.

The build must produce the compiler first. Loading a sketch can itself load the compiler. A committed bundle would let the desktop use today's compiler while the book still taught yesterday's behavior.

```text
bundle entry with ctk-source as browser IIFE CTK
for chapter in plan order
    if published and file exists
        render text, figures and walks
        read sketch metadata and collect sources
        resolve references and preserve draft label
write dist/book.json
embed data, renderer, compiler and reader in HTML
```

### Follow one message

Read `lib/os4.js` with `checks/08-ipc.js`. A Postbox kernel owns endpoints, a run queue and process records. Each guest owns its linear memory. An endpoint's contract describes the message. An integer handle selects a slot in the caller's table. The same integer in the server can mean something entirely different.

```text
client            kernel                server
call(h,...) --->  resolve h
                  check contract
                  copy request  ------> recv
blocked                                 do work
resume     <----  copy reply    <------ reply
```

`send` waits for receipt. `call` also needs a reply. `reply_recv` combines answering with waiting for the next request. To study cost, inspect steps, crossings, messages and bytes in the result of `run()`. A lower crossing count need not reduce payload size. Chapter 9 layers files over this interface. Chapter 10 adds a rights mask in `lib/os5.js`.

```js
require('./harness/book-require.js')
const { Keys, R } = require('book:lib/os5')
const k = new Keys()
const bill = k.file('/sysx/bill', 'ada 3\n',
                    { compiler: 'rw' })
const charge = k.key(bill, R.WRITE)
```

This is the kernel constructing a grant. Pass the key through the keys array of `spawn` alongside an endpoint with SERVE. Guest `dup` requires DUP and intersects requested rights with the source mask. A typed handle field can transfer authority. Copying an integer into ordinary bytes cannot do that. When investigating a failed request, inspect the sender's entry, the contract and then the receiver's new entry. Keep the kernel's object reference out of guest data.

### Moving more than bytes

Chapter 17's `lib/os9.js` implements Courier. With linear ends a send gives up the end. A unique input holder lets channel state travel with it. With aliasing, the creating node retains the channel state. Look for the difference in link traffic. The model charges latency plus a per-byte cost and advances simulated time by events. Those measurements do not predict wall time in a browser.

Chapter 18's `lib/os9b.js` asks how to resume. Read the wc and tally cases in `checks/18-migration.js`. They share a function body. The destination can reuse its content while obtaining the other bodies.

```text
source                    destination
splitModule(code)
skeleton + body hashes -> identify missing bodies
send missing bodies    -> verify hashes, assemble
snapshot              -> validate frames against code
handle descriptions   -> bind locally or use a proxy
                          resume
```

A hash identifies code. It grants no permission to use a local file. The model's name-based rebinding is a particular policy. A capability-based successor should make the destination grant explicit. The teaching machine can serialize instruction positions, locals, open blocks, memory, globals and the value stack. A host engine hides its live stack. Its cooperative example moves between calls to tick. Compare the next observable output after a move with uninterrupted execution.

## Pulse as a second case study

Start at `os/pulse/pulse/src/model.mjs`. The outer directory is the application workspace. The inner one holds the DSP language. Read `verify.mjs` before changing `ctk.mjs`. The supported input to installCTK is the serialized Pulse program accepted by the wire decoder and verifier. Raw compiler graphs never cross this interface.

```js
const result = installCTK(wire)
const { source, mid, bytes, module } = result
const listing = source.toString()
```

The listing is passive inspection of an already built graph. To work on lowering alone, compose `verify(wire)` with `lowerToMid(verified)` and inspect the returned source, ir and shell. The shell holds Wasm module metadata needed for emission. Keep a verified value local. A WeakSet records which objects passed this verifier, so serializing and parsing one does not transfer that fact.

1. Decode the program. Reserve read-only input and write-only output. State declarations receive disjoint storage after the audio regions. Inspect PROFILE and analysis.mjs for state, bounds and work limits.
2. `buildPulse` constructs a toolkit module with p.const, arithmetic, region accesses, calls and bounded repeats. A block parameter receives the value passed along its incoming edge. The graph checker checks the typed, acyclic representation. The PulseType attribute follows replacement.
3. `lowerToMid` maps operations and control flow, attaches function signatures and invokes verifySSA and verifyMid. A conditional edge must receive the corresponding subset of arguments. Mixing the two lists can preserve arity while changing the sound.
4. `compileCTK` emits from a clone with origins retained, encodes Wasm and constructs a WebAssembly.Module. Inspect the preserved Mid alongside emitted operations. Compilation alone never starts the audio device.

### Find the owner of a bug

| Symptom | First file under os/pulse |
| --- | --- |
| Invalid region accepted | pulse/src/verify.mjs |
| Wrong sample after lowering | pulse/src/ctk.mjs |
| Edited JSX compiles differently | workstation/jsx.ts |
| Hosted Wasm fails to link | ctk-js-wasm/compile.ts |
| Service request has wrong shape | workstation/contracts.ts |
| Service lifetime or window exit | workstation/process.ts |
| Browser example assertion | workstation/check.ts |

The older desktop in `os/` inside Pulse is another consumer. Its output goes to dist/patchos.html. The current workstation goes to workstation/dist/patchos.html. Pulse's own editor goes to dist/pulse.html. Keep these names distinct when collecting evidence. A successful bundle proves that imports resolved. It cannot tell you whether a live audio device produced the expected samples.

## Implementation and review

Use private npm workspaces under os/* because the root already links apps and packages from a single lockfile. A second pnpm installation would preserve the old link layout and permit a second compiler. Leave the book CommonJS and Pulse ESM. Converting every sketch would also require changing the reader's loader. Use the published workspace import names and the ctk-source condition. Prefer the JS browser export where it covers the caller. The hosted compiler also uses internal JS lowering functions. Keep those dependencies explicit and review them when JS changes.

1. Import authored book content, checks, authoring helpers and handbook. Keep publication metadata. Omit generated dist, downloaded research material, transient renders and the old compiler bundle. Check dependency resolution from the workspace after npm hoists packages.
2. Import the tracked workbench from Pulse main fa05ab8, including all three builds. Preserve its roadmap and credit the source. Omit the old gitlink and ticket history. They remain available at that revision.
3. Declare compiler dependencies in both manifests so the gate can follow reverse dependencies. Register the original checks as workspace jobs. Include Markdown as a test input because assertions read the actual listings. Plan with `npm run gate -- plan checkpoint --base ab414dc`. Confirm both OS consumers appear. Request the checkpoint through gated and read the logs for any failure.
4. Review behavior. For the book compare the billing file and migration output, check chapter coverage and open the generated reader. For Pulse compare service simulations and DSP results, check type resolution, and build all pages. Avoid freezing generated compiler bytes. A chapter quoting an instruction count needs an explanation if the underlying algorithm changes.

### First extension for an intern

Trace the call to a file server before and after a process moves. Draw the holder table at each end. Choose whether an outstanding reply travels with the process or prevents a move. Write the smallest example that distinguishes those choices, then a second case where the receiver lacks the relevant grant. Start in a new sibling workspace if the experiment changes the semantics of a published example. Include the input, expected transcript and a gate check. Extract a shared library only once a second system needs the same rule.

### Later

- A shared process ABI needs a second compatible implementation and a decision on outstanding replies.
- A native OS needs its own boot, isolation and device design. The browser builds exercise hosted systems.
- Deployment and print publication have independent state and credentials. This migration builds local artifacts.
