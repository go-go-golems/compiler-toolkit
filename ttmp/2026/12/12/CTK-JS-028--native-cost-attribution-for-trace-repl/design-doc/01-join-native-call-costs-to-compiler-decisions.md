---
Title: Join native call costs to compiler decisions
Ticket: CTK-JS-028
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/native-costs.ts
      Note: Collect and resolve direct call costs
    - Path: repo://apps/js/src/stages.ts
      Note: Attach native calls to bytecode origins
    - Path: repo://packages/backend/src/x64/emit.ts
      Note: Mark allocated direct calls
    - Path: repo://ttmp/2026/12/12/CTK-JS-028--native-cost-attribution-for-trace-repl/sources/switch.json
      Note: Observed V8 and compiler rows
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T12:27:38.744189913-05:00
WhatFor: ""
WhenToUse: ""
---

# Join native call costs to compiler decisions

## Decision

A developer should be able to select the first comparison in React's getChildFormatContext and see the native calls the compiler emitted for that operation, how often each ran, and the instructions spent inside it. CTK-JS-027 manually matched literal values and disassembly. That breaks when the image, register allocation or layout changes. Instead, let the compiler identify calls at the last point where both the instruction and its origin are available.

The first release covers Linux x86-64, whole-program apps/js builds of deterministic JavaScript programs with Node reference output, and direct calls with JavaScript bytecode origins. Use the existing CTK stages capture. Cost collection explicitly runs the compiled input under Callgrind. Ordinary captures should continue to work without a native toolchain.

~~~text
bytecode key@offset ─── ign → tjs → mid → selected call after allocation
       │                                        │
       │                             local label + value origin
       │                                        │
       │                            linked ELF → nm → relative PC
       │                                        │
       │                             Callgrind edge at caller PC
       └──── native stage ← caller, target, PC, count, inclusive Ir
~~~

## Producer

1. Use the existing optimized program in apps/js/src/stages.ts. Its siteOfValue walks origin links. The toolkit's lowering and clone operations already keep these links. Resolve the site from the allocated x64 call. Avoid a parallel source map based on the order of IR operations, which changes when code is copied or moved.
2. In packages/backend/src/x64/emit.ts label direct call instructions only during requested collection. Let the linker resolve addresses. An ordinary local symbol occupies no machine code. Emitting a debug line table for every instruction would require an encoding of synthetic bytecode locations and inline stacks beyond this question.
3. Use the existing native build and WASI host. Match caller object and address in the uncompressed instruction profile to the same linked file's symbols. Only calls= records and their following cost lines supply descendant Ir. The adjacent self line measures the call instruction itself. Keep different PCs for duplicated code, including unexecuted copies. Verify stdout against Node before publishing costs.
4. Store rows in the existing stages file as an optional native track, with a content digest for the measured binary. Aggregate only repeated records for the same call PC. Sum executions of distinct copies for one site and target when asking about total invocations. Inclusive costs along nested calls overlap. No elapsed time, hardware cycles or savings are implied by these counts.

## Consumer

Extend trace-repl's pkg/ctk track list and query fragment. Reuse stages, typed site filters, node attributes and archive verification. A standalone postprocessor could print a table, but would lose the persistent query session and site joins. Keep cost collection opt-in on the capture command. Ordinary queries must distinguish an absent track from an observed zero.

## Acceptance

Use the six-render program in the neighboring ticket's pinned inputs. Compare Node stdout and the two consecutive string comparisons at offsets 10 and 20. CTK-JS-027 reported 9,942 calls and 904,722 inclusive Ir at each. Check separate addresses, a common target, and zero-cost cold copies where present. These are observations for this workload, not code generation guarantees. Test the cost parser with overlapping object-relative addresses and repeated entries. Exercise a real query in the Go domain.

## Later

- Attribute self cycles and arbitrary instructions after the backend can emit ranges for guards, spills and other operations.
- Extend to indirect calls and other targets once target identity and relocation rules are defined.
- Build paired flamegraphs after costs can be partitioned without summing nested inclusive edges.

## Using the implementation

The compiler producer is commit `ff03ae2` in compiler-toolkit. The trace-repl consumer is commit `25bde37` on branch `ctk-js-028/native-cost` in the separate trace-repl repository. The installed binary on this machine predates native costs. Run the capture and server from the new checkout. The old shell client can open and evaluate cells because the new server supplies the query library.

The repository's JS app needs its workspaces installed and the pinned Node 22.23.5 available. The native capture also needs GNU nm, a C compiler, and Valgrind Callgrind. Use a trusted input suitable for repeated execution. The profiler runs a native build and the capture compares its stdout to the reference. This workflow does not need perf privileges.

For this ticket's reproduction, start in the compiler worktree. Use CTK-JS-023's pinned React six-render source and training profile. The initial input preparation is described in CTK-JS-027 report 01. The two shell commands below use the same B variable in their respective shells. Use a fresh output path for a new capture. The existing local archive can be served again without repeating the measurement.

~~~sh
B=ttmp/2026/12/12/CTK-JS-028--native-cost-attribution-for-trace-repl
R=/home/manuel/code/wesen/go-go-golems/trace-repl-wt/js-028
batch bash "$B/scripts/01-capture.sh" "$R"
# In another shell, from compiler-toolkit
B=ttmp/2026/12/12/CTK-JS-028--native-cost-attribution-for-trace-repl
bash "$B/scripts/04-query.sh"
# Stop the first shell's server with Ctrl-C.
~~~

For a new program use the existing CTK capture command with `--ctk-native-costs`. For a single variant:

~~~sh
# From the trace-repl worktree. Set APP to the absolute apps/js path.
batch env GOWORK=off go run ./cmd/trace-repl capture program.js --domain ctk --ctk-js "$APP" --ctk-native-costs --variant c -o capture
~~~

### Query API

I used the existing node selection API instead of adding a second site handle and cost object. The equivalent of the proposed site-cost query, exercised on the running server, is:

~~~js
const f = a.variant("c").function("getChildFormatContext")
q.run(f.native({site: 10}).select("site.key", "attrs.pc", "attrs.calls", "attrs.inclusiveIr")).rows
~~~

`native(spec)` is shorthand for `stages("native").last().nodes(spec)`. For a full join, [script 03](../scripts/03-query.js) takes V8 sites as the left side, attaches tjs, final mid, native calls and optional TurboFan nodes by site. It keeps each list separate. Flattening two mid copies times two native copies would count each call twice.

| Node field | Meaning |
|---|---|
| site.key | Bytecode origin, shared by CTK and V8 for the same input |
| attrs.binary | SHA-256 of the measured linked shared object |
| attrs.pc | Call instruction address in that ELF image |
| attrs.caller | Machine function containing this copy |
| attrs.target | Direct callee from the compiler's function names |
| attrs.calls | Dynamic executions of this copy |
| attrs.inclusiveIr | Instructions executed in the callee and descendants through this PC |

The temporary binary and raw profile are released after the stage is built. The archive holds the digest and attributed rows. For a compiled function a captured stage with no matching rows means there is no directly attributed call for the selection. A zero-count row means an emitted call stayed cold. An ordinary capture lacks the native stage altogether.

### Observed result

[Saved query output](../sources/switch.json) from the six-render run, with Node output matched. This is the first joined run of the implementation, before the final diagnostics and documentation edits. CTK reported two generic comparisons in each site's tjs records. V8 feedback was InternalizedString at both. TurboFan attached CheckInternalizedString to the first site and Word64Equal to each.

| Bytecode | Native call PC | Calls | Inclusive Ir | Cold PC |
|---|---|---:|---:|---|
| 10 | 0x13117d | 9,942 | 904,722 | 0x132a25 |
| 20 | 0x131199 | 9,942 | 904,722 | 0x1336dc |

Each cold PC recorded zero calls and zero Ir. Both hot PCs target GenericStrictEqual. There were 81 attributed direct call instructions in the function. The 30 targeting GenericStrictEqual totaled 136,668 executions and 12,568,764 inclusive Ir. This reconciles with CTK-JS-027 independently of how the code was duplicated. The data identifies a lowering worth investigating. It cannot tell us how much time a replacement would save.

### Implementation map

- `packages/backend/src/compile.ts` passes the opt-in label map to `x64/module.ts` and `x64/emit.ts`. The direct-call case records the allocated value under a local symbol.
- `apps/js/src/native-costs.ts` joins linked symbols and Callgrind edges for the exact shared object. `apps/js/src/stages.ts` resolves the first reachable source location through existing provenance and records one native stage per selected compiled function.
- In trace-repl, `cmd/trace-repl/capture.go` and `pkg/ctk/capture.go` wire the opt-in. `pkg/ctk/model.go` registers the track. `pkg/ctk/query/84-ctk-domain.js` adds the query shorthand and help. The stage model and archive parser remain shared with the other compiler tracks.
