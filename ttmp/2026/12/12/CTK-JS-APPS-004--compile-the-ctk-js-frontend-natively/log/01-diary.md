---
Title: Diary
Ticket: CTK-JS-APPS-004
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native CTK JS frontend.
LastUpdated: 2026-12-12T23:26:05.77247204-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Diary

## Step 1 — Define the native workload

Compile the actual bundled source frontend to native code. Have it compile the Mustache bundle and verify bytecode with the host compiler. Try the frontend bundle itself as an input once the smaller application works.

### Prompt Context

**User requests, verbatim**

> Ok, so what ticket(s) would you make (just one if it's reasonably sized tasks) to address all these blockers so we can run markdownit, typescript, and ourselves natively?

> Ok, create 3 tickets and corresponding design doc (you don't ned to write them out in full, if you think you'll be able et amend them later with better information). Then implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the ticket and design from APPS-002 at `18641fb`.

### Why

Use the emitted frontend from APPS-002. Six native class factories currently fail. Extend class handling for getters, inheritance and super as required by the compiler. Test fresh identities, constructor returns and receiver binding. Account for typed views, weak keys and builtins as observed. Replacing the class definitions by hand would no longer test the original code.

### What worked

The APPS-002 host probes supplied executable inputs and reference values.

### What didn't work

The original native attempt is documented in APPS-002. The first failing stage is the starting point.

### What I learned

Separate the first native refusal from missing runtime APIs.

### What was tricky to build

Avoid carrying host facilities into the native execution as hidden dependencies.

### What warrants a second pair of eyes

Review coverage limits against the application input.

### What should be done in the future

Run the frontend as a native program with independent checks of its compiled results.

### Code review instructions

Start with the design and follow the linked evidence.

### Technical details

Commands run from the repository root. `S` denotes this ticket's scripts, `A` the APPS-002 scripts, `P` the APPS-001 scripts. Use batch for heavy commands.

## Step 2 — Run public method classes on the native runtime

The storage and number formatting dependencies landed in `2ac63f7`. I extended the class builder shared by both compilers.

### Prompt Context

See Step 1.

### What I did

Renamed the frontend evidence to publicMethods. The frontend already rewrites this, super and new.target. Implemented the environment, getter and setter pairing, prototype relationships and original receiver for calls through super. Forwarded error subclass prototypes.

### Why

The hash classes need derived construction. The assembler reads Label.bound and Assembler.last through getters. Several TypeScript factories contain super method calls.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` passed. `batch bash "$A/07-test.sh" --test-name-pattern derived` passed under forced collection.

### What didn't work

No new failures.

### What I learned

The implicit derived constructor must forward the original arguments and original target.

### What was tricky to build

Access to this before super needs a getter which can throw. The getter and setter on the prototype must preserve each other.

### What warrants a second pair of eyes

Review the class eligibility predicate with the existing reference protocol. Computed keys, private elements, fields and super assignments stay outside this slice.

### What should be done in the future

Implement weak-key caches with the existing collector.

### Code review instructions

Start in front/classes.ts then follow ClassBuilder, ClassConstruct, ClassInit and ClassRef in runtime/classes.rtq.

### Technical details

The internal constructor context stores body and derived flag at indices 2 and 3.

## Step 3 — Keep live cache entries during copying and run the frontend

The class changes are in `d970233`. The native driver now compiles the two inputs and verifies their ordered function keys.

### Prompt Context

See Step 1.

### What I did

Added WeakMap and WeakSet over shared collection storage and deferred tracing of the key/value pairs. Ran the actual APPS-002 frontend with a driver that supplies the original source texts.

### Why

The frontend caches AST shapes. The collector needs to copy live values without keeping an otherwise unreachable key alive through its own value.

### What worked

`batch bash "$A/07-test.sh" --test-name-pattern weak` passed with collection on every allocation. `batch bash "$P/00-run.sh" "../../$(basename $(dirname "$S"))/scripts/01-native.mjs" "$P" "$A"` returned 0. Native generated 47 and 671 keys in the expected order.

### What didn't work

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` first reported `collections.rtq:38:20: expected '=', found ';'`. After initializing t it reported `collections.rtq:40:9: new EphemeronTable: EphemeronTable has more than one map, so give it (map: …)`. Adding the plain map in rtq/heap.ts fixed this. The check then passed. The first diary append hit `SyntaxError: Invalid left-hand side in assignment` in the command wrapper. Fixed its quoting.

### What I learned

The existing ordered table can use its forwarding slot as a GC link for weak tables because these have no iterators.

### What was tricky to build

A value can reach a key from another table, so keep scanning until the allocation frontier stops advancing.

### What warrants a second pair of eyes

Check forced collection during resize. The per-key forwarding logic assumes keys are object pointers.

### What should be done in the future

Apply the same class builder and weak storage to the TypeScript run.

### Code review instructions

Compare `sources/native.json` with APPS-002 self.json. Inspect ProcessWeakTables before changing the collection table format.

### Technical details

The compiler under test is the pinned JS frontend. Its output comparison covers bytecode-derived identities. Native linking still uses the external CTK compiler.

## Step 4 — Distinguish V8 heap and process RSS and probe compiler dependencies

After `5ac816d` the user asked the following.

> if we compile CTK with node, how much heap is that?

> so it's 70 MB V8 vs 10 GB for our native build?

> so CTK compiled natively by CTK, building typescript, how much is that?

> oh, the native CTK doesn't have the lowering yet.

> what is needed for being abl eto compile it?

### Prompt Context

See Step 1.

### What I did

Extended the build driver with heap samples. Added a standalone frontend measurement and a browser-target bundle probe for the next two compiler boundaries. Preserved the APPS-004 inputs and validated the results against the original function keys.

### Why

Separate V8 heap and RSS, the compiler and the program it emits, and the CTK frontend and full TypeScript inputs.

### What worked

The minimal Node v22.23.5 probe printed total_size_before with --trace-gc-nvp and --expose-gc. The package import compiled a one-function input and resolved buildNative. `batch bash "$S/02-heap.sh"` confirmed the 671 keys and native outputs. V8 heap reached 69.6 MiB for the frontend-only case and 7.12 GiB for the APPS-004 native build. A tiny esbuild probe returned one IIFE output. The hosted translator then generated two IR functions.

### What didn't work

`batch bash "$P/00-run.sh" "../../$(basename $(dirname "$S"))/scripts/03-boundary.mjs"` found `new.target (at 706463)` in ctor, `a resumable function` in unwrap, and the assembly bundle failed with `Could not resolve "node:util"`, `Could not resolve "node:fs"` and `Could not resolve "node:url"`. A search using `apps/js/src/{runtime,ir,classes,translate,verify,front/*.ts}.ts` reported `zsh:1: no matches found: apps/js/src/front/*.ts.ts`. Repeated with the correct paths. The full native compiler driving TypeScript is not available.

### What I learned

The refusal sites are both interpreter helpers. Six missing globals were read on the small hosted translator path. Retain separate lists for reached operations and static dependencies.

### What was tricky to build

The backend is already portable through assembly. Its Node-based build wrapper mixes linking with the user-facing build. The Node profile recorder and runtime source reader are dependencies of whole-program lowering.

### What warrants a second pair of eyes

The largest sampled heap can miss a transient high between collections. Native AOT driver input includes the validation wrapper. These figures do not measure native self-hosted heap.

### What should be done in the future

First compile the two-function program to Ign in native CTK. Check its structure and execution, then add whole-program lowering and assembly generation.

### Code review instructions

See `sources/heap.tsv`, `sources/boundary.json` and the follow-up sections in design-doc/01.

### Technical details

The existing Node-hosted build finished successfully after the interruption. No new compiler behavior or runtime flags were added.
