---
Title: Markdown-it and native typed storage
Ticket: CTK-JS-APPS-003
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native Markdown-it and typed storage.
LastUpdated: 2026-12-12T23:26:02.712726688-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native Markdown-it and typed storage

## Workload and acceptance

The APPS-001 Markdown-it document must render the same HTML as Node. The entities dependency constructs two Uint16Array lookup tables from code units. The frontend hash implementation also needs Uint8Array, Uint32Array and DataView.

## Initial approach

Use one backing store with byte offsets and fixed bounds in the JS runtime. Share storage across subarrays and DataView. Preserve unsigned conversions, endianness and collection safety. A JavaScript array substitute would have different wrapping and aliasing. Verify with a small native program and the document.

The previous observations are in CTK-JS-APPS-002, `sources/blockers.json`. Reuse the pinned inputs and compilation APIs. Record native results separately from any host diagnostics.
