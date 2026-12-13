---
Title: SICP corpus diary
Ticket: CTK-SICP-001
Status: active
Topics:
    - testing
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T18:45:23.604779342-05:00
WhatFor: ""
WhenToUse: ""
---

# SICP corpus diary


## Step 1. Identify the source corpus

The Scheme compiler and the textbook validation effort share the same feature branch. This log covers the publisher files and the independent test harness.

### Prompt Context

“start scheme + lisp in parallel, might as well. in fact scheme would be cool to be serious about it, i would like to compile SICP with this”

### What I did

Created CTK-SICP-001 alongside CTK-SCHEME-003. Downloaded all five Scheme chapter files, verified their format and recorded hashes.

### Why

Using the published definitions preserves the syntax the compiler must support.

### What worked

The index lists five complete chapter files. `wc -l *.html` found 7,997 lines, with 917 column-one definitions.

### What didn't work

The sandboxed `curl -fsSL https://mitp-content-server.mit.edu/books/content/sectbyfn/books_pres_0/6515/sicp.zip/code/index.html -o /tmp/ctk-sicp-index.html` returned `curl: (6) Could not resolve host: mitp-content-server.mit.edu`. Retrying with network access succeeded.

### What I learned

The chapter 1 source explicitly warns against loading all definitions at once.

### What was tricky to build

Chapter 4 contains interactive loops. A trustworthy corpus must select definitions and control the invocation.

### What warrants a second pair of eyes

Review the source attribution and the coverage denominator.

### What should be done in the future

Build a reproducible manifest of chapter examples and compare each with Guile.

### Code review instructions

Use sources/README.md to reproduce the files and compare the SHA-256 list.

### Technical details

The .html suffix is part of the publisher URL. Each response contains ordinary Scheme source.
