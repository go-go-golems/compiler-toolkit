---
Title: Measured decisions for lowering, sessions, browser inspection and terms
Ticket: CTK-ARCH-001
Status: active
Topics:
    - tooling
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/elixir/examples/demo.ex
      Note: Term sharing fixture
    - Path: repo://apps/workbench/src/js/compiler.ts
      Note: Browser consumer
    - Path: repo://ttmp/2026/12/13/CTK-ARCH-001--architecture-experiments/scripts/02-session.mjs
      Note: Stage measurements on uu
    - Path: repo://ttmp/2026/12/13/CTK-ARCH-001--architecture-experiments/scripts/03-architecture.test.ts
      Note: Executable boundary checks
ExternalSources: []
Summary: Decisions for JS lowering and stage ownership, browser inspection and the next Elixir runtime experiment.
LastUpdated: 2026-12-13T10:56:55.788372848-05:00
WhatFor: Scope shared code using the first three working examples.
WhenToUse: Before changing JS lowering, adding session APIs or sharing RTQ.
---

# Measured decisions for the next compiler changes

[Question and protocol](01-deciding-which-compiler-apis-to-share.md) · [Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Implementation log](../log/01-design-diary.md)

Base `39f7e27`. These conclusions cover the TJS fixtures below, the Typed gcd project, trusted JS sources accepted by the existing browser compiler, the two pinned JS drivers and the Ex term example. The experiments live in this ticket. No public toolkit API changed.

## Keep the JS lowering table in the app

The [four functional comparisons](../scripts/03-architecture.test.ts) and the typecheck passed on uu in [r4877](../sources/arch3.txt). The [job log](../sources/arch3-results.txt) includes the actual graph, origin, browser and documentation observations.

| TJS case | What the existing compiler needs | What a reusable dispatcher can supply |
|---|---|---|
| `int32_add` | Two mapped operands and the Mid opcode table in `whole.ts:2136` | Value, target builder, lowered operands |
| `untag_int32` | Smi and cold HeapNumber branches, a result block parameter and frame-aware bailout in `whole.ts:1941` | The same three arguments plus a source block map |
| `named_load` | Image key, feedback-vector site, inline-cache plan, call and exceptional exits in `whole.ts:2023` | Mapping and origin only. The app selects the miss path. |

The fixture uses **real TJS** as input and a deliberately small target with observable operations. Both the local loop and `tk.lower` used one typed handler table. One file changed to add the property case. Neither path required a JS-specific argument in the toolkit. Both preserved the source of all five operations including return. A getter returning 21 ran once and produced 42. A throwing getter reached the caller as the same exception with no resume. A getter returning 2.5 ran once and delivered `{pc:1, values:[2.5]}` to the guard exit. This measures the transfer contract. Native stack unwinding and running the generic continuation belong to the real JS compiler tests.

The simpler shared driver already handles φ fixups and conventional CFG branches. The second fixture used `jump(resume.to(value))`. The driver asked for a `jump` case. Both Ign and Ex depend on edge arguments. A complete driver would also need outgoing block selection after a case splits control. Keep JS runtime decisions local, particularly the difference between an ordinary miss that can call a getter and a speculative data miss that must bail without calling it.

For 03, start with an object of handlers closed over the existing per-function state. Type the builder and return values at the boundary. TJS registers whole-program operations dynamically, so the fixture widens its source IR at that single boundary. For 04, first try a shared edge transfer on an actual Ex and JS lowering. Adding a new dispatcher today would leave two places with incomplete control-flow handling.

```ts
const cases = {
  int32_add: (_v, b, [x, y]) => b['i32.add'](x, y),
  untag_int32: (v, b, [x]) => unboxInt32(b, x, v.args[1], exits),
  named_load: (v, b, [o]) => loadAtSite(b, o, v, access, exits),
}
```

This is the proposed JS call shape. The [executable cases](../scripts/03-architecture.test.ts) use `plus`, `guard` and `miss` as observation points.

## Retain stages for a specific session

The Typed project compiled `gcd(1071, 462)` to a listing using r0, then O2. Its evaluator returned 21 for both. Project and r0 ran once. Optimization, RV32 selection, machine emission, image and listing ran twice. Keep `tk.graph` for 05. An additional session invalidator would repeat a mechanism that already works.

The [JS experiment](../scripts/02-session.mjs) puts one dependency on the existing `tierUpOnEntry` option. This is an inlining policy for cold callers. It does not tune the callee-size limit. Every request compares training and execution output with Node. Each fresh request starts a graph. Session requests reuse the graph until the sequence ends. The small workload requests Wasm, toggles policy and requests Wasm again, then native. A second sequence reverses the targets. The two larger workloads exercise the edit with Wasm only. JS uses the repository’s Wasm and native emitters.

The following numbers come from one cold process for each row on uu x64, with each process executing the whole request sequence. Each row sums stage times in milliseconds rounded by the script. Peak RSS is the Node process high-water mark in MiB. These observations include JIT warmup, execution and collection, so they establish reuse and cost on these examples. More runs would be needed to estimate a speedup.

| Fixture | Graph | Stage total (s) | Peak RSS (MiB) | Observable output |
|---|---|---:|---:|---|
| Twice loop, six requests | Fresh | 34.609 | 2,723 | `9900` |
| Twice loop, six requests | Session | 28.348 | 1,829 | `9900` |
| React SSR, 20 rows, two requests | Fresh | 67.557 | 5,184 | `5179 2944188655` |
| React SSR, 20 rows, two requests | Session | 65.596 | 5,104 | `5179 2944188655` |
| Acorn on React, two requests | Fresh | 166.098 | 7,952 | SHA-256 prefix `c8abdf9569` |
| Acorn on React, two requests | Session | 156.910 | 7,916 | SHA-256 prefix `c8abdf9569` |

**A failed large input matters here.** [r4864](../sources/ctkarch1.txt) completed the [first four rows](../sources/ctkarch1.jsonl) before the Acorn driver parsing its own distribution hit [the existing 8 GiB V8 heap limit](../sources/ctkarch1-failure.txt) during the fresh sequence. The run had no per-stage logging then. We cannot assign the failure to a particular stage or to graph reuse. Both graphs retain a full compile result during a request. The retry used the same Acorn driver with its pinned training input, `react/cjs/react.production.js`. These rows measure a smaller input. The full self-parse has no successful measurement here.

In the session, each policy change ran `whole` and its target again, without regenerating bytecode, Ign or a profile. The second target added one backend invocation. Both orders produced 9900. The edited Twice retained 2 Ign, 2 TJS and 282 Mid functions. SSR retained 304 Ign functions throughout and changed from 309 TJS and 1,171 Mid to 304 TJS and 1,166 Mid. SSR saved a frontend pass but the new whole compilation and Wasm build still took 30.303 s. Raw `runs` arrays are cumulative in graph order `source, policy, program, ign, profile, whole, wasm, native`. Each raw row also includes a source hash, stage times, function counts and a checksum for every request.

[r4892](../sources/ctkarch2.txt) completed the [two Acorn sequences](../sources/ctkarch2.jsonl) with the pinned training input. Changing the policy avoided an approximately eight-second frontend and profile pass while the edited whole compilation and Wasm execution still took 85.746 s together. Each retained 366 Ign, 366 TJS and 1,300 Mid functions. The measured RSS difference was small. This supports per-session reuse without claiming the full Acorn workload fits.

Keep a graph per interactive compilation. Make `program → ign → profile` depend on source and training inputs. Changing policy invalidates `whole` and the requested downstream target. Changing only target reuses `whole`. A consumer that mutates a module takes ownership of a clone, as `apps/js/src/engines.ts` already does. For a batch build keep just `{ir, shell}` from the whole result when the other views have no consumer. A persistent global cache has no demonstrated benefit. A live graph can hold Ign, TJS, Mid and the optimizer’s copy simultaneously. Function counts are reachable references at the sampling point, not retained heap sizes.

## Transfer resolved data across workers

The [help probe](../scripts/04-help.mjs) uses the existing operation definition and inliner default. The CLI resolved a static two-argument `untag_int32` record and a dynamic `maxCallee` default of 460 bytes. A worker re-evaluated the latter with the adjacent value 459. Both records, including names, signatures and source references, matched JSON round trips. Ship plain records. Keep callbacks with their owner. A second documentation interpreter or a proxy layer adds no capability to this example.

The browser build of `@go-go-golems/ctk-js/browser` on uu had **75 esbuild inputs and 763,707 bytes** unminified. The parent census counts only local JS files, so its 16 is a different measurement. Bundling `whole.ts` failed on `node:util`, `node:fs` and `node:url`. The next browser expansion needs injected RTQ text and a profile reader isolated from Node recording. The working page already supports bytecode, Ign and execution without those changes.

The [JS smoke log](../../CTK-WB-001--workbench-for-multiple-languages/sources/browser-js.log) records a 332,397-byte page with a compressed worker. Both the function and linked modules produced 42 from disk and over HTTP. The largest renderer peaked at 159 MiB. The [C smoke log](../../CTK-WB-001--workbench-for-multiple-languages/sources/browser-c.log) confirms SQLite, Doom and C execution with the assembly view selected. Use the current runner contract and direct views. The working UI uses source mode and bytecode operand help. Generated controls wait for CTK-API-001.

## Keep RTQ extraction conditional

The [Elixir example](../../../../../../apps/elixir/examples/demo.ex) keeps the tail of `[1,2,3]` in a tuple, allocates another cons using the same tail and returns both. The [frontend test](../../../../../../apps/elixir/test/frontend.test.ts) checks identity and immutability. The RTQ probe checked the same allocation shape as three allocations using explicit maps and `Term = HeapObject | Smi`. Omitting the pair map hit `new Pair: Pair has more than one map, so give it (map: …)` from `rtq/check.ts`. Substituting an undeclared immediate atom type hit `unknown type Atom`. A declared heap class for atoms is possible. It would already choose a representation on Elixir’s behalf.

For 09, compare a direct Mid implementation with this explicit-map layout on the same roots across allocation. Today the checker proves only that a mapped declaration fits. It cannot establish collection safety or justify a new runtime package.

## Reproduction

Run from the root with npm dependencies installed. The timing script temporarily replaces the timing family for this worktree. Unlink it before timing other work. Choose a fresh label for another measurement.

```sh
ticket=ttmp/2026/12/13/CTK-ARCH-001--architecture-experiments
npm run gate -- link "$ticket/gate"
npm run gate -- test --base 39f7e27 --suites task/arch,task/arch-types
OUT="$ticket/sources" tools/bench/uu.sh ctkarch1 twice react-ssr acorn-parse
OUT="$ticket/sources" tools/bench/uu.sh ctkarch2 acorn-train
npm run gate -- unlink 48-arch.local.ts 55-arch-timing.local.ts
```

## Later

- 03 owns production bailout, handler and source-map checks after the V8 branch lands.
- 05 owns declarative parameters and help once JS and Typed provide two concrete consumers.
- 09 owns the collection experiment and the decision on direct Mid versus a shared RTQ implementation.
