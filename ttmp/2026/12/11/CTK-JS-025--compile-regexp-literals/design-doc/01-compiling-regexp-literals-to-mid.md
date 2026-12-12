---
Title: Compiling regexp literals to mid
Ticket: CTK-JS-025
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:13.501850803-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling regexp literals to mid

## From a literal to a match

The input is a whole apps/js program translated from the pinned Node listing. In apps/js/src/translate.ts, CreateRegExpLiteral becomes an ign regexp carrying pattern and flags. In whole.ts the TJS call JSCreateRegExpLiteral passes two strings. The program already compiles the matcher itself to mid via rtq/lower.ts, but every evaluation still parses the expression. In runtime/regexp-object.rtq it allocates a fresh JSRegExp with zero lastIndex and escaped source. In regexp.rtq, RegExpCompile scans captures, emits relative jumps and copies the words to a FixedArray. RegExpExecRaw flattens the subject and reserves registers plus a stack for 64 frames. RegExpMatchAt interprets opcodes, saves alternatives and restores registers on failure. Exhaustion retries with doubled space up to the existing limit. Failure otherwise advances the candidate position unless sticky or anchored.

RegExpBuiltinExec produces strings and index from half-open register pairs. Test uses the exec protocol. In regexp-methods.rtq match, replace and split can read properties and call user exec. Replacing a call to test at its use site would need guards for all of that behavior.

### Irregexp

The local V8 cache has regexp-flags.h only for this subsystem. References below use [the pinned upstream tree](https://github.com/v8/v8/tree/12.4.254.21/src/regexp). In regexp.cc (CompileIrregexp, lines 547 onward) compilation selects a target for the subject representation. A bytecode result uses RegExpInterpreterTrampoline. The check around line 455 allows tier-up when the object still has bytecode. In regexp-compiler.cc the tree becomes nodes ending at accept (RegExpCapture::ToNode around line 3946). Choice nodes preserve continuation order and action nodes update positions and captures. Assemble (line 261) emits through a macro assembler. The compiler can defer state changes until a branch needs them (lines 91–151). The alternative interpreter keeps an explicit BacktrackStack and InterpreterRegisters (regexp-interpreter.cc lines 127 and 171). We can avoid virtualizing a stack entirely where there is no ambiguous continuation.

## What the programs use

scripts/02-count.cjs wraps the original Node exec for one driver iteration at the timed K and seed. The complete pattern list and checksums are in sources/counts.txt. These counts describe calls, not time.

|Source in the manifest packages|Observed operations|Decision|
|---|---|---|
|semver 6.3.1 semver.js range normalization|The literal /\s+/ is split with a sticky copy 679,380 times.|Compile a greedy whitespace run and accept y.|
|semver.js numeric and prerelease checks|/^[0-9]+$/ runs 96,654 times.|Compile both anchors and ranges.|
|semver.js safeRe construction around lines 204–289|The remaining 165,461 calls include bounded repeats, alternation, optional groups, global replacement and captures.|Keep the word interpreter for generated version grammars.|
|picomatch 4.0.4 lib/parse.js:1110 and lib/constants.js:98–102|55 tests use an anchored escaped parenthesis followed by a negated class, 39 use an anchored negated punctuation run and three use a punctuation class.|Support an escaped punctuation prefix, negation and escaped class members.|
|Other picomatch literals|20 use a grouped alternative, 14 use lazy dot with two captures, one repeats a closing parenthesis.|Delegate alternatives and lazy captures.|
|lib/picomatch.js:331 and :139|24 constructed globs account for 48,000 of 48,132 calls. They use lookahead, lazy loops, noncapturing groups and branches.|The source depends on runtime options and glob parsing. Literal compilation cannot remove this cost.|

## Lowering and semantics

Recognize one consuming atom (a class, whitespace, digit or escaped punctuation), optionally greedy +, an optional escaped prefix and optional outer anchors. A capture enclosing the consuming expression needs just a copy of the whole span. Accept only empty, g, y or gy combinations. This covers the two dominant semver literals without implementing a general parser. For each distinct supported source emit checked rtq builtins in the program's runtime, using the existing lowering to mid. A handwritten mid loop would duplicate the runtime's string and allocation operations. Keep the cached runtime unchanged for programs with no candidates.

At construction, compare source and parsed flags, including when the ordinary constructor receives the source again through split. Store a negative first program word identifying the matcher. All existing opcodes are nonnegative. This avoids changing object layout or comparing strings per character. A constructor with identical source and compatible flags can share the same code. Otherwise use the original compiler. At raw execution dispatch on that word, leaving the interpreter intact for every ordinary program.

    for candidate from start through the subject in UTF-16 units
        require the start assertion when present
        consume the prefix and require one matching atom
        extend a greedy run to the first failure
        if the end assertion holds, return the span and any enclosing capture
        stop if sticky or start-anchored
    return null

The leftmost candidate wins. Shortening a greedy run cannot enable an end assertion, and there is no other suffix. A failed unprefixed run before $ can skip the run. For alternatives, nested repetition, lookaround and backreferences the existing ordered backtracker owns choice order and unset captures. The existing object layer always reads lastIndex, uses it only with g or y, writes the end on success and zero on failure for those flags and leaves it alone otherwise. Empty-match advancement remains in the string methods. Offsets are UTF-16 code units. The fallback retains existing refusals of u, v and d in RegExpCompile. No code point is silently treated as two characters under a Unicode flag.

## Gate

The initial plan below measures the pristine branch (ticket files are inert). Replan after code to identify reached suites. Compare observable captures, index and lastIndex to Node locally in one file. Submit one x64 native checkpoint restricted to reached suites and one uu programs timing with a baseline using the original runtime and the same profile. Measure compile and raw match time separately from uninstrumented comparisons. No shared lowering changes or C suites are needed.

```text

> gate
> node tools/gate/bin/gate.ts plan checkpoint --base origin/main

config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan checkpoint on tree a514e0fbbf5a against origin/main: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: none
  request 1: checkpoint worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
```

## Later

- Profile-guided specialization of constructed globs needs actual runtime pattern values and guards.
- General choice and capture restoration require a backtracking representation beyond this deterministic grammar.
- Unicode and indices flags need runtime support before optimizing their execution.
