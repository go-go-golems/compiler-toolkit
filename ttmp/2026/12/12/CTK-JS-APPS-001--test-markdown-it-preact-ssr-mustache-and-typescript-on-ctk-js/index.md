---
Title: Test Markdown-it, Preact SSR, Mustache and TypeScript on CTK JS
Ticket: CTK-JS-APPS-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-APPS-001--test-markdown-it-preact-ssr-mustache-and-typescript-on-ctk-js/design-doc/01-four-package-probes-from-javascript-source-to-native-output.md
      Note: Probe design
    - Path: repo://ttmp/2026/12/12/CTK-JS-APPS-001--test-markdown-it-preact-ssr-mustache-and-typescript-on-ctk-js/log/01-diary.md
      Note: Diary
ExternalSources: []
Summary: Compare four small package workloads with Node after the browser language changes.
LastUpdated: 2026-12-12T22:03:27.932617064-05:00
WhatFor: Choose the next JS application target.
WhenToUse: When evaluating host and native package support.
---

# Test Markdown-it, Preact SSR, Mustache and TypeScript on CTK JS

## Question

Which of Markdown-it, Preact SSR, Mustache and the JavaScript TypeScript compiler can execute a useful workload on CTK at `d15191e`? Compare the same bundle and output in Node, the CTK host runtime and a native whole program. Keep the existing benchmark ladder unchanged while assessing candidates.

- [Probe design and interpretation](design-doc/01-four-package-probes-from-javascript-source-to-native-output.md)
- [Investigation diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)
