---
Title: V8 against ours on sched, props and nbody
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/src/ics.ts
      Note: lowerNamedLoad/lowerNamedStore, the inline-cache sequences that are most of the executed instructions (findings S1, P1, N1)
    - Path: apps/js/src/whole.ts
      Note: accessPlan (IC entries from the profile), closure_is lowered to an IsClosureOf call, speculateWhole's pass order
    - Path: apps/js/src/inline.ts
      Note: tjs inlining; simplify() folds only box/unbox pairs, no retyping after inlining (finding P3)
    - Path: apps/js/src/virtual.ts
      Note: virtual objects; parity with TurboFan's escape analysis on these kernels
    - Path: packages/mid/src/opt/inline.ts
      Note: MAX_CALLER 4000 keeps IsClosureOf and WriteBarrier out of the grown functions (finding S2)
ExternalSources:
    - ~/.cache/ctk-js/v8-12.4.254.21/compiler/ (V8 12.4.254.21 src/compiler, fetched by scripts/v8c-02-v8-sources.sh)
Summary: "TurboFan against apps/js (03c19a9) on sched, props and nbody, phase by phase, with per-unit instruction counts: the remaining gap is the property access, not allocation or calls. Inline-cache sequences are 69% of sched's hot instructions; V8 turns feedback into constant maps and offsets, then removes 62 of 86 map checks by load elimination."
LastUpdated: 2026-12-11T15:00:00-05:00
WhatFor: "The evidence that shapes the next apps/js optimization ticket after CTK-JS-017 Track C (sched's property access first)."
WhenToUse: "Before designing map-check elimination, constant field offsets, polymorphic dispatch or retyping after inlining in apps/js."
---

# V8 against ours on sched, props and nbody

This document compares what V8's optimizing compiler, TurboFan, does with three apps/js benchmark kernels against what
apps/js's whole-program compiler does with the same bytecode. It answers the user's question: "were you using
trace-repl to analyze the v8 work and how its optimization approach might give us insight into how to structure our
own?" CTK-JS-017 Track C built polymorphic direct calls, inlining in tjs, direct `new F` and virtual objects without
looking at TurboFan's output for these kernels. Its results on uu (ours-pgo against node): props at 0.82 of its earlier
time at one point, nbody at 0.75, sched unchanged at about 21 times node.

The answer, in one paragraph: the gap that remains on all three kernels is the property access itself. TurboFan turns
each property access's feedback into compile-time facts, a map to check and a constant field offset, and then one pass,
load elimination, removes most of the map checks and many of the loads, because it knows at each point of the graph
which maps each object has and which field values are already in hand. apps/js reads its inline-cache entries from
memory on every access, in a sequence of about forty-five x86 instructions, and has no pass that could remove a
repeated one. Allocation is no longer part of the gap: on these three kernels both compilers allocate nothing per unit
of work.

Section 1 explains the V8 mechanisms the rest relies on. Section 2 gives the method. Section 3 has the per-unit counts,
sections 4 to 6 take each kernel through V8's phases and ours, section 7 covers tiering and deoptimization, section 8
compares the two pipelines' pass order, section 9 is "What this means for our structure", and section 10 lists what
contradicts Track C or the design.

## Summary of the findings

| kernel, unit of work | node 22.23.5, instructions per unit | ours-pgo (03c19a9) | ours ÷ node | largest share of ours |
|---|---:|---:|---:|---|
| sched, one scheduling step | 150.3 | 1,776.7 | 11.8 | inline-cache blocks: 1,152.3 (69.4% of `Scheduler.schedule`'s 1,660.7) |
| props, one loop iteration | 84.1 | 928.0 | 11.0 | inline-cache blocks: 380 (41.7% of `run`'s 911); stack spills and reloads: 110 |
| nbody, one `advance` | 1,063.5 | 15,365.0 | 14.4 | inline-cache blocks: 6,833 (44.5%); `mov` instructions: 6,123 |

These are instruction counts on the laptop under valgrind's callgrind, not timings (section 2.4). The findings, ranked
by their share of the gap, with the evidence in the kernel sections:

1. **Every named access is a run-time inline-cache probe (all three kernels).** sched's loop loads 75 inline-cache entry
   words per step, and a monomorphic own-field load is 46 instructions with four dependent memory loads (section 4.3).
   TurboFan's same load is one `movq` at a constant offset, after a map check that load elimination usually removes:
   sched's graph goes from 86 `CheckMaps` to 24, props's from 52 to 8 (2 after escape analysis), nbody's from 72 to 6.
2. **Polymorphic calls dispatch on the closure, through a call.** sched executes 6 calls of `IsClosureOf` per step (102
   instructions inside them). TurboFan's `t.run(this)` reuses the map compares of the load of `t.run`
   (`TryReuseDispatch`) and loads no method. The calls are there because mid's inliner does not grow a function past
   4,000 values (`MAX_CALLER`), and tjs inlining made `Scheduler.schedule#direct` 17,000.
3. **Inlined bodies keep their callee's representations.** In props, `sumX` and `step` return `o.x + o.y` as a float64
   that the caller boxes and untags as an int32, at every inlined call. TurboFan's typer runs after inlining and adds
   int32s with an overflow check.
4. **Field loads are neither forwarded nor shared.** props loads `acc.x` and `acc.y` four times each per iteration,
   nbody loads `a.mass` and `b.mass` three times each per pair. TurboFan's load elimination removed 37 of props's 62
   `LoadField`s and 50 of nbody's 125.
5. **Code below mid** (nbody first): 6,123 `mov`s and 827 stack-slot accesses per `advance`, and a 32-bit address
   computation (`mov esi, esi; lea …; [r15 + …]`) at every field access.

Allocation is not on the list. Track C's virtual objects make props's two loop allocations virtual, as TurboFan's
escape analysis does; CTK-JS-015's in-place boxes leave nbody with no HeapNumber per step, as in V8; sched allocates
nothing in its loop on either side. The recommendations (section 9) follow from findings 1 to 4: split a named access
into a map check and a field access with a constant offset in tjs, add a tjs pass that tracks each object's maps and
fields through the speculative region (TurboFan's load elimination), dispatch polymorphic calls on the receiver's map,
retype after inlining, and keep runtime helpers inline whatever mid's caller limit.

## 1. The V8 mechanisms this document uses

This section explains, in V8's own terms, the parts of TurboFan the kernel sections use. Each paragraph names the source
in `~/.cache/ctk-js/v8-12.4.254.21/compiler/` (V8 12.4.254.21, node 22.23.5's V8, fetched pinned by tag by
`scripts/v8c-02-v8-sources.sh`; the file list and sha256 sums are in `sources/v8-compare/v8-compiler-sources.sha256`).

**Maps and feedback.** Every V8 heap object begins with a pointer to its map, which describes its layout: for an
ordinary object, which named properties it has and at which offset each is stored. Objects built by the same sequence
of property additions share a map. While a function runs in the interpreter, each property access records in its
feedback slot the maps it has seen (one map: `MONOMORPHIC`; two to four: `POLYMORPHIC`) and, for each map, how the
property was found: an own field at an index, or a constant on a prototype. A map's descriptors also record each
field's representation (Smi, Double, HeapObject, Tagged) and, for a HeapObject field, its field type: the map every
value stored there has had so far.

**Native context specialization.** TurboFan's graph builder makes a property access a generic node (`JSLoadNamed`,
`JSSetNamedProperty`). In the inlining phase, `JSNativeContextSpecialization::ReduceNamedAccess`
(`js-native-context-specialization.cc:1472`) reads the feedback and replaces the node by explicit operations: a
`CheckMaps` node (deoptimize unless the object's map is one of these), then a `LoadField` or `StoreField` at a constant
offset. A property found on a prototype becomes a constant: the compile registers a dependency on the prototype's map
staying stable, and the code is discarded if it ever changes (`PropertyAccessBuilder::BuildCheckMaps`,
`property-access-builder.cc:83`, `DependOnStableMap`). At a polymorphic site, maps whose accesses agree (the same field
index, a compatible representation) are merged into one access (`PropertyAccessInfo::Merge`, `access-info.cc:267`);
accesses that differ become a chain of `CompareMaps` branches whose last arm is a `CheckMaps`.

**Inlining.** `JSInliningHeuristic` (`js-inlining-heuristic.cc`) inlines a function of at most 27 bytes of bytecode as
soon as it sees the call (`max_inlined_bytecode_size_small`), and queues larger candidates by call frequency, inlining
one per round while the caller's cumulative budget of 920 bytes allows; a callee of more than 460 bytes is never
inlined (lines 160–312). A call whose callee is a `Phi` of known functions, as after a polymorphic load of a method, is
duplicated into the branches that produced the `Phi` (`TryReuseDispatch`, line 417): the receiver's map compares become
the call's dispatch, and the callee is never compared.

**Typing and typed lowering.** The typer (`TyperPhase`, `pipeline.cc:974`) runs after inlining on the whole graph, so an
inlined body's nodes are typed from the caller's values. Typed lowering then replaces speculative arithmetic
(`SpeculativeNumberAdd`) by pure operations where the operand types allow.

**Loop peeling.** `LoopPeelingPhase` (`pipeline.cc:1131`) copies the first iteration of inner loops in front of them.
Checks done in the copy dominate the loop, and the next phase can remove their repetitions inside it.

**Load elimination.** `LoadEliminationPhase` (`pipeline.cc:1403`) runs `LoadElimination` (`load-elimination.cc`) with
value numbering, redundancy elimination and checkpoint elimination. LoadElimination walks the effect chain and keeps an
abstract state at each effect: for each object node, the set of maps it may have; for each object and field index, the
node whose value the field holds. A `CheckMaps` whose maps contain the object's known maps is removed (`ReduceCheckMaps`,
line 778); a `LoadField` of a known field is replaced by the known value (`ReduceLoadField`, line 931); a `StoreField`
records its value for later loads. A `LoadField` of a field with a field type also records the loaded value's map (line
990, `access.map`), so a loaded `p.link` is known to be a Packet. At a loop header, `ComputeLoopState` (line 1303) keeps
what no operation in the loop can change: a `StoreField` kills only its own field, a `CheckMaps` kills nothing, and any
other writing operation (a call that may run JavaScript) kills everything.

**Escape analysis.** `EscapeAnalysisPhase` (`pipeline.cc:1076`, `escape-analysis.cc`) finds allocations that never leave
the function, replaces their fields by values, and records `ObjectState` nodes so that a deoptimization can still make
the object.

**Simplified lowering, Turboshaft, code.** Simplified lowering chooses each value's machine representation (int32,
float64, tagged) and inserts conversions only where representations meet. Turboshaft's phases lower to machine
operations, remove dead stores (`TurboshaftStoreStoreElim`), select instructions and allocate registers.

**Tiers and on-stack replacement.** A function enters TurboFan when its feedback is "hot and stable". A function called
once whose loop is hot is compiled with on-stack replacement (OSR): its optimized code is entered in the middle of the
loop. node 22's build has no Maglev, so the tiers are Ignition, Sparkplug and TurboFan.

## 2. Method

### 2.1 Trees and builds

- apps/js: worktree `compiler-toolkit-wt/js-017v`, branch `ctk-js-017/v8-compare`, at 03c19a9, Track C's head (D3–D7,
  and ConvertReceiver lowered inline). Track B's branch splitting is not in this tree; the nbody numbers are this tree's.
- Ours is the profiled native build as tools/bench-js's `ours-pgo` makes it: `compileWhole` with the kernel's training
  profile (no `tierUpOnEntry`), mid's optimizer, the native backend, `cc`. The training profile is the kernel at its
  training size on the ign interpreter (js.ts: 20000 for sched and props, 2000 for nbody).
- V8: node 22.23.5 at `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node` (V8 12.4.254.21), captured by trace-repl
  (`~/go/bin/trace-repl`).

### 2.2 Captures

`scripts/v8c-01-capture.sh OUT` writes each kernel with `const N = …;` prepended (sched and props N = 200000, nbody
N = 2000), records the training profile, and makes one trace-repl capture per kernel with two variants: `K` (V8's
tracing run: bytecode, feedback, inline caches, maps, TurboFan's phases, deopts) and `K.ours` (apps/js's `stages`
command, with the profile in `CTK_JS_PROFILE`). Both are of the same program text, so trace-repl joins them on bytecode
sites.

```sh
trace-repl capture sched-200000.js --variant sched --keep program -o cap-sched
CTK_JS_PROFILE=sched.prof.json trace-repl capture sched-200000.js --domain ctk --ctk-js apps/js --variant sched.ours --into cap-sched
```

| capture | V8's TurboFan compiles | ic / map / deopt events | ours: functions compiled, mid stages |
|---|---|---|---|
| sched | 5: `Packet.append`, `Task.ready`, `Task.take`, `Scheduler.send`, `Scheduler.schedule` (OSR) | 129 / 45 / 1 | 17, 75 |
| props | 5: `step`, `sumX`, `Point`, `make`, `run` (OSR) | 20 / 8 / 0 | 6, 23 |
| nbody | 1: `advance` | 70 / 24 / 0 | 6, 26 |

### 2.3 Queries and listings

- `scripts/v8c-03-dump-v8.sh OUT` serves each capture and dumps, for the hot function (sched `Scheduler.schedule`, props
  `run`, nbody `advance`), every node of TurboFan's graph after the inlining, loop peeling, load elimination, escape
  analysis, simplified lowering and last phases, the per-phase operation histograms, the compile and deopt events, the
  inline-cache and map events, the schedule and the disassembly.
- `scripts/v8c-04-annotate.mjs OUT K` reads the dump and prints the tables of sections 4 to 6
  (`sources/v8-compare/K.v8-annotate.txt`). TurboFan's nodes that come from an inlined function have no bytecode site
  in the capture (their origin chain starts in the inlining phase), so the script names them by source position and
  inlining id: the kernel's line and the inlined function. Line numbers (`L34`) are those of `apps/js/bench/K.js`.
- `scripts/v8c-06-site-join.js`, a trace-repl cell: per property-access instruction compiled into the hot function,
  V8's feedback, TurboFan's last-graph nodes there, our tjs ops there and the number of our mid ops there
  (`sources/v8-compare/K.site-join.txt`).
- `scripts/v8c-05-ours.ts PROGRAM PROFILE FN`: our side. tjs's inlining and virtual-object statistics, the function's
  tjs by region (the speculative region, or cold: generic region, resume blocks, cold fallbacks) with each named
  access's inline-cache attributes, and its mid after mid's optimizer (`sources/v8-compare/K.ours.txt`).
- `scripts/v8c-12-inlining-trace.sh OUT`: node with `--trace-turbo-inlining --trace-opt --trace-deopt`, without
  trace-repl's flags, for the order of TurboFan's inlining decisions (`sources/v8-compare/K.v8-inlining-trace.txt`).

### 2.4 Counts per unit of work

The gap is measured as instructions retired per unit of work: one scheduling step of sched, one iteration of props's
loop, one call of nbody's `advance`. `scripts/v8c-08-count-instructions.sh OUT` runs each kernel at two sizes under
`valgrind --tool=callgrind` and divides the difference of the totals by the difference of the sizes, which leaves out
startup, compiles and tiering, which happen once. node runs with `--single-threaded`: with V8's concurrent compiler
thread, valgrind's serialized threads let the main thread run unoptimized code for a varying time (two runs of sched at
N = 1,000,000 counted 395,006,628 and 2,624,917,086 instructions); single-threaded, two runs differed by 1.5%.
`scripts/v8c-10-callgrind-profile.sh` splits our count by function and counts calls; `scripts/v8c-11-instr-mix.mjs`
joins callgrind's per-instruction counts (`--dump-instr=yes`) with our assembler text and classifies each executed
instruction. `scripts/v8c-09-alloc-count.ts` (CTK-JS-015's allocation counter) gives the bytes allocated.

These are counts on the laptop, not times, and an instruction ratio is not a time ratio: uu's timed ratio for sched is
about 21 where its instruction ratio is 11.8, because more of our instructions are dependent loads and calls. No timing
run was made for this document.

## 3. The unit counts

`sources/v8-compare/count-instructions.txt`:

```
sched: N 1000000 / 3000000; node Ir 327292639 / 627822175 -> 150.3 per unit; ours-pgo Ir 1777681854 / 5331015316 -> 1776.7 per unit; ours / node 11.82
props: N 1000000 / 3000000; node Ir 271957282 / 440185959 -> 84.1 per unit; ours-pgo Ir 928709415 / 2784709415 -> 928.0 per unit; ours / node 11.03
nbody: N 20000 / 60000; node Ir 198525619 / 241067528 -> 1063.5 per unit; ours-pgo Ir 308069912 / 922669912 -> 15365.0 per unit; ours / node 14.45
```

Where ours goes, by function (callgrind at N = 1,000,000 for sched and props, 20,000 for nbody;
`sources/v8-compare/callgrind-profile.txt`):

| kernel | in the hot function | in `IsClosureOf` | in `WriteBarrier` | calls per unit |
|---|---:|---:|---:|---|
| sched | 1,660.7 (`Scheduler.schedule#direct`) | 102.0 | 13.3 | `IsClosureOf` 6.00, `WriteBarrier` 3.33 |
| props | 911.0 (`run#direct`) | 17.0 | 0 | `IsClosureOf` 1.00 |
| nbody | 15,365.0 (`run#direct`: `advance` is inlined into it) | 0 | 0 | none |

What the hot function's executed instructions do, per unit (`v8c-11-instr-mix.mjs`, `sources/v8-compare/*.instr-mix.txt`).
A class is decided by the instruction's text. The inline-cache blocks are the blocks of `ics.ts`'s sequences: a block
that reads an entry of the feedback vector, or one that reads or writes the field at the handler's offset (`shr …, 8`
of the handler, then its Double bit, `and …, 32`):

| per unit | sched | props | nbody |
|---|---:|---:|---:|
| instructions of the hot function | 1,660.7 | 911.0 | 15,365.0 |
| in inline-cache blocks | 1,152.3 (69.4%) | 380.0 (41.7%) | 6,833.0 (44.5%) |
| the feedback vector's address made (`mov e…, 156401`), each for one entry-word load | 75.0 | 18.0 | 552.0 |
| stack slots: spills and reloads (`[rsp + k]`) | 66.3 | 110.0 | 827.0 |
| compares and branches | 458.0 | 226.0 | 4,455.0 |
| `mov` (every form) | 669.0 | 372.0 | 6,123.0 |

Allocation (`v8c-09-alloc-count.ts`, the same compile emitted as Wasm, the bump pointer read at exit;
`sources/v8-compare/alloc-count.txt`): nbody 4,800 bytes at N = 100 and at N = 200, props 1,424 and 1,424, sched 12,248
and 12,248. Every byte is allocated before the loops, none per unit. CTK-JS-015 measured 1,520 bytes per `advance` on
nbody before its in-place boxes (its `sources/01-alloc-counts.txt`); it is now 0.

## 4. sched

### 4.1 The kernel

sched's loop, `Scheduler.schedule`, finds the next ready task (`t.ready()`, following `t.next` when it is not) and calls
`t.run(this)`. Each of the three task kinds (`Worker`, `Handler`, `Sink`) has its own `run`, which takes a packet off its
queue (`Task.take`), updates two or three fields, and sends the packet on (`Scheduler.send`, which appends it to the
target task's queue with `Packet.append`). The scheduler, the four tasks and the packets are made before the loop and
live through it. Per step, the work is loads and stores of the fields of objects of five maps, three of them at one site
(`t.queue`).

### 4.2 V8, phase by phase

**Tiering.** `Packet.append`, `Task.ready`, `Task.take` and `Scheduler.send` are marked "hot and stable" and compiled
first, each alone. `Scheduler.schedule`, called once, is compiled with OSR (compile 4, `osr: true`, 1 invocation). In the
traced run, the three `run` methods are never compiled alone; they exist only inlined.

**Inlining.** The OSR compile inlined 13 functions: `Task.ready`, `Worker.run`, `Handler.run`, `Sink.run`, `Task.take`
×3, `Scheduler.send` ×3, `Packet.append` ×3. The untraced run shows the order
(`sources/v8-compare/sched.v8-inlining-trace.txt`). `Task.ready` (7 bytes) and `Task.take` (16) are small and inlined as
soon as they are seen. The polymorphic call is one candidate with three targets, inlined together:

```
- candidate: JSCall node #93 with frequency 5290, 3 target(s):
  - target: … <SharedFunctionInfo Sink.run>, bytecode size: 63
  - target: … <SharedFunctionInfo Worker.run>, bytecode size: 90
  - target: … <SharedFunctionInfo Handler.run>, bytecode size: 56
Inlining … Sink.run … into … Scheduler.schedule
Inlining … Worker.run … into … Scheduler.schedule
Inlining … Handler.run … into … Scheduler.schedule
```

Then the three `Scheduler.send` calls (45 bytes, frequencies 5,285 to 5,288; "existing opt code's inlined bytecode size:
41" is the `Packet.append` inside `send`'s own optimized code), then the three `Packet.append` calls, one per round. The
inlined bytecode is 7 + (90 + 56 + 63) + 3 × 16 + 3 × 45 + 3 × 41 = 522 bytes, within the 920-byte budget.

**Native context specialization.** In the same phase every property access became checks and field accesses. After
`V8.TFInlining` the graph has 503 nodes with 80 `CheckMaps`, 5 `CompareMaps`, 5 `MapGuard`, 43 `LoadField`, 28
`StoreField`, 3 `LoadElement`, and no `JSLoadNamed` left. The method loads `t.ready`, `t.run`, `this.take`, `s.send` and
`p.append` left no load at all: each is a constant on a prototype, guarded by a map-stability dependency.

**Polymorphic dispatch.** `t.run(this)` is dispatched by `t`'s map. The load of `t.run` saw three maps, each with a
different constant; the call on the resulting `Phi` was duplicated into the three arms. The last graph:

```
111 CheckMaps[None, 0x1c331e10, 0x1c331e50, 0x1c331e80] | Scheduler.schedule L93:15 while (!t.ready() && tries < 4) {
135 CompareMaps[0x1c331e10]                             | Scheduler.schedule L98:11 t = t.run(this);
141 CompareMaps[0x1c331e50]                             | Scheduler.schedule L98:11 t = t.run(this);
147 CheckMaps[None, 0x1c331e80]                         | Scheduler.schedule L98:11 t = t.run(this);
```

In machine code (`sources/v8-compare/sched.v8-disasm.txt`), the check of `t`'s three maps at each `while` test, then the
compare chain:

```
0x…50f6  REX.W movq r9,[rdx-0x1]                 ; t's map
0x…50fa  REX.W movq r11,0x1b098261a1f9           ; object: <Map[96](HOLEY_ELEMENTS)>  (Worker)
0x…5107  REX.W cmpq r9,r11
0x…510a  setzl r12l
 …                                                ; the same for Handler's and Sink's maps, or-ed
0x…5140  jz 0x…5e52                               ; none of the three: deoptimize
0x…5146  REX.W movq r9,[rdx+0x27]                ; t.queue (Task.ready inlined): one load, offset 0x27
0x…5151  REX.W cmpq r9,r14                       ; !== null
0x…515a  REX.W cmpq [rdx-0x1],r11 ; jz <the Worker arm>
0x…5168  REX.W cmpq [rdx-0x1],r15 ; jz <the Handler arm>
0x…5172  REX.W cmpq [rdx-0x1],r12 ; jnz <deoptimize>      ; the Sink arm falls through
```

`t.queue` in `Task.ready` is one load for the three maps: the three maps keep `queue` at the same field index, so the
three access infos merged into one `LoadField[+40]` after the three-map check.

**Typed lowering and loop peeling.** Typed lowering made the speculative arithmetic pure (483 nodes). Loop peeling copied
the first iteration of the inner loops (`while (!t.ready() …)` and `Packet.append`'s `while (p.link !== null)`): 522
nodes, 86 `CheckMaps`, 49 `LoadField`.

**Load elimination.** The phase removed 62 of the 86 `CheckMaps` and 14 of the 49 `LoadField`s (ids present after loop
peeling and gone after load elimination). Every check of `this` inside each arm went, because the arm's `CompareMaps`
branch had fixed the receiver's map (`MapGuard`). In `Worker.run`:

```
removed 1x @ Worker.run | L44:3  this.count++;
removed 1x @ Worker.run | L45:13 this.dest = this.dest === 1 ? 2 : 1;
removed 1x @ Worker.run | L46:16 p.value = (p.value + this.count) & 0xffff;
removed 1x @ Worker.run | L47:8  p.id = this.dest;
…
removed 1x LoadField[+56] @ Worker.run | L46:29 p.value = (p.value + this.count) & 0xffff;   (this.count, just stored)
removed 1x LoadField[+72] @ Worker.run | L47:15 p.id = this.dest;                            (this.dest, just stored)
removed 3x LoadField[+40] @ Task.take  | L33:18 const p = this.queue;                         (loaded by Task.ready)
```

The 24 `CheckMaps` that remain, by source line over all copies:

| where | maps | count | why it remains |
|---|---:|---:|---|
| `Packet.append` L17 `p.link` in `while (p.link !== null) p = p.link` | 1 | 6 | `p` is a new object in every iteration of the inner loop |
| `Task.take` L34 `this.queue = p.link` | 1 | 4 | `p` comes from `this.queue`, whose field type differs between the task maps; one checks the stored value against `queue`'s field type |
| `Scheduler.send` L84 `this.tasks[p.id]` | 1 | 3 | the array's map, once per send |
| `Scheduler.send` L86 `t.queue` (load) | 3 | 3 | `t` comes from an array element: its map is unknown |
| `Scheduler.send` L86 `t.queue = …` (store) | 2 | 3 | the second arm after a `CompareMaps`: the store's maps differ in field type |
| the `run` methods L48, L60, L72 `s.send(p)` | 1 | 3 | the scheduler: the outer loop is not peeled, so the first check in each iteration stays |
| `Scheduler.schedule` L93 and L98, on `t` | 3 and 1 | 2 | the dispatch |

One step through the `Worker` arm executes about nine map checks or compares: `t` (three maps), one compare, the packet
in `take`, the scheduler, the tasks array, the target task (three maps), the store's compare, and one per packet walked
in `append`.

**Escape analysis.** Nothing to do: the graph allocates nothing (`Allocate 0 → 0`).

**Simplified lowering and code.** The last TurboFan graph has 524 nodes: 24 `CheckMaps`, 5 `CompareMaps`, 35
`LoadField`, 28 `StoreField`, 3 `LoadElement`, 8 `Call` (the stack guard and the loops' interrupt checks). The code is
3,724 bytes, 394 instructions, one call (the stack guard). The write barrier is inline, a page-flag test with the slow
path behind a branch:

```
0x…5190  REX.W movq rbx,[r9+0x17]          ; p.link
0x…5194  REX.W movq [rdx+0x27],rbx         ; this.queue = p.link
0x…5198  REX.W movq rsi,0xfffc0000
0x…519f  REX.W andq rsi,rdx                ; the page of `this`
0x…51a2  testb [rsi],0x4
0x…51a5  jnz 0x…5db2                        ; the barrier's slow path
0x…51ab  REX.W movq rcx,[rdx+0x37]         ; this.count
0x…51af  REX.W sarq rcx, 32
0x…51b5  addl rcx,0x1
0x…51b8  jo 0x…5e5e                         ; deoptimize on overflow
```

**Deoptimization.** One, after the work: `deopt-eager` at `Scheduler.schedule@79` (`this.current = t`, after the loop),
"Insufficient type feedback for generic named access", with feedback `SetNamedSloppy UNINITIALIZED` at the compile: the
loop exit had never run in the interpreter.

### 4.3 Ours

**tjs.** `inline.ts` inlined 11 calls, 869 bytes of bytecode over the program, callees first: `Packet.append` into
`send`, `take` and `send` into each `run`, `ready` and the three `run`s into `schedule` (its byte count adds up every
function's inlined bytes: 41 + 3 × 102 + 522). `virtual.ts` made 0 of 6 objects virtual (all escape into calls not
inlined). `Scheduler.schedule` has 676 values in 171 blocks: 328 values in 94 blocks in the speculative region, 348 in
77 cold blocks. The speculative region holds 49 `named_load`, 26 `named_store`, 3 `keyed_load`, 13 `closure_is`, 14
`runtime_call ConvertReceiver` (lowered inline since 03c19a9) and 1 `runtime_call GetProperty` (`t.next`, which training
never ran). Its named accesses with their inline-cache attributes (`inline/entries x kinds`; kinds 1 own field, 2 holder,
9 own field or transition; `sources/v8-compare/sched.ours.txt`):

```
  9x named_load .link [1/1x1]      7x named_load .queue [3/3x1]     6x named_store .queue [3/3x9]
  6x named_store .link [1/1x9]     4x named_load .count [1/1x1]     3x named_store .count [1/1x9]
  3x named_load .take [1/1x2]      3x named_load .send [1/1x2]      3x named_load .append [1/1x2]
  1x named_load .ready [3/3x2]     1x named_load .run [3/3x2]       3x named_load .tasks [1/1x1]
  3x named_load .id [1/1x1]        3x named_load .sent [1/1x1]      3x named_store .sent [1/1x9]
  …
```

Where TurboFan folded 11 method loads to constants, we have 11 `named_load`s of the holder kind (`.ready`, `.run`,
`.take` ×3, `.send` ×3, `.append` ×3), each a run-time probe that also compares the prototype epoch and loads the
holder's field. The profile knows the constant: its entry for the `.ready` site reads `holder
Task#6012233d9a64.prototype constant Task.ready#28837e84dfd5` (`npm run js -- profile show sched.prof.json`).

**The dispatch.** `t.run(this)` is a `named_load .run [3/3x2]` and then a chain of `closure_is Worker.run`, `closure_is
Handler.run`, `closure_is Sink.run`, each lowered to a call of the runtime builtin `IsClosureOf` (`whole.ts:1378`), with
a cold `call_js` fallback. Every inlined call site (`ready`, `take`, `send`, `append`) has its own `closure_is`.

**mid.** After mid's optimizer `Scheduler.schedule#direct` has 17,000 values in 1,951 blocks, 4,555 of them in cold
blocks. Its calls in blocks not marked cold: `WriteBarrier` 171, `CallFunction` 15, `IsClosureOf` 13, `GetProperty` 1.
`IsClosureOf` (a typeswitch and one compare, `runtime/values.rtq:28`) and `WriteBarrier` (a range compare and a card
store, `rtq/gc.ts:172`) are small enough to inline, but mid's inliner does not grow a function past `MAX_CALLER = 4000`
values (`packages/mid/src/opt/inline.ts:48`), and tjs inlining made this one 17,000. The ctk capture's mid stages of
`Scheduler.schedule` are `lower 19521, simplify 17497, gvn 17000, licm 17021, simplify 17000`: no `inline` stage, so
mid's inliner did not change it.

**One access in mid.** Task.ready's `this.queue` (3 entries) at mid's last stage, the first entry's path (trace-repl,
`o.function("Scheduler.schedule").stages("mid").last().nodes({site: {function: "Task.ready"}})`, 154 ops; abridged:
an operand computed by another op is written inline, and the constants' ops are left out):

```
receiver43: %447 = i64.and %427, 1 ; %448 = i64.eqz %447 ; br %448, load_miss48(), ok49()      ; a Smi?
ok49:   %452 = i64.load %451 align=8                      ; the receiver's map
        %455 = i64.load %15616 offset=7567 align=8        ; entry 0, word 0: its map
        %456 = i64.ne %452, %455 ; br %456, next_entry50(), ok51()
ok51:   %459 = i64.load %15618 offset=7575 align=8        ; entry 0, word 1: the handler
        %462 = i32.wrap_i64 (i64.shr_s %459, 32) ; br (i32.and %462, 6), load_miss48(), ok52()    ; holder or constant?
ok52:   %466 = i64.load %449 offset=7                     ; the properties store
        %469 = select %466, %427, (i32.and %462, 1)       ; in the object or in its properties store
        %476 = i64.load (address of %469 + (%462 >> 8) - 1)   ; the field, at the handler's offset
        br (Double bit and not a Smi), copy_box53(), loaded47(…)
next_entry50: the same for entry 1 (offset 7599), then for entry 2
```

**One access in x86.** `Scheduler.schedule`'s first access, the monomorphic `this.current`, in the assembler text our
backend wrote (`sources/v8-compare/sched.schedule.ours-asm-head.txt`): 42 instructions after the receiver's Smi test.

```
.L__ctkw_f567_5:
  mov r9d, edi
  lea eax, [r9 - 1]
  mov r8, QWORD PTR [r15 + rax]            ; map
  mov eax, 156401
  mov rax, QWORD PTR [r15 + rax + 7407]    ; entry map
  cmp r8, rax
  jne .L__ctkw_f567_1744
.L__ctkw_f567_6:
  mov eax, 156401
  mov rax, QWORD PTR [r15 + rax + 7415]    ; handler
  sar rax, 32
  mov r8d, eax
  mov rax, r8
  and eax, 6
  test eax, eax
  jne .L__ctkw_f567_1744
.L__ctkw_f567_7:
  mov rdx, QWORD PTR [r15 + r9 + 7]        ; properties store
  mov rax, r8
  and eax, 1
  mov rcx, rdi
  test eax, eax
  cmovne rcx, rdx
  mov rax, r8
  shr eax, 8
  mov ecx, ecx
  lea eax, [rax - 1]
  lea eax, [rcx + rax]
  mov rax, QWORD PTR [r15 + rax]           ; the field
  and r8d, 32
  cmp r8d, 0
  setne dl
  …                                        ; 11 more: the Double-field test on the value
  jne .L__ctkw_f567_1743
```

TurboFan's `t.queue` above is `movq r9,[rdx+0x27]`.

**Executed.** Per step, 1,776.7 instructions: 1,660.7 in `Scheduler.schedule#direct`, 102.0 in 6 calls of
`IsClosureOf`, 13.3 in 3.33 calls of `WriteBarrier`. Of the 1,660.7, 1,152.3 are in inline-cache blocks, 75.0 make the
feedback vector's address for an entry-word load (about 37 probes of two words), and 66.3 are stack-slot accesses.

### 4.4 Side by side

| | TurboFan (`Scheduler.schedule`, OSR) | ours (`Scheduler.schedule#direct`) |
|---|---|---|
| functions inlined | 13 (522 bytes) | 11 calls (869 bytes counted over the program) |
| method loads (`.ready .run .take .send .append`) | 0: constants under map-stability dependencies | 11 `named_load`s of the holder kind |
| named accesses in the hot code | 35 `LoadField`, 28 `StoreField` | 49 `named_load`, 26 `named_store` (24 and 17 more in cold blocks) |
| map checks in the hot code | 24 `CheckMaps`, 5 `CompareMaps` (86 before load elimination) | one map compare per inline entry, at each of 75 accesses |
| polymorphic call | `CompareMaps` chain on `t`, shared with the `t.run` load | `.run` probe of 3 entries, then up to 3 `IsClosureOf` calls |
| graph or IR size | 524 nodes; 569 Turboshaft operations | tjs 676 values; mid 17,000 values |
| machine code | 3,724 bytes, 394 instructions, 1 call | 18,591 instructions of assembler text |
| write barrier | inline page-flag test | a call of `WriteBarrier` (3.33 per step) |
| allocation per step | 0 | 0 |
| executed per step | 150.3 instructions | 1,776.7 instructions |

The per-site join (`sources/v8-compare/sched.site-join.txt`) has one row per access. Three rows show the pattern (our
count of copies includes each inlined body's cold copy):

```
Task.ready@0      | GetNamedProperty <this>, [0] | POLYMORPHIC | V8: 1 LoadField (1 copies)                              | ours: 1 × named_load %.queue [3/3x1]  | mid ops 150
Scheduler.send@28 | GetNamedProperty r0, [4]     | POLYMORPHIC | V8: 3 LoadField, 3 CheckMaps (3 copies)                 | ours: 6 × named_load %.queue [3/3x1]  | mid ops 948
Scheduler.send@38 | SetNamedProperty r0, [4]     | POLYMORPHIC | V8: 6 StoreField, 3 CompareMaps, 3 CheckMaps (3 copies) | ours: 6 × named_store %.queue [3/3x9] | mid ops 1458
```

### 4.5 Findings, ranked by share of the gap

The gap is 1,626.4 instructions per step (1,776.7 − 150.3).

- **S1. The inline-cache sequences: about 1,100 of the 1,626 (two thirds).** 1,152.3 instructions per step are in
  inline-cache blocks, where TurboFan has a few dozen field loads and stores and about nine map checks. The evidence:
  75 named accesses in our hot code, each probing entries at run time, against 63 field accesses at constant offsets,
  62 of 86 map checks removed by load elimination, and 11 method loads folded to constants.
- **S2. Dispatch and barrier helpers kept out of line: about 150 (9%).** 6 `IsClosureOf` calls (102 instructions inside,
  plus each call's setup) and 3.33 `WriteBarrier` calls per step. Both helpers are inlined into small functions; here
  mid's caller limit leaves them calls. TurboFan has neither: its dispatch is the map compares, and its barrier is
  inline.
- **S3. The rest: about 380 (23%).** Tagging and untagging of Smi fields (`sar 32`, `shl 32` per counter, which TurboFan
  also does: `sarq rcx, 32 … shlq rcx, 32`), 66 stack-slot accesses, and the speculative region's bailout bookkeeping.
  This part is not attributed further here.

## 5. props

### 5.1 The kernel

```js
function Point(x, y) { this.x = x; this.y = y; }
function make(i) { return { x: i & 255, y: (i >> 8) & 255, z: i & 7 }; }
function step(p, q) { p.x = (p.x + q.x) & 1023; p.y = (p.y + q.y) & 1023; return p.x + p.y; }
function sumX(o) { return o.x + o.y; }
function run(n) {
  const acc = new Point(1, 2);
  let t = 0;
  for (let i = 0; i < n; i++) {
    const a = make(i);
    const b = new Point(i & 15, i & 31);
    t = (t + step(acc, a) + step(acc, b) + sumX(a) + sumX(b) + a.z) | 0;
  }
  return t;
}
```

### 5.2 V8, phase by phase

**Tiering and inlining.** `step`, `sumX`, `Point` and `make` are compiled first; `run` with OSR (compile 4, 1,280 bytes
of code). Its inlining in order (`sources/v8-compare/props.v8-inlining-trace.txt`): `sumX` (13 bytes) twice and `Point`
(14) as small functions, then the queued candidates by frequency: `step` (57 bytes, frequency 5,079), `step` (5,047),
`make` (44 bytes, 4,979).

**Native context specialization.** After inlining: 333 nodes, 26 `CheckMaps`, 8 `CompareMaps` (the polymorphic `q.x`,
`q.y` in `step` and `o.x`, `o.y` in `sumX`, which see the literal's map and Point's), 25 `LoadField`, 11 `StoreField`,
one `JSCreate` (`new Point`) and one `JSCreateLiteralObject` (`make`'s literal).

**Typed lowering** turns the two creations into `Allocate` and field stores (344 nodes, 2 `Allocate`, 22 `StoreField`).
**Loop peeling** doubles the loop body (635 nodes, 52 `CheckMaps`, 4 `Allocate`).

**Load elimination** removed 44 of the 52 `CheckMaps` and 37 of the 62 `LoadField`s. The removed loads include every
reload of `acc`'s fields after a store, and every load of a field of the two new objects:

```
removed 4x LoadField[+24] @ step | L13:12 return p.x + p.y;     (acc.x, just stored by p.x = …)
removed 4x LoadField[+32] @ step | L13:18 return p.x + p.y;
removed 4x LoadField[+24] @ sumX | L16:12 return o.x + o.y;     (a.x, b.x: the values just stored into the new objects)
removed 2x LoadField[+40] @ run  | L24:66 … a.z
```

**Escape analysis** removed both allocations: `JSCreateLiteralObject` at `make` L8 and `JSCreate` at `run` L23 are gone
after escape analysis, `Allocate 4 → 0`, 14 `ObjectState` nodes describe them for deoptimization, and the stores into
them went with them (`StoreField 44 → 8`, `LoadField 25 → 9`, `CheckMaps 8 → 2`).

**Code.** The last graph: 397 nodes, 2 `CheckMaps` (on `acc`, one per peeled copy), 9 `LoadField`, 8 `StoreField`. Per
iteration the code compares the closures loaded from the context with constants (`cmpq [rdi+0x27],r8 ; object:
<JSFunction make>`), checks `acc`'s map once, and updates `acc.x` and `acc.y`, the second `step` reusing the values of
the first (`sources/v8-compare/props.v8-disasm.txt`):

```
0x…4ba5  REX.W movq r9,0xa0de0c58649        ; object: <Map[40](HOLEY_ELEMENTS)>  (Point)
0x…4baf  REX.W cmpq [rdx-0x1],r9            ; acc's map, once
0x…4bb9  REX.W movq r9,[rdx+0x17]           ; acc.x
0x…4bbd  REX.W sarq r9, 32
0x…4bc1  addl r9,r11                         ; + a.x, a register: a is virtual
0x…4bc4  andl r9,0x3ff
0x…4bd9  REX.W movq [rdx+0x17],r12          ; acc.x = …
 …                                           ; acc.y the same
0x…4c34  addl rbx,rcx ; jo …                 ; t + …: an int32 add with an overflow check
0x…4c3c  leal rcx,[rsi+r9*1]                 ; the second step: acc.x + b.x from r9, no reload
```

### 5.3 Ours

**tjs.** 6 calls inlined (198 bytes); 2 of 4 new objects virtual: the loop's `make()` literal and `new Point`. The two
left real are `acc`, made before the loop by a direct call of `Point`'s constructor that is not inlined there
(`escapes: call_direct`), and the literal in `make#direct`, which escapes by its `ret`. `run` has 704 values: 145 in the
speculative region, 559 cold. The speculative region's named accesses are all on `acc`:

```
  4x named_load .x [1/1x1]     4x named_load .y [1/1x1]
  2x named_store .x [1/1x9]    2x named_store .y [1/1x9]
```

`step`'s `return p.x + p.y` reloads both fields it has just stored, and the second `step` reloads them again. The loop
also has one `addition_guard [x,y]` (the virtual Point's additions, D7), a `load_context_slot` for `Point` and a
`closure_is Point` (one `IsClosureOf` call per iteration).

**Representations across inlined calls.** An inlined body keeps the representations `numbers.ts` chose for the callee
alone. `sumX(a)` inlined (`sources/v8-compare/props.run.tjs.txt`):

```
sumX:b0.i5:
    %982 = int32_to_float64 %298        ; a.x: an int32 in the caller (a is virtual)
    %983 = int32_to_float64 %303
    %471 = float64_add %982, %983        ; sumX's o.x + o.y, typed float64 in sumX
    %472 = float64_to_tagged %471
    …
    %142 = untag_int32 %472, %812        ; the caller wants an int32: untag, with a bailout state
    %143 = int32_add %122, %142
```

`step`'s result is `untag_float64` of the two reloaded fields, `float64_add`, `float64_to_tagged`, then the caller's
`untag_int32`. `inline.ts`'s `simplify()` folds `untag_int32(int32_to_tagged y)` but not this chain. In x86 one such
round trip is the 14-instruction block `.L__ctkw_f296_504` (`cvtsi2sd`, `addsd`, `cvttsd2si`, the overflow and −0
tests), executed once per iteration. TurboFan, whose typer runs on the inlined graph, adds int32s (`addl rbx,rcx ; jo`).

**mid and executed.** `run#direct` has 8,492 values after mid's optimizer (2,698 in cold blocks). Per iteration, 928.0
instructions: 911.0 in `run#direct` and 17.0 in one `IsClosureOf` call; 380 in inline-cache blocks; 110 stack-slot
accesses. The hottest block, `.L__ctkw_f296_32`, moves `i & 255`, `(i >> 8) & 255`, `i & 7`, `i & 15` and `i & 31`
through stack slots before the inline-cache sequences.

### 5.4 Side by side

| | TurboFan (`run`, OSR) | ours (`run#direct`) |
|---|---|---|
| inlined | `sumX` ×2, `Point`, `step` ×2, `make` | 6 calls, 198 bytes |
| loop allocations removed | 2 of 2 (escape analysis) | 2 of 2 in the loop (virtual.ts; 2 of 4 over the program) |
| map checks per iteration | 1 (`acc`) | one compare per access: 12 accesses, and the `addition_guard`'s entries |
| loads of `acc`'s fields per iteration | 2 | 8 |
| stores to `acc`'s fields per iteration | 4 | 4 |
| callee checks | `cmpq [context slot], <JSFunction>`, inline | one `IsClosureOf` call |
| `t + step(…) + …` | int32 adds with overflow checks | float64 adds in the inlined bodies, boxed and untagged at each return |
| allocation per iteration | 0 | 0 |
| executed per iteration | 84.1 | 928.0 |

### 5.5 Findings, ranked

The gap is 843.9 instructions per iteration.

- **P1. The inline-cache sequences for `acc`: 380 (45%).** Twelve probes where TurboFan has one map check, two loads and
  four stores. The six extra loads are store-to-load forwarding, which TurboFan's load elimination does and which
  nothing in our pipeline can do while the accesses are opaque `named_load` and `named_store` ops.
- **P2. Spills: 110 (13%).** The loop's values do not stay in registers across the inline-cache sequences.
- **P3. Representations of inlined returns: about 60 (7%).** Four float64 round trips per iteration (`step` ×2, `sumX`
  ×2), each with a box and a checked untag.
- **P4. The callee check: about 25 (3%).** One `IsClosureOf` call per iteration.

Allocation is no longer part of props's gap: both compilers allocate nothing per iteration.

## 6. nbody

### 6.1 The kernel

`advance(bs, dt)` updates five `Body` objects' seven double fields: an inner loop over the 10 pairs computes the
distance and updates both bodies' velocities (`a.vx -= dx * b.mass * mag`, three per body of the pair), and a second
loop moves the positions. V8 compiles `advance` alone (node's `run` stays in Sparkplug and calls it 2,000 times). Our
tjs inlines `advance` into `run` (1 call, 378 bytes), so our hot function is `run#direct`.

### 6.2 V8, phase by phase

**Tiering.** `advance` is compiled once, without OSR, after 279 invocations (compile 0, 2,756 bytes of code). It inlines
nothing; `Math.sqrt` becomes `Float64Sqrt`.

**Specialization and double fields.** After the inlining phase: 37 `CheckMaps`, 64 `LoadField`, 9 `StoreField`, 9
`CheckNumber`. `Body`'s fields have the Double representation, and V8 12.4 keeps such a field as a pointer to a mutable
HeapNumber box the object owns: a read is two loads (`LoadField[+24]`, the box; `LoadField[+8]`, its value) and a write
stores into the box (`StoreField[+8]`). The capture's map events show why the checks carry `TryMigrateInstance`:
`Body`'s map went through seven transitions (`x` … `mass`), seven deprecations (the fields' representation changed after
the first bodies), and seven transitions again.

**Loop peeling** doubles the inner loop (567 nodes, 72 `CheckMaps`, 125 `LoadField`). **Load elimination** removes 66
of the 72 `CheckMaps` and 50 of the 125 `LoadField`s; 6 `CheckMaps` remain: `bs`'s, `a`'s (once per outer iteration),
`b`'s (once per pair) and the position loop's. `b.mass` is loaded once per pair, `a.mass` once per outer iteration.
**Escape analysis** finds no allocation. **Simplified lowering** makes the arithmetic `Float64Mul` and its kin on unboxed
values; two `CheckedTaggedToFloat64` remain, one of them `dt`, a tagged parameter checked in the loop.

**Code.** One pair of the inner loop (`sources/v8-compare/nbody.v8-disasm.txt`):

```
0x…4fc3  REX.W movq rcx,0x184752098f89     ; object: <Map[144](HOLEY_ELEMENTS)>  (Body)
0x…4fcd  REX.W cmpq [r12-0x1],rcx          ; a's map
0x…4fd8  REX.W movq r8,[r12+0x17]          ; a.x's box
0x…4fdd  vmovsd xmm0,[r8+0x7]              ; a.x
0x…4ff1  REX.W cmpq [rsi-0x1],rcx          ; b's map
0x…4ffb  REX.W movq rdx,[rsi+0x17]
0x…4fff  vmovsd xmm1,[rdx+0x7]             ; b.x
 …
0x…502d  vsubsd xmm2,xmm2,[r15+0x7]        ; dy: b.y read straight into the subtraction
0x…50a5  vsqrtsd xmm6,xmm6,xmm1
0x…50b7  vdivsd xmm1,xmm0,xmm1             ; mag
0x…50bf  vmulsd xmm7,xmm4,xmm6             ; dx * b.mass
0x…50c3  vmulsd xmm7,xmm7,xmm1
0x…50c7  vsubsd xmm5,xmm5,xmm7
0x…50cb  vmovsd [r12+0x7],xmm5              ; a.vx -= …, into its box
```

About 110 instructions per pair; node's count is 1,063.5 per `advance` (10 pairs and the position loop).

### 6.3 Ours

**tjs.** `run` (with `advance` inlined) has 966 values, 198 of them in the speculative region: 27 `named_load` (`.x`
`.y` `.z` `.vx` `.vy` `.vz` three each, `.mass` six, `.length`, `.sqrt`, `.round`), 9 `named_store` (kinds 25: own
field, transition, double), 3 `keyed_load`, 27 `untag_float64`, 20 `float64_mul`, 8 `float64_add`, 6 `float64_sub`, 31
`bailout_state` (`sources/v8-compare/nbody.ours-run.txt`). `a.mass` and `b.mass` are each loaded three times per pair;
TurboFan loads `b.mass` once per pair.

**Double fields.** CTK-JS-015's boxes written in place hold: 0 bytes allocated per `advance`, against 1,520 before
CTK-JS-015. A load of a Double field goes through the inline-cache sequence and then the box. The hottest block,
executed 10 times per `advance`, is a load's field block (27 instructions); the store paths (`.L__ctkw_f302_532` and its
siblings, 13 instructions, 10 times per `advance`) test the Double bit before writing into the box.

**Executed.** 15,365 instructions per `advance`: 6,833 in inline-cache blocks (44.5%), 552 makings of the vector's
address (about 276 two-word probes per `advance`, 27 per pair), 827 stack-slot accesses, and 6,123 `mov`s in all
(`sources/v8-compare/nbody-20000.instr-mix.txt`: `mov 6123.0, test 1547.0, and 1337.0, movsd 1022.0, lea 988.0, jne
926.0, je 832.0, jmp 558.0`). The arithmetic is a small part: `mulsd 160`, `addsd 65`, `subsd 60` per `advance`.

### 6.4 Side by side

| | TurboFan (`advance`) | ours (`run#direct`) |
|---|---|---|
| map checks per pair | 1 (`b`; `a` once per outer iteration) | one per access: 27 loads and 9 stores per pair, two-word probes |
| double field read | box load, `vmovsd` | inline-cache probe, field block, Double test, box load |
| double field write | `vmovsd` into the box | inline-cache probe, Double test, store into the box |
| `.mass` loads per pair | 1 (`b.mass`) | 6 |
| HeapNumber allocations per `advance` | 0 | 0 |
| executed per `advance` | 1,063.5 | 15,365.0 |

### 6.5 Findings, ranked

The gap is 14,301.5 instructions per `advance`.

- **N1. The inline-cache sequences: about 6,500 (45%).** 6,833 instructions in inline-cache blocks; TurboFan checks one
  map per pair and reads boxes at constant offsets.
- **N2. Moves, spills and control flow below mid: most of the rest.** 6,123 `mov`s, 827 stack-slot accesses and 558
  unconditional jumps per `advance`, and the 32-bit address computation at each field (`mov esi, esi; lea eax, [r12 -
  1]; lea esi, [rsi + rax]`, then `[r15 + rsi]`). This is the backend's register allocation and our heap's linear-memory
  addressing; with constant offsets (section 9) the address becomes `[r15 + reg + (offset − 1)]`.
- **N3. Redundant loads: 40 probes per `advance`.** Four extra `.mass` probes per pair, which TurboFan's load
  elimination removes.

Track B's fused branches, not in this tree, address part of N2's compares and branches.

## 7. Tiering, deoptimization, OSR

| kernel | V8's compiles of the hot code | OSR | deopts | for us |
|---|---|---|---|---|
| sched | `Scheduler.schedule` once, after its callees were compiled alone | yes | 1, at the loop exit (`@79`, feedback `UNINITIALIZED`) | nothing: we compile ahead of time |
| props | `run` once | yes | 0 | nothing |
| nbody | `advance` once, after 279 calls | no | 0 | nothing |

Two points bear on our structure. V8 reads a callee's compiled code when it inlines it ("existing opt code's inlined
bytecode size: 41" for `send`): its budget counts what the callee inlined, as `inline.ts` does. And OSR is what makes
sched's and props's loops optimized in V8 at all, since each loop is in a function called once. Track C's finding that
V8's Wasm tiers up only on entry is the same fact on the Wasm side, and `tierUpOnEntry` is the right response to it.

Deoptimization costs nothing in these kernels: sched's one deopt happens after the work. TurboFan's `ObjectState`s for
props's virtual objects (14 in the last graph) correspond to our virtual objects' materialization at bailouts.

## 8. The two pipelines, side by side

```
TurboFan (pipeline.cc)                               apps/js (whole.ts speculateWhole, then lowering)
--------------------------------------------         -----------------------------------------------------
graph builder: JSLoadNamed, JSCall, …                translate ign → tjs; numbers.ts types each function
inlining phase:                                        alone; with the profile, per function:
  JSNativeContextSpecialization:                       named_load / named_store with IC entries (accessPlan)
    feedback → CheckMaps + LoadField[offset]           closure_is dispatch on call targets
    prototype constants under map dependencies
  JSInliningHeuristic: small at once, then by        inline.ts: hot call_direct, callees first, 460 / 920
    frequency; dispatch reused for Phi callees         simplify(): box/unbox pairs only
typer on the whole graph, after inlining             (no retyping after inlining)
typed lowering
loop peeling                                          (no loop peeling)
load elimination with value numbering:                (no pass over maps or fields)
  maps and fields per object; CheckMaps removed,
  loads forwarded
escape analysis                                       virtual.ts: virtual objects
simplified lowering: representations                 lowering: each named_load → an IC sequence (ics.ts)
Turboshaft: store-store elimination, isel, RA        mid: simplify, gvn, licm (loads and calls are effects);
                                                      backend: isel, register allocation
```

The difference that explains most of the gap is on the right, between `inline.ts`/`virtual.ts` and lowering. Once the
bodies are inlined, TurboFan holds every property access as explicit operations on known maps at constant offsets, and
a dataflow pass over the effect chain removes what is redundant. Our accesses stay opaque ops until `ics.ts` expands each
into a sequence that reads its entries from memory, and by then nothing can remove them: mid sees loads from the
feedback vector and from objects, and calls, all of them effects.

## 9. What this means for our structure

Each recommendation names its evidence and the code it changes, in priority order; sched's property access is first.

**R1. Split a profiled named access into a map check and a field access at a constant offset, in tjs.** TurboFan's
`CheckMaps` + `LoadField[+off]` is what everything after it builds on (S1, P1, N1). A profiled site whose maps all keep
the key at the same place becomes `check_map o, M…` (a guard with a bailout state, one compare per map) and
`load_field o, off` or `store_field o, off, v` (one load or store; a Double field's box path explicit).

- *Where the offset comes from.* The profile records each map's path (`m23: object:prototype [id, next, queue, kind,
  count, state, dest]` in sched's profile), so a field's index in the path fixes its place in an object of that path,
  given the runtime's rule for in-object slots (`rtq/classes.ts`, `InitialMap`). A site whose maps disagree on the place
  is split by map (R3). If the path cannot decide between the object and its properties store, the profile records the
  handler's offset and bits per entry (`profile.ts`; the miss handler has them when it fills an entry).
- *Where the map comes from.* A map's identity is a run-time value in our heap. Either the check compares with the
  entry's map word, loaded once per object per region (R2) rather than once per access, or the profiled maps are made in
  the image so their addresses are constants (TurboFan's `movq r11, <Map>` form). The first is enough for R2; the
  second also removes the entry load, but changes the image's construction (`image.ts`) and how transitions find
  existing maps.
- *Prototype constants.* A holder-kind load whose profile says `constant F` (sched's `.ready`, `.take`, `.send`,
  `.append`) becomes the constant under the prototype-epoch guard that `ics.ts` already compares, checked once per
  region (R2), not a probe per access.
- Files: `apps/js/src/whole.ts` (`accessPlan`, lines 208–247, and the translation of `get_named`/`set_named`, lines
  714–715: emit the new ops), `apps/js/src/tjs.ts` (the ops), `apps/js/src/ics.ts` (their lowering; today's sequences
  stay for unprofiled and cold sites), `apps/js/src/profile.ts` (offsets, if the paths do not suffice).

**R2. A tjs pass that tracks maps and fields through the speculative region: TurboFan's load elimination.** After
`inline.ts` and `virtual.ts` (`speculateWhole`, `whole.ts:132–134`), a forward dataflow over the speculative region
keeps, per object value, its known maps, and per object and offset, the value the field holds. It removes a `check_map`
whose maps contain the known ones, replaces a `load_field` by the known value, records each `store_field`'s value, and at
a loop header keeps only what the loop cannot change: a store kills its field, an op that may run JavaScript kills
everything (`load-elimination.cc:1303`). Evidence: load elimination removed 62 of 86 map checks in sched, 44 of 52 in
props, 66 of 72 in nbody, and 14, 37 and 50 loads. A `check_map` after a dispatch branch (R3) gives the arm its map; that
is how every check of `this` in sched's `run` arms went. Field types are the step after: TurboFan's `LoadField` records
the loaded value's map when the field has a field type (`load-elimination.cc:990`), which removed the checks of `p` in
`Packet.append`; our profile's paths would have to carry it. Files: a new `apps/js/src/maps.ts`, run in
`speculateWhole`. It needs R1's ops and a list of the tjs ops that cannot run JavaScript (`virtual.ts`'s `SAFE` set is a
start).

**R3. Dispatch a polymorphic call on the receiver's map, sharing the method load's compares.** TurboFan's `t.run(this)`
is the `CompareMaps` chain of the `.run` load, with the call duplicated into each arm (`TryReuseDispatch`): no method is
loaded and no closure compared. Ours is a three-entry probe of `.run` and up to three `IsClosureOf` calls (S2). With R1,
D3's dispatch in `whole.ts` (lines 755 and 781) becomes a map switch on `t` (`Worker`'s map → `Worker.run`, `Handler`'s
→ `Handler.run`, `Sink`'s → `Sink.run`) whose arms know `t`'s map; the profile has both the load's maps and the call's
targets at each site. Where no polymorphic load comes before the call (props's `new Point`, a closure from a context
slot), `closure_is` stays, lowered inline (R4).

**R4. Keep the small runtime helpers inline whatever mid's caller limit.** `IsClosureOf` and `WriteBarrier` are calls in
sched (6 and 3.33 per step) and props (1 per iteration) because `packages/mid/src/opt/inline.ts`'s `MAX_CALLER` (4,000
values) stops at the functions tjs inlining grew (17,000 values). Lower `closure_is` inline at `whole.ts:1378` (a Smi
test, an instance-type test, a load of `shared`, a compare), as 03c19a9 did for `ConvertReceiver`, and emit the write
barrier's range test and card store inline (`rtq/gc.ts:190`). The same limit will stop every helper mid is expected to
inline into a grown function; marking such helpers `meta.alwaysInline` (bounded by `MAX_ALWAYS_CALLER`, 40,000) is the
general form. Expected: about 150 instructions per sched step (S2).

**R5. Retype after inlining, or narrow at the inlined call's boundary.** TurboFan's typer runs after inlining on the
whole graph; our representations are chosen per function before `inline.ts`, so an inlined `sumX` adds float64s that the
caller then untags as an int32 (P3). Either rerun the number types over an inlined copy with the caller's argument
representations (`numbers.ts` over the copy), or extend `inline.ts`'s `simplify()` to fold
`untag_int32(float64_to_tagged(float64_add(int32_to_float64 a, int32_to_float64 b)))` into `checked_int32_add a, b` (and
`sub`), keeping the bailout state. The first is the structural fix; the second covers props.

**R6. Then the backend: spills, moves and addressing.** N2 and P2 are below mid and need their own investigation:
register allocation around the inline-cache sequences, the `mov` count, unconditional jumps. R1 lowers the pressure:
each access becomes one compare and one load instead of a five-block sequence with four live temporaries.

What not to do next: more allocation work on these kernels (0 per unit on both sides), and per-access map-check sharing
without constant offsets (Track C's proposed next step). The second would remove the entry-map compares of repeated
accesses but leave each access's handler load, offset arithmetic and Double test, most of its 46 instructions (the
field block alone is 27).

## 10. What contradicts Track C or the design

- **"No call left in its speculative region" (Track C diary, step 14).** True of tjs, not of the code: the lowering of
  `closure_is` and of tagged stores makes calls of `IsClosureOf` and `WriteBarrier`, which mid's inliner does not inline
  into the grown `Scheduler.schedule#direct` (6.00 and 3.33 calls per step, measured).
- **"116 named loads and stores" in sched's loop.** 116 is the whole function's count. The speculative region, which the
  loop runs, has 75 (49 loads, 26 stores) and 3 keyed loads; the other 41 are in cold blocks.
- **"One map check per object per inlined body instead of one per access" as the next step.** TurboFan goes further:
  its map knowledge spans all the inlined bodies and the loop (load elimination over the whole graph), its offsets and
  method constants are compile-time facts, and a polymorphic site whose maps agree on the field needs one load. A
  per-body check with run-time entries keeps most of each access's cost (section 9, last paragraph).
- **"Polymorphic sites tested in sequence."** V8 does test in sequence (`CompareMaps` chains), but once per object, at the
  dispatch, after which the arms know the map; and where the maps agree on a field it tests nothing in sequence
  (`t.queue`'s three maps: one three-map `CheckMaps` and one load).
- **The design's weight on allocation (D7) for these kernels.** Virtual objects match TurboFan's escape analysis on props
  (2 of 2 in the loop), and nbody allocates nothing per step since CTK-JS-015. The remaining gap is elsewhere on all
  three kernels.
- **Inlining budgets.** Our 460 and 920 match V8's flags, but V8 also inlines functions of at most 27 bytes at once,
  outside the queue, and keeps its budget per caller; `inline.ts`'s statistics count bytes over the program (sched 869),
  which is not comparable with V8's 522 for `Scheduler.schedule`.

## 11. Reproducing

From the worktree's root, with trace-repl and node 22.23.5 installed:

```sh
T=ttmp/2026/12/10/CTK-JS-017--…; OUT=/tmp/v8c
$T/scripts/v8c-01-capture.sh $OUT            # captures and training profiles (about one minute)
$T/scripts/v8c-02-v8-sources.sh              # TurboFan's sources, pinned by tag, sha256 printed
$T/scripts/v8c-03-dump-v8.sh $OUT            # TurboFan's graphs and events, as JSON
for k in sched props nbody; do node $T/scripts/v8c-04-annotate.mjs $OUT $k; done
(cd apps/js && node --conditions=ctk-source --stack-size=4000 ../../$T/scripts/v8c-05-ours.ts $OUT/sched-200000.js $OUT/sched.prof.json Scheduler.schedule)
trace-repl eval --addr … --session … --arg kernel='"sched"' --arg hot='"Scheduler.schedule"' < $T/scripts/v8c-06-site-join.js
$T/scripts/v8c-08-count-instructions.sh $OUT # per-unit counts under callgrind (builds with v8c-07)
$T/scripts/v8c-10-callgrind-profile.sh $OUT  # per function, with call counts
(cd $OUT/count && valgrind --tool=callgrind --dump-instr=yes --compress-pos=no --compress-strings=no \
  --callgrind-out-file=sched-1000000.instr.callgrind ./native/ctkc-wasi ./sched-1000000.so program)
node $T/scripts/v8c-11-instr-mix.mjs $OUT/count sched-1000000 1000000 __ctkw_f567 156401
$T/scripts/v8c-12-inlining-trace.sh $OUT
for k in nbody props sched; do for n in 100 200; do …; node --conditions=ctk-source $T/scripts/v8c-09-alloc-count.ts K-N.js K.prof.json; done; done
```

`__ctkw_f567` is `Scheduler.schedule#direct`'s symbol in that build (`sched-1000000.so.names.json` names every index), and
156401 is the feedback vector's tagged address, the constant every entry load starts from. The outputs this document
quotes are in `sources/v8-compare/`; the diary is `log/06-v8-compare-diary.md`.
