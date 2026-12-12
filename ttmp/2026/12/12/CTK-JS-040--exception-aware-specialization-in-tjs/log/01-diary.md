---
Title: Diary
Ticket: CTK-JS-040
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:32:12.447994386-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Define the first experiment

I scoped this follow-up to a design. The user requested execution of CTK-046 only. Implementation and evaluation remain open.

### Prompt Context

**User prompts (verbatim)**

> wich underlying IR (mid?)
>
> Would this benefit other frontends / uses of mid as well? What's your take on the current state of mid, has it grown too complex and too "god-class" where every change in a frontend / backend / other IR somehow also changes mid, thus adding cross concern complexity?

> ok, can you write a vault report about all this investigating about mid and compiler toolkit as a whole, first?

> actually, do 046 first, and then write the vault report, since that's basically the same. Create tickets, and if you have already all the information to write a design document, then do so, but if you think it would benefit to do some of the analysis and other work before, then do that.
>
> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> Then do 046, writing a detailed document and analysis in the ticket, and when done also write a full vault report about it, then tell me what would be next, reasonably concisely.

> and then stop

**Assistant interpretation** I scoped this follow-up to a design. The user requested execution of CTK-046 only. Implementation and evaluation remain open.

**Inferred user intent** Identify evidence for changing CTK's boundaries before investing in shared abstractions.

### What I did

I checked branch and ticket availability and created the ticket, task, design and log with docmgr. I started from `apps/js/src/whole.ts`.

### Why

Validate local specialization of renderElement without replaying earlier effects.

### What worked

The existing source and CTK-JS-030 and 035 studies identify a concrete operation to examine.

### What didn't work

No ticket creation failures. No implementation attempted.

### What I learned

A switch outside a protected region can lose specialization because of a function-level decision.

### What was tricky to build

Keeping the transformation local requires a precise boundary for what the surrounding compiler has already proved.

### What warrants a second pair of eyes

Current eligibility and exception continuations.

### What should be done in the future

Revisit the proposed experiment after CTK-046.

### Code review instructions

Read design-doc/01 and `apps/js/src/whole.ts`.

### Technical details

No gate, timing or production edits.

### Audit follow-up

The original design is in `9f6f1d5`. After recording the two-revision measurements in `c79c941`, I updated the index and design with CTK-046's findings. Recommended first experiment after CTK-046. No special treatment of renderer names in the compiler. The implementation task is still open. The initial docmgr doctor check passed.

## Step 2 — Locate the first eligible test

I captured the renderer, translated its listing and inspected the TJS predecessor, operands, uses and edges at the first, next and last literal.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

I captured the renderer, translated its listing and inspected the TJS predecessor, operands, uses and edges at the first, next and last literal.

### Why

The earlier audit supplied a candidate. I checked the actual code at d1ac52e before implementing it.

### What worked

`batch bash "$J/scripts/01-shape.sh"` produced `sources/shape.txt`. The Node v24.18.0 source loader and the pinned 22.23.5 capture executable are available.

### What didn't work

`batch true` failed in the sandbox with `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'`. The approved external invocation succeeded. `ls -a .gate.d/*local*` and `ls ttmp/2026/12/11/CTK-JS-023*/scripts/pinned/*listing` reported `no matches found`. `ls "$B"/scripts/work/*combined*` also found no match. The existing build is named indexed+dispatch+output+scan.

### What I learned

The head is in b1205 after two stores and two reads. Its branch carries no arguments. The next block has one predecessor and the same subject %a3. The last miss reaches b1379.

### What was tricky to build

Separate the compiler's structural guarantees from the language and runtime obligations.

### What warrants a second pair of eyes

Insert a canonical-string guard at the first comparison and retain the original tests on the miss. Check effects, native output and per-site counts.

### What should be done in the future

Insert a canonical-string guard at the first comparison and retain the original tests on the miss. Check effects, native output and per-site counts.

### Code review instructions

Start at design-doc/01 and its evidence from CTK-046.

### Technical details

**User prompt (verbatim)**

> Ok, implement all tickets, make sure to write a vault report when each is done, and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> And then run benchmarks and give me benchmark results (compared to node)

> remember, no backwards compatibility needed, you can refactor and do all the things you want for a high quality result.

**Assistant interpretation** Implement the four open designs following CTK-046 on the existing combined branch, publish each result and measure React SSR versus Node.

**Inferred user intent** Use concrete compiler changes to evaluate the architecture and the remaining runtime gap.

## Step 3 — Implement the returning guard and attribute the baseline

At `6127b1f` I had the shape and the first evidence. I implemented a local switch guard as a TJS terminator. The selected fast path still performs equality in source order. The old test and its branch move to the miss path.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

Added the opt-in strings experiment beside dispatch, shared the canonical map test with ordinary bailout lowering and reused the native-costs collector with the total and file size from that same build. Wrote a native differential and the site comparison driver.

### Why

A single local guard can avoid repeated generic calls without new frame reconstruction. A separate experiment keeps the previous combined policy available for measurement.

### What worked

`batch bash "$J/scripts/02-test.sh" apps/js/test/guarded-strings.test.ts` passed one checked native test including the getter and effectful case. `batch bash "$J/scripts/03-count.sh" combined` recorded 377,308,463 instructions and 208,764 calls at 21 sites, verified against Node.

### What didn't work

`batch node_modules/.bin/tsc -p apps/js/tsconfig.json` reported TS2345 for `"catch_branch"` and TS2339 for `string_identity` and `string_constant`. Dynamically registered TJS members are missing in the static builder type. Switched to AnyBuilder and filtered AnyValue lists. `rg -n 'compileToSo\(' apps/wasm/src/native.ts` found no such file. Used the package entry. The first diary generation call had a quoting error, `SyntaxError: missing ) after argument list`, before any shell command ran.

### What I learned

The collector can report process Ir and labelled binary bytes without running Callgrind twice. The saved CTK-JS-035 instructions came from an unlabelled build.

### What was tricky to build

Preserve the branch and all effects before the head. Checking both canonical layouts is only safe after excluding immediate values.

### What warrants a second pair of eyes

Confirm all 21 original calls are still present for fallback in the final build. Check TJS types at integration.

### What should be done in the future

Exercise protected comparisons in CTK-048 and count the finished policy once.

### Code review instructions

Start with guardLiteralChains and the guarded-strings differential. See scripts/03-count.ts for the per-site join.

### Technical details

See Step 2 for the implementation request and the refactoring guidance.
