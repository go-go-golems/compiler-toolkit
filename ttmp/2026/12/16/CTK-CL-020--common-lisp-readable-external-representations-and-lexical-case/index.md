---
Title: Common Lisp readable external representations and lexical case
Ticket: CTK-CL-020
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md
      Note: Intern implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/scripts/01-round-trip.lisp
      Note: Shared file test
ExternalSources: []
Summary: Preserve character data across conditional pretty breaks and keep symbol lookup consistent across readtable modes and compiler clients.
LastUpdated: 2026-12-16T04:41:45.721456528-05:00
WhatFor: Connect the CL-018 qualification evidence to fixes for source and file readback.
WhenToUse: Before changing case conversion, token printing or layout.
---

# Common Lisp readable external representations and lexical case

[Implementation guide](design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md) · [Diary](log/01-implementation-diary.md) · [Work list](tasks.md) · [Changes](changelog.md)

This [roadmap](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md) follow-up extends [release qualification](../../15/CTK-CL-018--common-lisp-release-qualification/index.md) with end-to-end checks. Its unit of observation is a Lisp value after a complete write and read through an actual file. The control matrix records the surrounding readtable, numeric conventions and printing options.

- [Run the disk experiment](scripts/01-round-trip.mjs) with [the shared Lisp source](scripts/01-round-trip.lisp) through [Gate](gate/75-readability.ts).
- [Inspect pre-change observations](sources/02-observations.txt) for the VM, native compiler and SBCL.
- Compare [post-change file results](sources/14-probe.txt) and inspect the expanded [float experiment](scripts/02-float-files.mjs) on [x86-64](sources/14-floats-x64.txt) and [AArch64](sources/14-floats-arm64.txt).
- Inspect the [complete checkpoint](sources/14-checkpoint.txt) and [independent decimal calculations](sources/15-coefficients-log.txt).
- Verify the [original chapter results](sources/13-comparison.txt) with [the comparison script](scripts/03-compare.py). Both engines matched 6,741 of 6,747 original expectations. The six FORMAT differences are retained.
- Follow the implementation guide for the supported domain, review criteria and reproduction commands.

## Publication

[Reading back printed data in a Common Lisp compiler](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-020%20-%20Reading%20back%20printed%20data%20in%20a%20Common%20Lisp%20compiler.md) accompanies the [review and delivery diary](log/02-review-and-delivery-diary.md). The project report describes the independently tested revision. The combined compiler has a separate qualification record.
