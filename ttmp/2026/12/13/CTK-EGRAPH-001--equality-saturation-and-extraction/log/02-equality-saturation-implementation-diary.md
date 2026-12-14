---
Title: Equality saturation implementation diary
Ticket: CTK-EGRAPH-001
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
LastUpdated: 2026-12-13T21:02:20.376356882-05:00
WhatFor: ""
WhenToUse: ""
---

# Equality saturation implementation diary

## Step 1 — Establish the independent comparison

The equality-saturation child starts from the shared guide commit. The first deliverable is a reproducible independent cost fixture so the optimizer cannot select its own acceptance targets.

### Prompt Context

**User prompt (verbatim)**

> then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Own CTK-EGRAPH-001. Supply the implementation, validation and measurements for the coordinator's comparison and vault publication.

**Inferred user intent** Evaluate a proposed toolkit facility using code and independent observations.

### What I did

Created the worktree with `git worktree add -b ctk-repro/egraph /tmp/ctk-repro-egraph 532e962`. Read the previous probe, the toolkit's rules and stage interfaces, the application workspace setup and the Gate policies. Opened a separate implementation log using docmgr. Probed `cargo --version`, `rustc --version` and `npm --version`.

### Why

The published design includes a proposed saturation driver. The installed greedy driver calls `replaceWith`, discarding alternatives. Keep the equivalence classes in the application and reuse the CTK expression builders, parsed patterns and greedy passes.

### What worked

In `scripts/02-egg` the command `CARGO_HOME=/tmp/ctk-egraph-cargo/home cargo run --target-dir /tmp/ctk-egraph-cargo/target < input.txt > /tmp/ctk-egraph-cargo/egg.tsv` built egg 0.9.5 and emitted all 16 records. Cargo and rustc were 1.88.0, npm 11.16.0. The build used an isolated cache and target directory. The common doubling case gave cost 4. Each input required egg to reach saturation.

### What didn't work

The browser lookup of `https://docs.rs/egg/0.9.5/egg/struct.Runner.html` reported "Internal Error ()" and "is not accessible via this tool." The same happened for SymbolLang and Extractor. The Cargo probe directly exercised these APIs. No repository suite has run at this point.

### What I learned

The tree metric cannot distinguish a shift from a unary doubling. Both cost one node in addition to their operand. Test minimum cost and execution, regardless of syntax chosen on ties.

### What was tricky to build

The fixture generator needs a fresh dependency cache and a lockfile, while Gate needs only a deterministic text fixture. Keeping generation in the ticket and the data under the workspace test tree separates those needs.

### What warrants a second pair of eyes

Confirm the three directed rewrites and the unit tree cost are identical across languages. The fixture's comparison domain includes identity cycles and repeated parameters.

### What should be done in the future

Add the application and compare the two existing greedy orders to the saturated form. Capture a deliberately failed case, restore it and request a checkpoint.

### Code review instructions

Compare `scripts/02-egg/src/main.rs` with `apps/egraph/test/egg.tsv`. Use `sh scripts/03-fixtures.sh` with the actual ticket-relative path from the repository root to reproduce the data on stdout.

### Technical details

The TSV records input, Rust AstSize and Rust extraction. The files in the ticket include the dependency lock and the full input set.

The first `npm install --offline --no-audit --no-fund` reported `Error: spawnSync /tmp/ctk-repro-egraph/node_modules/esbuild/bin/esbuild EPERM`. The same offline command with approval installed 33 packages and changed just the two workspace entries in the lockfile. A public import with `node --conditions=ctk-source --input-type=module` observed parameter name x at index 0, return operand kind add, interpreted value 42, and no installed `tk.std.saturate`. A parsed `add(x, const 0)` pattern exposed a variable and a literal child.

I introduced a prefix reader for the exact fixture notation, a modular arithmetic IR and a single set of typed rewrite recipes. Their constructors can produce CTK values or equivalent class IDs. The first code milestone preserves both greedy orderings. Its compiler behavior is awaiting Gate.
