---
Title: V8 compare diary
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The diary of the V8-against-ours analysis (analysis/01): captures with trace-repl, TurboFan's phases on sched, props and nbody, our tjs/mid/native on the same functions, instruction counts per unit under callgrind, every failure with its command."
LastUpdated: 2026-12-11T15:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# V8 compare diary

The analysis agent's diary for `analysis/01-v8-vs-ours-sched-props-nbody.md`. Worktree `compiler-toolkit-wt/js-017v`,
branch `ctk-js-017/v8-compare`, at 03c19a9 (Track C's head). Entries in order, oldest first. Read-only analysis: no
compiler change, no gate request, no timing run.

## Step 0 — the request

The user's question, as the coordinator relayed it: "were you using trace-repl to analyze the v8 work and how its
optimization approach might give us insight into how to structure our own?"

The coordinator's brief (abridged): use trace-repl to compare TurboFan (node 22.23.5, V8 12.4) with our compiled code on
sched, props and nbody; per kernel, inlining, map checks and property access, allocation, double fields in nbody,
deoptimizations and tiering, and anything structural, naming the V8 phase and source file in
`~/.cache/ctk-js/v8-12.4.254.21/` and the place in our code that would change. Output: this ticket's
`analysis/01-v8-vs-ours-sched-props-nbody.md`, this diary, scripts `scripts/v8c-*`, outputs in `sources/v8-compare/`;
commit and push to `ctk-js-017/v8-compare`, no PR.

The addition, relayed during the work, quoted as received:

> Addition from the user (2026-12-11): "and have it write a detailed report". So the analysis doc should be a full,
> detailed report, not a summary. For each kernel:
> - the method (exact captures and queries);
> - V8's pipeline on that kernel phase by phase (inlining, typed lowering, load elimination, check elimination, escape
>   analysis, representation selection, scheduling), with the quoted graph or code excerpts that show each effect;
> - our pipeline on the same functions (tjs, mid, native), with listings;
> - side-by-side tables of counts;
> - findings ranked by estimated share of the gap, each with its evidence;
> - "What this means for our structure", with concrete design consequences and the files they touch.
> Write in textbook style: no analogies, explain each V8 mechanism before using it, real numbers only (load the
> `textbook-authoring` skill). Also put a copy in the Obsidian vault at
> `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/12/<DD>/PROJECT REPORT - CTK-JS-017 V8 against ours on
> sched, props and nbody - A Technical Deep Dive.md` (load `obsidian-vault-writing`; `git pull --rebase`, stage only
> your file, commit; push only if `git log origin/main..HEAD` lists only your commit). Quote this message in your diary.

## Step 1 — reading

Read `apps/js/docs/trace-repl.md`, `trace-repl help trace-repl-v8-guide`, CTK-JS-015's `scripts/02-v8-evidence.sh` and
its diary step 4 (the `pkill -f` pitfall: stop servers with `pgrep -f '^trace-repl serve'` and `kill`), and Track C's
diary (`log/04-track-c-diary.md`, in this tree). The kernels are in `apps/js/bench/` (the brief said `tools/bench-js`;
`tools/bench-js/js.ts` holds their sizes: sched and props train at 20000, nbody at 2000).

`npm install` at the worktree's root first (no node_modules in the new worktree).

## Step 2 — captures (`scripts/v8c-01-capture.sh`)

```
$ scripts/v8c-01-capture.sh /tmp/…/v8c
… nbody: N 2000, training N 2000: 4.6M
real 56 s
```

Capture tables (from `cap-K.v8.log`, `cap-K.ctk.log`):

```
| cap-sched | sched | sched-200000.js | 17 | 5 | 92 | 15 | 129 | 45 | 32 | 1 | 608071 | 2.34 |   (functions, compiles, tier, compile, ic, map, feedback, deopt, bytes, s)
| … sched.ours | sched-200000.js | 17 | 17 | 0 | 17 | 17 | 75 | 39892538 | 4705803 | 16.26 |
| cap-props | props | props-200000.js | 6 | 5 | 35 | 15 | 20 | 8 | 43 | 0 | 452744 | 2.29 |
| cap-nbody | nbody | nbody-2000.js | 6 | 1 | 32 | 3 | 70 | 24 | 80 | 0 | 342852 | 1.59 |
```

The `profile` command prints the profile's text on stderr; harmless, sent to the terminal.

## Step 3 — first queries; failures

- A cell declaring `const S=…` failed the second time: `SyntaxError: Identifier 'S' has already been declared … top-level
  let, const and class names last for the whole session`. All later cells are wrapped in `(() => { … })()`, and shared
  helpers are `globalThis.` assignments.
- `measures.op:call` is not a field of ctk stages: `QueryError: [unknownField] measures field "op:call" is unknown`.
- `attrs.type` is not a field of the last TurboFan stage: `QueryError: [unknownField] attrs field "type" is unknown.
  Valid: chain, edges, inlining, origin, position`.
- `--arg kernel='"sched"'` makes `args.kernel`, not a global: `ReferenceError: kernel is not defined`. The site-join cell
  reads `const { kernel, hot } = args`.
- TurboFan nodes made from inlined functions have `site: null`: their origin chain is one entry in `V8.TFInlining`
  (`{"phase":"V8.TFInlining","node":675,"op":"CheckMaps","reducer":"JSNativeContextSpecialization"}`), `inlining: 8`,
  `position: 671`. A source position is an offset in the captured file (checked: position 2484 is line 94 column 15,
  `ready() && tries < 4`, as the site record says), so `v8c-04-annotate.mjs` maps positions to lines and inlining ids
  to `compiles().inlined[id]`.

## Step 4 — V8's side (`v8c-03-dump-v8.sh`, `v8c-04-annotate.mjs`)

The local V8 copy has no compiler sources. `scripts/v8c-02-v8-sources.sh` fetches 18 files of `src/compiler` at tag
12.4.254.21 from raw.githubusercontent.com into `~/.cache/ctk-js/v8-12.4.254.21/compiler/` and prints their sha256
(`sources/v8-compare/v8-compiler-sources.sha256`).

sched (`sources/v8-compare/sched.v8-annotate.txt`):

```
Inlining                503 nodes; CheckMaps 80, CompareMaps 5, MapGuard 5, LoadField 43, StoreField 28, …
LoopPeeling             522 nodes; CheckMaps 86, CompareMaps 5, MapGuard 5, LoadField 49, StoreField 28, …
LoadElimination         430 nodes; CheckMaps 24, CompareMaps 5, MapGuard 5, LoadField 35, StoreField 28, …
EarlyOptimization       524 nodes; CheckMaps 24, CompareMaps 5, LoadField 35, StoreField 28, LoadElement 3, Call 8, TypeGuard 1
CheckMaps: 86 → 24 (62 removed)
LoadField: 49 → 35 (14 removed)
deopts: [{"function":"Scheduler.schedule","compile":4,"type":"deopt-eager","site.offset":79,"site.text":"SetNamedProperty <this>, [0], [19]","reason":"Insufficient type feedback for generic named access","feedbackAtCompile":"SetNamedSloppy UNINITIALIZED"}]
```

props: `CheckMaps 52 → 8`, `LoadField 62 → 25`; escape analysis: `457 JSCreateLiteralObject … @ make … gone after escape
analysis`, `240 JSCreate @ run … gone after escape analysis`, `Allocate 4 → 0`, `ObjectState 0 → 14`.

nbody: `CheckMaps 72 → 6`, `LoadField 125 → 75`, no allocation, `advance` compiled once at 279 invocations.

The map handles in labels (`0x1c331e10`) are not the map addresses of the IC events (`0x1b098261a1f9`); the disassembly's
`;; object:` comments give the addresses, and the IC events name the maps by their transitions (Worker's final map is the
target of `Transition dest`).

`v8c-12-inlining-trace.sh` (node with `--trace-turbo-inlining --trace-opt --trace-deopt`, no trace-repl): sched's
three `run` targets as one candidate ("JSCall node #93 with frequency 5290, 3 target(s)"), props's `sumX` ×2 and `Point`
as small functions, then `step`, `step`, `make` by frequency; nbody inlines nothing.

## Step 5 — our side (`v8c-05-ours.ts`, `v8c-06-site-join.js`)

sched (`sources/v8-compare/sched.ours.txt`):

```
inlined: 11 calls, 869 bytes of bytecode; refused: none
virtual objects: 0 of 6; real: escapes: call_direct 6
## tjs Scheduler.schedule: 676 values in 171 blocks; speculative region 328 values in 94 blocks, cold 348 in 77
## mid Scheduler.schedule#direct after mid's optimizer: 17000 values, 4555 in cold blocks, 1951 blocks
calls in hot blocks: WriteBarrier 171, CallFunction 15, IsClosureOf 13, GetProperty 1
```

`IsClosureOf` calls in a function where tjs has none: `whole.ts:1378` lowers `closure_is` to `rt.call('IsClosureOf', …)`,
and mid's inliner stops at `MAX_CALLER = 4000` values (`packages/mid/src/opt/inline.ts:48`). The ctk capture's mid stages
of `Scheduler.schedule` (`lower 19521, simplify 17497, gvn 17000, licm 17021, simplify 17000`) have no `inline` stage.

props: 2 of 4 objects virtual (`escapes: ret 1, escapes: call_direct 1`); `run#direct` 8,492 values; `JSDefineOwn` 69
calls in blocks not marked cold: the generic region's copies of `make`'s literal, which mid lowering leaves unmarked. So
"calls in hot blocks" counts calls in blocks not marked cold, not executed calls; the executed calls come from callgrind
(step 7).

nbody: the first run of `v8c-05-ours.ts` named `advance`, but callgrind (step 7) showed all instructions in `run#direct`:
tjs inlines `advance` into `run`. Rerun with `run` (`sources/v8-compare/nbody.ours-run.txt`).

## Step 6 — allocation (`v8c-09-alloc-count.ts`)

CTK-JS-015's `01-alloc-count.ts`, copied (only its first line changed):

```
nbody N=100: … allocated 4800 bytes      nbody N=200: … allocated 4800 bytes
props N=100: … allocated 1424 bytes      props N=200: … allocated 1424 bytes
sched N=100: … allocated 12248 bytes     sched N=200: … allocated 12248 bytes
```

0 bytes per unit on all three (CTK-JS-015's nbody: 1,520 per `advance` before its boxes).

## Step 7 — instruction counts (`v8c-07`, `v8c-08`, `v8c-10`, `v8c-11`)

`perf` is not usable (`/proc/sys/kernel/perf_event_paranoid` is 4); valgrind's callgrind counts instructions.

Failures, in order:

- `./native/ctkc-wasi sched-1000000.so program`: `ctkc-wasi: dlopen: sched-1000000.so: cannot open shared object file`
  (dlopen searches the library path for a name without `/`); `./sched-1000000.so` works.
- The first `v8c-08` run gave node `2624917086 / 1434099708 -> -595.4 per unit`: the larger size counted fewer
  instructions. Two runs of node on sched at N = 1,000,000 had counted 395,006,628 and 2,624,917,086. With V8's
  concurrent compiler thread, valgrind serializes threads, and the main thread runs unoptimized code for a varying time.
  With `--single-threaded`: 323,572,783 and 328,284,351 (1.5% apart). The script runs node single-threaded.
- Stopping that first run: `pkill -f '^/bin/bash .*v8c-08-count-instructions.sh'` stopped the script; its child build
  (`node … v8c-07-build-native.ts … props-3000000.js`) finished on its own; `kill 1126509` then said "no such process".
  The props-3000000 outputs were removed and rebuilt.
- `v8c-10`'s first parse of `callgrind_annotate --tree=caller` attributed calls to the wrong function: a function's
  callers come before its own line. Fixed. Its next run: `line 24: syntax error near unexpected token '('`, an apostrophe
  in a comment inside the single-quoted `node -e` program. Reworded.
- `v8c-11`'s first join: `warning: 1452 instructions in the text, 18596 disassembled`. The text parser stopped at the
  first `.Lx834:` label (only `.L__ctkw_f567_` labels were allowed). Then 18591 against 18596: objdump shows the
  assembler's alignment padding (`nop`, `data16 cs nop`), which is not in the text. Both fixed; props and nbody still
  differ by one instruction (8552/8553, 17143/17144), after their last executed blocks.

Results (`sources/v8-compare/count-instructions.txt`, `callgrind-profile.txt`, `*.instr-mix.txt`):

```
sched: … node … -> 150.3 per unit; ours-pgo … -> 1776.7 per unit; ours / node 11.82
props: … node … -> 84.1 per unit; ours-pgo … -> 928.0 per unit; ours / node 11.03
nbody: … node … -> 1063.5 per unit; ours-pgo … -> 15365.0 per unit; ours / node 14.45
== sched N 1000000: 1777681854 instructions
  1,661,332,078 (93.45%) ???:Scheduler.schedule#direct
  102,000,170 ( 5.74%) ???:IsClosureOf
  13,333,292 ( 0.75%) ???:WriteBarrier
  calls into: IsClosureOf 6000010 (6.00 per unit); WriteBarrier 3333323 (3.33 per unit)
sched-1000000 __ctkw_f567: … 1660.7 per unit
  in the inline caches' blocks (an entry read, or the field at the handler's offset): 1152.3 per unit, 69.4%
props-1000000 __ctkw_f296: … 911.0 per unit … 380.0 per unit, 41.7%
nbody-20000 __ctkw_f302: … 15365.0 per unit … 6833.0 per unit, 44.5%
```

## Step 8 — the report

Loaded the `textbook-authoring` skill; wrote `analysis/01-v8-vs-ours-sched-props-nbody.md` (docmgr `doc add --doc-type
reference`, as the vocabulary has no `analysis` type; moved to `analysis/01-…` as the brief names it; this diary was
`log/05-v8-compare-diary.md` from docmgr, renamed to 06 as the brief names it). Outputs quoted by the report copied to
`sources/v8-compare/`.

## Commits

- 62b14e5 `CTK-JS-017: V8 against ours on sched, props and nbody (analysis/01)`: the report, this diary, scripts
  `v8c-01`..`12`, `sources/v8-compare/`. Pushed: `git push origin HEAD:ctk-js-017/v8-compare` →
  `* [new branch] HEAD -> ctk-js-017/v8-compare`.
- Vault copy: go-go-parc e5c76a5, `Projects/2026/12/11/PROJECT REPORT - CTK-JS-017 V8 against ours on sched, props and
  nbody - A Technical Deep Dive.md` (vault frontmatter, a summary callout naming the source, the report's body).
  `git pull --rebase` first; only that file staged (two other agents' untracked CTK-JS-017 reports left alone);
  `git log origin/main..HEAD` listed only e5c76a5, so pushed: `b208a18..e5c76a5  HEAD -> main`.
- trace-repl servers stopped with `pgrep -f '^trace-repl serve'` and `kill`; none left.
