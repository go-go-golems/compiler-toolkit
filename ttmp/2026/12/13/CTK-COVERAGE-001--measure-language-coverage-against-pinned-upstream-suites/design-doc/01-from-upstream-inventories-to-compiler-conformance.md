---
Title: From upstream inventories to compiler conformance
Ticket: CTK-COVERAGE-001
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:54:41.723745764-05:00
WhatFor: ""
WhenToUse: ""
---

# From upstream inventories to compiler conformance

## What does a passing case establish?

Suppose `(values)` produces no values and `(values nil)` produces one. A test of the return count can distinguish the two outcomes even when a caller consuming only the primary value sees `NIL` for both. The [definition of VALUES](https://www.lispworks.com/documentation/HyperSpec/Body/f_values.htm) supplies the semantic obligation. A test using the typed input of `apps/common-lisp` exercises a calling convention. The same expression supplied as text additionally exercises reading and name resolution. Report the entry point with each observation.

The supported measurement domain is a pinned upstream corpus on a named reference implementation, an explicit CTK input profile and one execution path per observation. Count the upstream cases independently of how many argument vectors, checks modes or targets execute each case. Keep source cases, translations and derived stress tests separate. A pass rate over the selected tests says nothing about unattempted cases.

## Reference map

This is a reading list and a record of which references informed the work. The repository has no complete offline set of these specifications. A checkout of an implementation's tests answers a different question from an edition of its language reference.

| Surface | Reference and example rule | What CTK currently observes |
|---|---|---|
| Common Lisp | [HyperSpec section 5.2](https://www.lispworks.com/documentation/HyperSpec/Body/05_b.htm) describes transfers and dynamic extent. The CL studies use this reference to reason about which bindings a cleanup observes. | Typed forms through Mid, selected original bodies in SBCL. No general Common Lisp source frontend. |
| Scheme | [Corrected R7RS-small, expressions](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-6.html) allows multiple evaluation orders. The Scheme study specifies CTK's choice. | Lexical core, Guile comparisons and 27 adapted Chibi assertions. A different permitted order alone cannot establish a bug. |
| JS | [ECMA-262](https://tc39.es/ecma262/) defines observable behavior. The existing runtime cites individual algorithms including ArraySetLength and RegExp canonicalization. Record the edition separately from the Test262 revision. | Existing Test262 selections for Ign and native have different domains and known failure lists. |
| JVM | [JVMS 21 chapter 4](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html) defines class files and verification. [chapter 6](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html) defines instructions. | Verified scalar methods, including 115 OpenJDK methods exercised with 1,495 input vectors per mode. The Java source language and HotSpot optimization checks lie outside this comparison. |
| Elixir | [Syntax](https://hexdocs.pm/elixir/1.15.1/syntax-reference.html) and [Kernel](https://hexdocs.pm/elixir/1.15.1/Kernel.html) are the versioned documentation to track. Initial implementation decisions mainly came from quoting and executing Elixir 1.15.1 on OTP 26. | Selected expressions via the upstream parser, normalized fixtures and BEAM comparisons including six adapted Kernel cases. |
| eBPF and sched_ext | [RFC 9669](https://www.rfc-editor.org/rfc/rfc9669.html) is the ISA reference for the coverage audit. The scheduler study used the [kernel guide](https://docs.kernel.org/6.17/scheduler/sched-ext.html), [6.17 implementation](https://github.com/torvalds/linux/blob/v6.17/kernel/sched/ext.c) and target BTF. | Instruction emission, verifier acceptance and observably correct scheduling are separate questions. The guest checks adapted two Linux scenarios on one kernel configuration. |

## A measured baseline for Common Lisp

[The archive](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b) is the revision selected by the [existing five-file comparison](../../CTK-CL-002--cross-function-common-lisp-values-and-exits/scripts/ansi.json). Counting textual occurrences of `deftest` misses generated tests. Instead, [the loader](../scripts/registry.lisp) reads the chapter list, loads each file through SBCL and attributes additions to the upstream RT registry to that chapter. It stops before `do-tests`. Loading files executes Lisp, so the [driver](../scripts/inventory.mjs) verifies the archive digest before unpacking into a fresh temporary directory. Only run this audit for a reviewed revision.

The [result](../sources/ansi-registry.json) on SBCL 2.2.9.debian is **21,829 registered names across 24 groups**. Four entries have disabled notes and the upstream loaded-file driver omits two pathname tests. That leaves 21,823 pending. The 24 [CTK translations](../../../../../../apps/common-lisp/test/ansi.ts) all belong to data and control flow, which has 1,423 entries. The [comparison](../../CTK-CL-002--cross-function-common-lisp-values-and-exits/sources/ansi-output.txt) checked these 24 against SBCL. No source case is credited for a translation. The remaining 21,805 registry entries are unattempted by this comparison. This count includes the six excluded by the upstream runner.

### Reproduction

From the repository root, with SBCL, tar, curl and workspace dependencies installed, link the ticket to the planner and use the repository scheduler. Substitute the branch's starting commit for BASE.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate
npm run -s gate -- test --here --base BASE --suites cl/inventory
npm run -s gate -- unlink 74-inventory.local.ts
```

The job log contains JSON by chapter. The driver's optional second positional argument writes the per-name TSV for a local audit. The tree keeps the aggregate receipt, avoiding a second copy of every upstream name.

## Expanding coverage

Start from the complete registry. Map the original form of each case to the language features it actually needs. For the first CL source pass, read forms, preserve symbols, value counts and test expectations, then lower expressions with supported operations into the existing input representation. An unsupported source form needs a recorded reason. A missing harness feature needs its own reason, so that implementing a reader or a test macro can unlock an entire group. A list of hand translations hides that distinction.

For each suite retain the pin, case ID, relevant specification clause, input kind, target, outcome and reason. Reconcile totals for passed, failed, unsupported, harness-blocked, upstream-excluded and unattempted cases against discovery. When two outcomes are permitted by the reference, compare against the allowed set. Reuse each suite's own loader and existing gate facilities. A common test language would erase distinctions such as JVM verifier outcomes and Lisp multiple values. Start with separate reports until two runners demonstrably need the same aggregation code.

## Later

- Tracking complete standard text offline requires an edition and distribution decision for each reference. Stable primary links suffice for the current audit.
- Full language implementations belong to their frontend tickets. This ticket makes missing features visible and measures progress.
