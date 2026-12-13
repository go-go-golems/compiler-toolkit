---
Title: Scheme research diary
Ticket: CTK-SCHEME-001
Status: complete
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/scripts/03-probe.mjs
      Note: Compile and compare the Scheme fixture
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/metadata-sample.txt
      Note: Two checks modes, native failure and metadata control
ExternalSources: []
Summary: "Evidence, commits and control experiments for a Scheme compiler design."
LastUpdated: 2026-12-13T17:22:28.828287891-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme research diary

## Step 1. Study the control boundary and define the experiment

The most consequential question for the Scheme port is whether a tail transfer preserves the surrounding computation. The current toolkit has both typed block parameters and explicit tail operations. I set up an experiment to compare them on fresh Mid input.

### Prompt Context

**User prompt (verbatim)**

> Do you think we can stasrt an agent to research how to port scheme to ctk, and how to port common lisp. Two in depth documnts, textbook authoring style, references, experiments, etc...

**User follow-up (verbatim, relayed by the coordinating agent)**

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

I own the Scheme study. The user needs architectural decisions supported by code and measurements, with sufficient material for subsequent implementation. The coordinator handles commits and publication. Starting revision `a4ece2a`.

### What I did

Created the ticket, design and diary with `docmgr ticket create` and `docmgr doc add`. Read the toolkit guide and design, gate guide chapters 1 and 8, and feature testing playbook. Located the Mid builder, Wasm translation, native call protocol and Elixir control model. Checked the R7RS small corrected report and identified the chapters governing proper tail recursion, syntax, lexical binding and control.

### Why

A tail recursive function that returns directly to the host can conceal a problem. The host may drive a chain of pending requests independently of a compiled caller. A nested call tests whether the caller receives the actual answer in time to do its own arithmetic.

### What worked

`command -v guile csi chezscheme scheme racket chibi-scheme gosh gambitc gsi` located /usr/bin/guile and /usr/bin/racket. The version probes reported Guile 3.0.9, Racket 8.10 CS and Node v24.18.0.

### What didn't work

`sed -n '1,65p' packages/run/src/index.ts` reported `sed: can't read packages/run/src/index.ts: No such file or directory`. The package exports in `packages/run/package.json` lead to `src/runtime.ts` and `src/run/native.ts`. `rg -n 'when.*rest|\.when' tools/gate/plan.ts` reported `rg: tools/gate/plan.ts: IO error for operation on tools/gate/plan.ts: No such file or directory (os error 2)`. The valid join modes are in `tools/gate/types.ts`.

### What I learned

`mid.program().finish()` produces a shell with empty Wasm bodies. The native entry selection in `packages/backend/src/x64/module.ts` consults those bodies for return-call instructions. The AArch64 module imports that function too.

### What was tricky to build

The direct tail op is effectful and the Wasm translator emits a typed dummy return behind it. Reproducing this convention with an ordinary Mid frontend tests both instruction selection and entry metadata.

### What warrants a second pair of eyes

Check the boundary between the C host loop and calls made by another compiled function. Shared implementation between two targets does not demonstrate both work.

### What should be done in the future

Exercise the candidate lowerings, measure outputs and graph shapes, and separate the conclusion for closed tail groups from the design for first-class control.

### Code review instructions

Read `packages/mid/src/program.ts`, `apps/wasm/src/translate.ts` around return_call, `packages/backend/src/x64/module.ts` around tailEntries and `packages/run/src/native/runtime.c` around ctkw_tail_invoke.

### Technical details

Use the local ticket gate, with explicitly declared ticket inputs and repeated checks modes. The trial covers a bounded integer subset and examines stack structure through the emitted Mid operations. No production change is part of this ticket.

## Step 2. Compile the group and isolate a native calling error

Commit `f696092` recorded the scope. I implemented a closed Scheme experiment, then changed just the module metadata to distinguish a frontend lowering error from native entry generation. The experiment found an observable difference in a compiled caller.

### Prompt Context

**User prompt (verbatim)**

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

The coordinating agent is handling shared code separately in CTK-MID-001.

### What I did

Added `scripts/01-mutual.scm`, `02-reader.rkt`, `03-probe.mjs` and `gate/71-scheme.ts`. Racket read the forms. Guile evaluated the original forms with independent calls. I declared Mid functions before constructing their bodies, built either parallel block transfers or tail calls, verified SSA and Mid, and executed both. The block case also produced a Wasm module. Each gate request ran in tmux. I recorded the command summaries and complete job output under `sources/`.

### Why

The inputs select each exit and force the two argument positions to exchange roles. Zero exercises the base case. One and two exercise both transfers. Three through five repeat the transitions with changed arguments. The adjacent even and odd long runs fit the toolkit's fuel budget while putting tens of thousands of calls between a caller and a return.

### What worked

Ran `npm run -s gate -- link ttmp/2026/12/13/CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/gate` and `npm run -s gate -- test --here --base a4ece2a --suites scheme/tail`. Local x64 request r1 passed on tree `ef63a7482ed007aa`. Repeated the same test command with an extra metadata control, r1 on tree `60a1f32e8cfe5721`. These are separate in-process schedulers. In both checks modes the fused function plus caller (8 blocks, 33 Mid values) matched all 16 Guile results in Mid, x64 and Wasm. The Wasm binary was 154 bytes. The separate functions (7 blocks, 30 values) matched in Mid.

### What didn't work

The first run reported `{"call":["answer",1],"scheme":104,"actual":4}` and six other mismatches on native separate functions. That comparison was intentionally diagnostic, so the test command exited successfully. The same seven disagreements appeared in both checks modes of the second run. `answer(65537)` returned −32764 instead of −32664. All calls directly into `left` matched. A log search `grep -n '^(fn\|{\)' .../first-sample.txt` yielded `grep: Unmatched ) or \)`. Searching the JSON prefixes directly located the records.

### What I learned

On this revision the native backend consults Wasm bodies for entry point generation. Mid builds a shell with empty bodies. In the separate-function run the native assembly exposed zero `__ctkw_tail_body` labels. The diagnostic changed only the shell by inserting one `return_call` marker per tail site. This restored two labels and all 16 results without changing the executable Mid functions. Those synthetic bodies are metadata for one experiment and were never serialized as Wasm.

### What was tricky to build

A host invocation has a pending-tail loop. With no wrapper on the native callee, the loop can resolve a pending transfer after the enclosing procedure has already returned. Then the inner result replaces the outer one. Keeping the same inputs for direct entry and compiled call made this visible. I saved the completed worker logs (`9b174a-j4` and `19123f-j3`), since early worker logs contained partial samples.

### What warrants a second pair of eyes

The x64 and AArch64 generators share the scan. Only local x64 has been measured. An exported target gets a generic entry. Private targets and indirect dispatch need explicit coverage in the production repair.

### What should be done in the future

After CTK-MID-001, remove the artificial control from the active experiment and require both lowerings to agree. Add a separate language-level control fixture for repeated continuation invocation and dynamic extent.

### Code review instructions

Compare `sources/first-sample.txt` and `sources/metadata-sample.txt`. Read the lowerer's `tail` and `value` functions and the `metadata-control` branch, then inspect `tailEntries` in the original native module generator. Keep the failed observations even after a successful retest.

### Technical details

The probe measures outcomes, Mid graph sizes, wrapper labels, assembly text bytes and Wasm bytes. These do not measure elapsed compiler or program performance. It does not prove an unbounded execution property by testing a finite input.

## Step 3. Retest the repaired native backend and pin the control observations

Commit `1463e2a` preserves the diagnostic experiment. The coordinator changed native entry discovery in [CTK-MID-001, step 4](../../CTK-MID-001--mid-program-construction-and-execution/log/01-design-diary.md#step-4-discover-native-tail-entries-from-selected-mid-instructions), committed as `94542b6`. I tested those changes from the shared worktree and made every output comparison mandatory.

### Prompt Context

**User prompt (verbatim)**

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

The evidence now needs to distinguish a genuine repair from the earlier diagnostic markers. The independent Scheme tests define some observable requirements beyond the implementation under study.

### What I did

Removed the metadata branch and the optional comparison flag. Added `scripts/04-control.scm` with a continuation captured within `dynamic-wind`, resumed twice from outside, a hygienic binding test and a multiple-value producer and consumer. Compared the output of Guile and Racket against a handwritten expectation. Verified both gate submissions in the worker logs.

### Why

This fixture observes independent concerns. A continuation must preserve the pending return while allowing mutations to remain visible. The macro must distinguish the lexical origin of `+` and two different bindings of `tmp`. Ordered delivery of two values matters for subtraction.

### What worked

- `npm run -s gate -- test --here --base a4ece2a --suites scheme/tail` passed on tree `6700bad690798e42`. See `sources/after.txt` and `sources/after-sample.txt`.
- `npm run -s gate -- checkpoint --here --base a4ece2a --suites scheme/tail` passed on tree `0f62333b2d13c1ee`. See `sources/checkpoint.txt` and `sources/checkpoint-sample.txt`.
- Both requests ran only `scheme/tail`. All five comparisons had zero mismatches across 16 calls in each checks mode. The separate-function native output now has two tail bodies and 4,979 bytes of assembly text without any Wasm markers. Both language references printed `(before after 0 before after 1 before after 2)`, `42` and `3`.
- `npm run -s gate -- unlink 71-scheme.local.ts` reported `removed .gate.d/71-scheme.local.ts`.

### What didn't work

No semantic mismatch remained in these trials. During evidence collection the command `ls -t /home/manuel/.cache/ctk-gate/gated/jobs/*/log | head -5 | xargs grep -l '^#gate scheme/tail'` printed `ls: write error: Broken pipe` when `head` stopped. I used `sed -n '1,7p'` in the next lookup. The previous diary had a trailing blank line reported by `git diff --check` and trimmed before commit.

### What I learned

Selected Mid operations carry sufficient call-site information for native entry planning. A metadata-only representation is a poor authority for instructions produced by a frontend. The strict comparison supplies the original counterexample as a regression case. The language fixtures are independent observations and establish no CTK support for first-class continuations.

### What was tricky to build

The fixed implementation was still uncommitted during the requests. I kept the submitted tree hashes so the later backend commit and the individual gated snapshots can be distinguished. Only the numbered Scheme link was removed.

### What warrants a second pair of eyes

The closure and heap design needs a collection test with live values spanning a call. Racket's `-f` mode evaluates the shared constructs in its own language. Guile in R7RS mode is the Scheme reference. Agreement on these terms cannot establish conformance.

### What should be done in the future

Use this control fixture when proposed Scheme expansion, procedure application and resumption become executable. Until then the illustrated representation is a design.

### Code review instructions

Review `scripts/03-probe.mjs` against `1463e2a`. Confirm that `check` always asserts equality and that no code rewrites the module body. Cross-check `packages/backend/src/common/entries.ts` against its x64 call sites.

### Technical details

The measurements apply to fresh Mid, local x64 and the block-only Wasm comparison in Node. No AArch64 run, timing run, broad gate or Scheme collector integration took place here.

## Step 4. Complete the implementation study and check its contracts

The coordinator recorded the strict experiment in `26ab355`. I completed the [textbook study](../design-doc/01-compiling-scheme-with-the-compiler-toolkit.md), including a source-to-Mid walkthrough and the boundary between the repaired native path and the proposed Scheme runtime.

### Prompt Context

**User prompt (verbatim)**

> Do you think we can stasrt an agent to research how to port scheme to ctk, and how to port common lisp. Two in depth documnts, textbook authoring style, references, experiments, etc...

The Scheme study needs to answer which existing toolkit features can be used directly, how to represent the language's requirements and which claims have actually been tested.

### What I did

Read the corrected R7RS small report by topic, Racket's binding model, the Guile compiler manual and research by Clinger and by Hieb, Dybvig and Bruggeman. Examined the existing Elixir graph, JS collector integration, RTQ separation study, Mid root placement and native selector. Compared the closed tail group to a proposed CPS graph with persistent frames. Wrote the language profile, source examples, evidence tables, representation and lifetime analysis, phased acceptance criteria and review exercises.

### Why

Three procedures isolate a practical correctness problem in native entry planning. The second fixture separates that issue from harder obligations involving mutable cells and control re-entry. A reader can reproduce the first on CTK and use the second as an independent acceptance criterion for future implementation.

### What worked

The study follows `answer(1)` from a pending addition through the emitted Mid and the native request loop. Reference observations include the actual effects around each return from `dynamic-wind`. The proposed Scheme implementation uses named lexical identities, a shared activation convention and precise Mid roots. The document links the original failure to CTK-MID-001 and distinguishes before and after trees.

### What didn't work

The first lookup of `https://www.gnu.org/software/guile/manual/html_node/CPS-in-Guile.html` through web.open returned `Internal Error` and reported that the URL was not accessible. Web search located the full Guile manual's compiler chapter. One search wrapper tried to read `.content.map` on a string and reported `TypeError: Cannot read properties of undefined (reading 'map')`. I repeated the search and processed the returned text directly. An early Markdown link scan also mistook a computed JavaScript method invocation for a link. The revised scan skips fenced code.

### What I learned

Existing graph builders and verification are adequate for the measured cases. Precise roots protect values that survive collecting calls. Resumable Scheme control requires its own traced chain of frames and dynamic environments. Dynamic extent is observable through the order of callbacks, and the same location must retain its identity across multiple returns.

### What was tricky to build

A whole-document reading exposed several gaps. The initial stage used a list-valued counter before lists were part of the language, the printed control fixture needed explicit imports for a standalone program and the first presentation conflated top-level initialization with internal definitions. I split the counter acceptance test, stated imports, clarified the two binding rules and checked the exercise trace against the recurrence. I also made the distinction between a live tagged reference and its derived address explicit at the collection boundary.

### What warrants a second pair of eyes

Before adopting the persistent-frame proposal, compare its live memory and allocation cost against the control requirements. Verify the rule for publishing successor state under actual moving collection. R7RS does not specify a unique order for all subexpressions, so use portable outcomes in cross-engine comparisons.

### What should be done in the future

Start a production ticket with the source-to-Mid group and a shadowed primitive. Use the subsequent work units in section 8 for closures and collection, expansion, continuation re-entry and numeric coverage. No claim of Scheme conformance follows from this research.

### Code review instructions

Start with the first counterexample in section 1, then compare the control trace in section 5 to `scripts/04-control.scm`. Check the root protocol against `packages/mid/src/opt/gcroots.ts` and the stage boundaries against the supported profile.

### Technical details

`docmgr task check --ticket CTK-SCHEME-001 --id 43re,2riy` reported all tasks complete. `docmgr doctor --ticket CTK-SCHEME-001` reported `All checks passed`. I validated local link destinations and section anchors, checked `git diff --check` on the ticket, then closed the research ticket with `docmgr ticket close --ticket CTK-SCHEME-001`. The gate was already unlinked in step 3. The coordinator owns the final documentation commit.
