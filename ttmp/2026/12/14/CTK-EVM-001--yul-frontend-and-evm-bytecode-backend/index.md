---
Title: Yul frontend and EVM bytecode backend
Ticket: CTK-EVM-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A standalone compiler with independent Solidity and Geth reference checks."
LastUpdated: 2026-12-14T15:03:26.779679952-05:00
WhatFor: "Implement and verify an independent compiler for Ethereum contracts."
WhenToUse: "When changing Yul semantics, optimization or EVM code generation."
---

# Yul frontend and EVM bytecode backend

[Design and implementation guide](design-doc/01-compiling-yul-to-evm-bytecode-with-compiler-toolkit.md) · [Technical report](design-doc/02-compiling-yul-to-ethereum-bytecode-with-word-ssa-and-stack-scheduling.md) · [Reproduce the measurements](README.md) · [Compiler diary](log/02-yul-compiler-implementation-diary.md) · [Integration diary](log/01-integration-and-qualification-diary.md) · [Tasks](tasks.md) · [Changelog](changelog.md)

Compile strict Yul into Ethereum bytecode using a dedicated word representation and explicit stack layout. Use the toolkit's typed stages and occurrence-based plan API. Keep Solidity and Geth as external references. The implementation guide was uploaded as `CTK-EVM-001 Compiling Yul to EVM Bytecode.pdf` under `/ai/2026/12/14/CTK-EVM-001`.
