# PatchOS roadmap

[Project overview](README.md) · [Current application design](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-022--executable-ctk-javascript-windows-for-patchos/design-doc/01-compiling-and-mounting-react-applications-through-ctk.md) · [Implementation diary](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-022--executable-ctk-javascript-windows-for-patchos/reference/01-diary.md)

## The goal

A musician should be able to open a sequencer, change how it generates notes, build a new control for it, save the result as an application and send the package to someone else. A developer should be able to select any of those controls and find the handler, the messages it sent and the code that ultimately ran. Both workflows should work offline.

The desktop supplies windows, storage, graphics, audio and the service broker. Applications supply programs and declare which services they want. The compiler toolkit (CTK) makes those programs executable and inspectable. Keeping the boundary visible is a design requirement. If an application can issue a request, its author should be able to find out which window issued it, which service received it and what happened.

## Where the six-part UI plan stands

[PATCHOS-022](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-022--executable-ctk-javascript-windows-for-patchos/index.md) introduced the JavaScript application path. [PATCHOS-023](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-023--run-multi-file-ctk-javascript-apps-and-inspect-async-service-calls/index.md) integrates the compiler's language features into the workstation. [PATCHOS-024](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-024--migrate-workstation-applications-to-ctk-js/index.md) moves Music Player, Browser, Files and the two document editors through the same compiler and package lifecycle.

| Area | Delivered in the workstation |
| --- | --- |
| Browser compiler | Worker-based JSX transformation, named projects and file-local diagnostics. |
| Executable format | File-qualified bytecode, source positions, linkage and source comparison on import. |
| UI server | One package path for declarative views and executable React programs. The host provides shared editors, listings and surfaces. |
| Process lifecycle | Window and service owners, grant revocation, cancellation, restart and cleanup. |
| Inspector | Request links, source, bytecode, ign, active and suspended wall time, recorded locals and cooperative async stepping. |
| Language | Text Lens exercises modules, classes, async functions, async generators and for-await loops. |

## Current integration

The workstation pins CTK main at [`1a6f87b`](https://github.com/go-go-golems/compiler-toolkit/commit/1a6f87b) including [PR #88](https://github.com/go-go-golems/compiler-toolkit/pull/88) and [PR #87](https://github.com/go-go-golems/compiler-toolkit/pull/87). The browser entry and Wasm backend supply the functionality previously added by source rewrites. Pulse asks for `keepOrigins: true` during emission.

Inventory's Load calls `storage.resolve` and `storage.readText`. The [observed trace](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-023--run-multi-file-ctk-javascript-apps-and-inspect-async-service-calls/sources/screenshots/inventory-load.png) contains separate request IDs and one action root with the same window owner. Text Lens demonstrates nested calls across module boundaries.

## Browser-hosted WebAssembly

- [PATCHOS-033](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-033--browser-wasm-compilation-for-ctk-javascript/index.md) lowers every translated function to a Wasm body. A checked subset also gets an integer export.
- [PATCHOS-034](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-034--persistent-wasm-sessions-for-the-patchos-desktop/index.md) links the compiled code into application windows, background services and isolated policy simulations. React and OS calls remain host operations.
- [PATCHOS-035](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-035--inspect-ctk-compiler-passes-and-measure-webassembly-execution/index.md) connects compiler passes, emitted instructions, live counters and downloads to source selection. The [raw timings](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-035--inspect-ctk-compiler-passes-and-measure-webassembly-execution/sources/02-compare.json) compare the original ign interpreter with the generated code.

## Completed workstation milestones

All launcher entries now come from packages. The desktop still owns React rendering, shared widgets, browser resources and review of requested permissions. Trusted application code runs in the desktop realm.

### [PATCHOS-025](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-025--desktop-graphics-terminal-and-settings-in-ctk-js/index.md) · Graphics and desktop tools

[Paint](workstation/apps/Paint.jsx), Image Viewer, Terminal and Settings use the UI service. Paint owns a canvas and records the touched tiles for undo. The [walkthrough](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-025--desktop-graphics-terminal-and-settings-in-ctk-js/log/01-implementation-diary.md) traces a PNG through editing, export and a fresh workspace restore.

### [PATCHOS-026](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-026--self-hosting-multi-file-app-studio/index.md) · Multi-file App Studio

[App Studio](workstation/apps/Studio.jsx) can edit itself, verify a package, preview a separate generation and install after review. The [walkthrough](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-026--self-hosting-multi-file-app-studio/log/01-implementation-diary.md) includes a failed build in an imported file and an offline synth package transfer.

### [PATCHOS-027](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-027--inspection-debugging-and-process-supervision/index.md) · Inspection and supervision

[System Inspector](workstation/apps/Inspect.jsx) and [IR Studio](workstation/apps/IR.jsx) are compiled tools. A headless [service](workstation/apps/Pictures.js) exercises explicit imports, cross-owner requests and restart. The [release diary](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-027--inspection-debugging-and-process-supervision/log/01-implementation-diary.md) records source stepping, the size cost of probes and the Slop verification.

### Live services and the coding agent

- [PATCHOS-028](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-028--slop-actor-actions-and-model-calls-for-patchos/index.md) adds a live Slop build, visitor-scoped project storage and one-shot text and JSON calls. The offline release still builds applications locally.
- [PATCHOS-029](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-029--persistent-agent-sessions-and-streaming-turns/index.md) connects persistent threads, model selection, streaming, approvals and cancellation to the owner of a PatchOS request.
- [PATCHOS-030](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-030--a-coding-agent-with-one-eval-tool-for-patchos/index.md) implements Coding Agent as an editable CTK application. One approved `eval` tool stages edits, queries the compiler and links to System Inspector. Preview and Studio are explicit user actions.

## JavaScript support

The [CTK JavaScript guide](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/js/README.md) explains the execution path. The [language roadmap](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/js/ROADMAP.md) links to each ticket and its runnable examples. The links below open the designs on CTK’s main branch. The pinned compiler includes host implementations for all six.

| Priority | Ticket and design | What an application gains |
| --- | --- | --- |
| Critical | [CTK-JS-ASYNC-001](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) | Await service replies inside ordinary try, catch and finally blocks. |
| Critical | [CTK-JS-MODULES-001](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/12/CTK-JS-MODULES-001--es-modules-and-dynamic-import/design-doc/01-link-and-evaluate-javascript-modules-in-a-browser-package.md) | Split code across files with import, export and dynamic import. |
| High | [CTK-JS-CLASSES-001](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/12/CTK-JS-CLASSES-001--classes-inheritance-super-and-private-fields/design-doc/01-compile-class-bodies-and-preserve-receiver-semantics.md) | Extend a base model, call super and keep private state. |
| Medium | [CTK-JS-GENERATORS-001](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/12/CTK-JS-GENERATORS-001--generators-and-yield/design-doc/01-resume-generators-through-next-throw-and-return.md) | Generate score events lazily and receive values through yield. |
| Medium | [CTK-JS-ASYNC-ITER-001](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/12/CTK-JS-ASYNC-ITER-001--async-iterators-and-for-await/design-doc/01-consume-and-produce-asynchronous-iterators.md) | Consume asynchronous streams with for await and close them on early exit. |
| Medium | [CTK-JS-TEMPLATES-001](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/12/CTK-JS-TEMPLATES-001--tagged-template-literals/design-doc/01-preserve-template-identity-and-tag-receivers.md) | Use tagged templates for formatting and component libraries. |

The compiler's browser bundle test exercises all six in one package. PatchOS now compiles verified CTK-JS programs to browser-hosted Wasm. Pulse emits Wasm independently for audio.

## Later

- Builder and eval workers use opaque origins. Running untrusted React applications still needs an execution boundary for the UI server.
- Arbitrary synchronous instruction stepping needs cooperation from compiled bodies and renderer scheduling.
- Independent developer acceptance and full handbook conformance remain outside this prototype. Dynamic Action inputs still require runtime checks.

- Measure complete application interactions before extending integer specialization. The current benchmark isolates two closure bodies.
- General npm acquisition and network imports need a package trust and distribution policy.
- BigInt, additional syntax and broader compatibility should follow concrete application requirements.
