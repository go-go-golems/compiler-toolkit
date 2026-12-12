---
Title: Hotspots after guarded string dispatch
Ticket: CTK-JS-041
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T16:40:55.138247759-05:00
WhatFor: ""
WhenToUse: ""
---

# Hotspots after guarded string dispatch

The baseline uses the separate enumeration region together with indexed reads, dispatch, output append, character scanning and guarded strings. A profile of this combination answers which operations still execute after the earlier improvements.
