---
Title: Common Lisp system loading and platform integration
Ticket: CTK-CL-017
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-foreign.ts
      Note: Receive a synchronous foreign module
    - Path: repo://apps/common-lisp/src/system-facts.ts
      Note: Observe transitive inputs and installed products
    - Path: repo://apps/common-lisp/src/systems.ts
      Note: Load ASDF and perform system actions
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Install an exported world and reattach its services
    - Path: repo://apps/common-lisp/src/world/unit-wire.ts
      Note: Compiled file graph and work limits
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Detach the executable from compiler temporaries
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test-op-counts.txt
      Note: Original load plus test history and completed direct operation
ExternalSources: []
Summary: Version and validate compiled files, support package and dependency resolution, exercise pinned systems and document image and foreign call boundaries.
LastUpdated: 2026-12-16T05:14:44.835811001-05:00
WhatFor: Version and validate compiled files, support package and dependency resolution, exercise pinned systems and document image and foreign call boundaries.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp system loading and platform integration

[Design and implementation guide](design-doc/01-loading-versioned-compiled-files-and-complete-lisp-systems.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

[Environment services design](design-doc/03-complete-the-environment-chapter-with-runtime-tracing-time-editor-and-directory-grants.md) · [Octet storage design](design-doc/02-specialized-octet-vectors-for-bivalent-gray-stream-i-o.md) · [File and stream diary](log/03-portable-units-and-nested-file-loading-diary.md) · [ASDF diary](log/04-booting-uiop-asdf-and-real-systems-diary.md) · [Platform and foreign calls diary](log/05-environment-and-synchronous-native-calls-diary.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Version and validate compiled files, support package and dependency resolution, exercise pinned systems and document image and foreign call boundaries.

## Results

The [ASDF implementation chapter](reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md) follows an actual plan through compile and load. All eight direct CL-PPCRE system tests completed across the two hosts, backends and checking settings. The [recorded actions](sources/25-test-op-counts.txt) also preserve the older failed eager load plus test operation. The [checkpoint](sources/cl17-checkpoint.txt) and [fresh inherited replay](sources/cl17-historical3.txt) passed 2,719 and 155 items respectively. The final guide reports compilation and program costs against SBCL.

[Obsidian project report](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-017%20-%20Compiling%2C%20loading%20and%20restoring%20Common%20Lisp%20systems.md) · [Per-operation evidence](sources/25-test-op-counts.txt) · [Foreign-call timing](sources/39i-results.md) · [Build and image timing](sources/47-summary.txt)
