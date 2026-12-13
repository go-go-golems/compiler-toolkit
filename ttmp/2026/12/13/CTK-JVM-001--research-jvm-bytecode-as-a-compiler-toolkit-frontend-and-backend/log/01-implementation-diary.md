---
Title: Implementation diary
Ticket: CTK-JVM-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:06:28.322559135-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1. Identify the two directions and select an observable join

I created this ticket at local revision `a4ece2a`. A class method with a conditional expression exposes an operand-stack merge while retaining an unambiguous reference result. A separately constructed Mid function will check the backend's independence from the imported file.

### Prompt Context

**User prompts, verbatim**

> Do you think we can stasrt an agent to research how to port scheme to ctk, and how to port common lisp. Two in depth documnts, textbook authoring style, references, experiments, etc...

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> also another one to add a JVM frontend _and_ a JVM backend.

I interpreted the last request as applying the same research process to both directions of JVM integration, including runnable experiments under this ticket. The parent coordinates commits for this shared checkout.

### What I did

Used `docmgr ticket create --ticket CTK-JVM-001 --title 'Research JVM bytecode as a compiler-toolkit frontend and backend' --topics backend,tooling`, added the design and log with `docmgr doc add`, and related the Mid builder, control and numeric sources and the Wasm translator. Read the gate guide and feature-test playbook. Examined the toolkit guide on parameterized edges, `ProgramBuilder`, `MidControl` and the Mid numeric evaluation table. The first local search found no previous JVM design under the project's Markdown files.

### Why

A Java parser would address a larger source-language problem. The class file is the interface common to both projects. A static integer function keeps method lookup and object lifetimes out of the first comparison. An explicit join exercises the relationship between an incoming operand stack, a Mid block parameter and the output stack map.

### What worked

`java --version` and `javac --version` both reported OpenJDK 21.0.13.1. `command -v java javac javap docmgr tmux` found all five tools. Oracle's Java 21 JVM specification chapters 2, 4, 5 and 6 loaded, as did the Java 24 class file API documentation. The [design](../design-doc/01-from-jvm-bytecode-to-mid-and-back-to-verified-class-files.md) links the primary references at each claim.

### What didn't work

The initial source lookup `rg -n '^export' apps/wasm/src/{read,translate,validation,translate/*}.ts` printed `zsh:1: no matches found: apps/wasm/src/translate/*.ts`. Listing the directory showed `binary.ts`, `validate.ts` and `translate.ts` as sibling files. Searching those succeeded. Opening `https://openjdk.org/jeps/484` returned “Internal Error” in the web tool. I used the official Oracle API reference for the shipped library.

### What I learned

Mid already has typed block parameters, signed arithmetic and a verifier. The remaining question is how a JVM implementation expresses edge values and the corresponding type states. JDK 21 also predates the standardized Java 24 class file API.

### What was tricky to build

The input and output artifact share a format but require independent proofs. A byte-for-byte match would reject legal instruction selection. I selected behavioral comparisons and the JVM verifier instead.

### What warrants a second pair of eyes

Inspect the exact bytecode accepted by the ticket fixture. A future importer must bound class file reads and validate instruction targets before trusting code from outside the repository.

### What should be done in the future

Run the class-to-Mid and Mid-to-class experiments through the dedicated local gate, retain disassembly and observations, and review the architecture against the results.

### Code review instructions

Read the opening `score` example in the design, then `packages/mid/src/control.ts` and `packages/mid/src/program.ts`. Compare `typedParams` in `packages/mid/src/ir.ts` with the semantics of `block.to` in the toolkit guide.

### Technical details

The selected class version is 65.0, corresponding to ordinary Java 21 classes. The JVM method descriptor `(I)I` maps to one Mid `i32` parameter and one `i32` result. No test verdict is claimed at this checkpoint.
