---
Title: Compiling Scheme with the compiler toolkit
Ticket: CTK-SCHEME-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/backend/src/x64/module.ts
      Note: Discover tail-call entry wrappers
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Precise roots and reloads
    - Path: repo://packages/mid/src/program.ts
      Note: Create and declare a Mid program
    - Path: repo://packages/run/src/native/runtime.c
      Note: Tail invocation and native host loop
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:04:58.818734391-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling Scheme with the compiler toolkit

## Research question

A Scheme procedure can call another procedure in its final expression. The second procedure then returns directly to the first procedure's caller. A compiler must retain any pending computation in that caller while allowing an unbounded number of such transfers. This study asks how to represent that contract in CTK from a fresh Mid program, and how it changes when Scheme code can save and resume its pending computation.

## Experimental contract

Compare two mutually recursive procedures over exact integers that fit signed 32 bits at every intermediate operation. A non-tail caller adds a constant to the result. Test zero transfers, one transfer, both possible final procedures and a chain much longer than a conventional recursive call stack. Use independently evaluated Scheme as the value reference. The portable candidate turns the closed group into block-parameter transfers in one Mid function. The native alternative uses separate Mid functions and `tail.call`. Test the direct result and the result after the pending addition independently. Check the Mid graph structurally, run the compiled code and record any disagreement. No timing run is needed to answer the control question.
