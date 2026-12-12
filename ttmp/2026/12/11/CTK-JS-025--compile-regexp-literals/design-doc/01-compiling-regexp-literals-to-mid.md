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

## Outcome (2026-12-11, after review): a smaller matcher stack, no literal compiler

The branch ships one change: RegExpExecRaw starts with room for 4 saved frames instead of 64 (`apps/js/runtime/regexp.rtq`). Every match allocates and fills that stack, and a match that needs more already doubles it and runs again. The compiled-literal slice described below was measured and then removed; it is in the branch history at c37616b.

|Native instructions, one pass|semver-many|picomatch-many|
|---|---:|---:|
|main|25,919,752,120|1,747,146,824|
|compiled literals only (c37616b)|16,104,506,878 (−37.9%)|not measured|
|**4-frame stack only (shipped)**|**10,367,691,938 (−60.0%)**|**804,810,275 (−53.9%)**|
|both|8,134,854,264 (−68.6%)|not measured|

Every output matched Node. `scripts/07-small-stack.sh` produces the 4-frame row from the archived baseline. The last row is the same one-word edit on top of c37616b, built with `scripts/04-build.mts semver both`.

Growth is rare: picomatch allocates 52,134 stacks for 48,132 matches (48,132 with 64 frames), semver 998,694 for 941,837. Other starting sizes were not tried.

The literal compiler would still save 2.23 billion instructions (21.5%) on semver on top of this. 1.40 billion of that is RegExpCompile no longer compiling the same literal at each evaluation. Compiling each literal's word program once would reach that part for every pattern, where the slice only accepts a single character class with optional + and anchors, adds about 105 ms to each build that has such a literal, and tests each raw match against every compiled literal in turn. That is the suggested next step.

**Timing of the shipped change on uu (r4562, `sources/timing/js025-stack.*`, ours-pgo, 3 rounds; main from CTK-JS-018's separate run):** semver-many 9.393 s to 4.820 s (−48.7%, rounds 4.80 to 5.44 s, 12.8 to 7.0 times Node), picomatch-many 10.591 s to 5.460 s (−48.4%, 21.2 to 11.0 times Node). CTK-JS-024's collector fix is not in this branch, and part of the two savings overlaps.

Timing of the removed slice on uu (r4548, `sources/timing/`, ours-pgo, 3 rounds; main from CTK-JS-018's separate run): semver-many 9.393 s to 6.695 s, picomatch-many 10.591 s to 10.511 s.

The sections below describe the slice as it was evaluated.

## Decision on the slice (superseded)

Keep the slice for qualification. The profiled native semver-many build executed 37.87% fewer instructions with it. Keeping only the existing runtime would be simpler but would retain 776,252 unnecessary matcher stack allocations in this pass. For picomatch, work on stack setup in the existing interpreter first. Both remote submissions were blocked before receiving IDs.

The starting measurements on uu were 10.591 s against Node’s 0.499 s for picomatch-many (21.22×), and 9.393 s against 0.733 s for semver-many (12.81×). These are the ours-pgo and node rows of CTK-JS-018 sources/integration/timing/js018i-after-p.csv. The following counts explain work on the local x64 machine. They do not measure elapsed speedup.

## From a literal to a match

The input is a whole apps/js program translated from the pinned Node listing. In apps/js/src/translate.ts:266, CreateRegExpLiteral becomes an ign regexp carrying pattern and flags. In whole.ts:982 the TJS call JSCreateRegExpLiteral passes two strings. The program already compiles the matcher itself to mid via rtq/lower.ts, but every evaluation still parses the expression. In runtime/regexp-object.rtq:116 it allocates a fresh JSRegExp with zero lastIndex and escaped source. In regexp.rtq:1137, RegExpCompile scans captures, emits relative jumps and copies the words to a FixedArray. RegExpExecRaw flattens the subject and reserves registers plus a stack for 64 frames. RegExpMatchAt interprets opcodes, saves alternatives and restores registers on failure. Exhaustion retries with doubled space up to the existing limit. Failure otherwise advances the candidate position unless sticky or anchored.

RegExpBuiltinExec (regexp-object.rtq:175) produces strings and index from half-open register pairs. Test uses the exec protocol. In regexp-methods.rtq match, replace and split can read properties and call user exec. Replacing a call to test at its use site would need guards for all of that behavior.

### Irregexp

The local V8 cache has regexp-flags.h only for this subsystem. References below use [the pinned upstream tree](https://github.com/v8/v8/tree/12.4.254.21/src/regexp). In regexp.cc (CompileIrregexp, lines 547 onward) compilation selects a target for the subject representation. A bytecode result uses RegExpInterpreterTrampoline. The check around line 455 allows tier-up when the object still has bytecode. In regexp-compiler.cc the tree becomes nodes ending at accept (RegExpCapture::ToNode around line 3946). Choice nodes preserve continuation order and action nodes update positions and captures. Assemble (line 261) emits through a macro assembler. The compiler can defer state changes until a branch needs them (lines 91–151). The alternative interpreter keeps an explicit BacktrackStack and InterpreterRegisters (regexp-interpreter.cc lines 127 and 171). We can avoid virtualizing a stack entirely where there is no ambiguous continuation.

## What the programs use

scripts/02-count.cjs wraps the original Node exec for one driver iteration at the timed K and seed. The complete pattern list and checksums are in sources/counts.txt. These counts describe calls, not time.

|Source in the manifest packages|Observed operations|Decision|
|---|---|---|
|semver 6.3.1 semver.js:814,960,1006,1014,1105,1145,1204|The literal `/\s+/` is split with a sticky copy 679,380 times.|Compile a greedy whitespace run and accept y.|
|semver.js:399,648|`/^[0-9]+$/` runs 96,654 times.|Compile both anchors and ranges.|
|semver.js safeRe construction around lines 204–289|The remaining 165,461 calls include bounded repeats, alternation, optional groups, global replacement and captures.|Keep the word interpreter for generated version grammars.|
|picomatch 4.0.4 lib/parse.js:1110 and lib/constants.js:98–102|55 tests use an anchored escaped parenthesis followed by a negated class, 39 use an anchored negated punctuation run and three use a punctuation class.|Support an escaped punctuation prefix, negation and escaped class members.|
|Other picomatch literals|20 use a grouped alternative, 14 use lazy dot with two captures, one repeats a closing parenthesis.|Delegate alternatives and lazy captures.|
|lib/picomatch.js:331 and :139|24 constructed globs account for 48,000 of 48,132 calls. They use lookahead, lazy loops, noncapturing groups and branches.|The source depends on runtime options and glob parsing. Literal compilation cannot remove this cost.|

## Lowering and semantics

In apps/js/src/regexp-literals.ts:12–55, the compiler recognizes one atom with optional greedy + and outer anchors. Atoms are `\s`, `\d`, an escaped member of `().*+?`, or a nonempty printable ASCII class with optional negation, punctuation escapes and ranges. The class predicate falls back above 95 tests, the size of the printable alphabet, to bound expression depth. Only a class can have the optional escaped opening parenthesis prefix. A capture enclosing the consuming expression needs just a copy of the whole span. Accept only empty, g, y or gy combinations. This covers the two dominant semver literals without implementing a general parser. For each distinct supported source emit checked rtq builtins in the program's runtime, using the existing lowering to mid. A handwritten mid loop would duplicate the runtime's string and allocation operations. Keep the cached runtime unchanged for programs with no candidates.

whole.ts:1142 calls literalRuntime (regexp-literals.ts:92–126), which renames the two original declarations in a fresh runtime syntax tree and checks both the wrappers and the generated matchers. At construction, compare source and parsed flags, including when the ordinary constructor receives the source again through split. Store a negative first program word identifying the matcher. All existing opcodes are nonnegative. This avoids changing object layout or comparing strings per character. A constructor with identical source and compatible flags can share the same code. Otherwise use the original compiler. At raw execution dispatch on that word, leaving the interpreter intact for every ordinary program.

    for candidate from start through the subject in UTF-16 units
        require the start assertion when present
        consume the prefix and require one matching atom
        extend a greedy run to the first failure
        if the end assertion holds, return the span and any enclosing capture
        stop if sticky or start-anchored
    return null

The leftmost candidate wins. Shortening a greedy run cannot enable an end assertion, and there is no other suffix. A failed unprefixed run before $ can skip the run. For alternatives, nested repetition, lookaround and backreferences the existing ordered backtracker owns choice order and unset captures. The existing object layer always reads lastIndex, uses it only with g or y, writes the end on success and zero on failure for those flags and leaves it alone otherwise. Empty-match advancement remains in the string methods. Offsets are UTF-16 code units. The fallback retains existing refusals of u, v and d in RegExpCompile. No code point is silently treated as two characters under a Unicode flag.

## Gate

The initial plan below measures the pristine branch. The post-change plan in sources/plan.txt reached eight x64 suites. No shared lowering changed. The follow-up request narrowed timing to the two drivers and made both submissions conditional on the instruction counts.

```text

> gate
> node tools/gate/bin/gate.ts plan checkpoint --base origin/main

config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan checkpoint on tree a514e0fbbf5a against origin/main: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: none
  request 1: checkpoint worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
```

The focused command `node --conditions=ctk-source --test apps/js/test/regexp-literals.test.ts` passed once with no skips (sources/local.txt). The table in apps/js/test/regexp-literals.js:2–29 compares the start and computed end of the match, capture values and lastIndex with the pinned Node capture. It exercises both generated and fallback paths, including a sticky failure, a surrogate pair before a match, and the sticky copy used by split. It verifies Wasm output and checks that mid contains a generated matcher.

## Native instruction counts

The baseline uses origin/main at 08bafb2. The change is d265003. Scripts 04 and 05 ran each build and count sequentially. The pinned packages and drivers are those of tools/bench-js/js.ts:107–108. Each measured pass runs all 40 ranges and 200 versions or all 24 globs and 2,000 paths once. One pass exercises the full driver and includes startup, unlike the repeated timed workload. Training uses the separate small K and seed from the same table. Both semver builds read the same saved profile. Each native checksum equalled the pinned Node result. The outputs below are Callgrind Ir, including the WASI host.

|Cost as a share of all instructions|Semver before|Semver after|Picomatch before|
|---|---:|---:|---:|
|Total instructions|25,919,752,120|16,104,506,878|1,747,146,824|
|Raw matching|77.531%|73.349%|86.774%|
|Pattern compilation|5.870%|0.325%|0.056%|
|RegExp split excluding the engine|5.669%|9.036%|0%|
|RegExp replace excluding the engine|3.440%|5.308%|0%|
|Of the total, stack allocation and fill within matching|68.492%|60.792%|63.893%|
|Of the total, RegExpMatchAt within matching|8.371%|11.371%|22.548%|

scripts/06-shares.py sums inclusive incoming edges into RegExpExecRaw and RegExpCompile. For the two Symbol methods (regexp-methods.rtq:238,355), it subtracts the engine edges with that method on the stack. The 12 caller levels cover the observed five edges from raw execution to the method, plus JS dispatch and the outer String method. The last two rows overlap raw matching. Stack cost counts the direct calls from the word engine to AllocateWords, including any collection inside that call. The separate String wrappers also handle plain strings. Including all descendants, String split and replace took 37.63% and 32.68% before, 10.21% and 54.65% after. Neither ran in picomatch. See sources/shares.txt for integer counts.

Semver saved 9,815,245,242 instructions. Stack setup fell from 17.753 to 9.790 billion, accounting for 81.1% of the saving. The two generated matchers ran 96,872 and 679,380 times. Together they account exactly for the fall from 941,837 to 165,585 calls to allocate the matcher stack. The native counts include package initialization, which the earlier Node probe excludes. The remaining word path alone consumes 72.695% of the new total. The larger percentage for split machinery reflects the smaller denominator. Its own cost fell slightly from 1.469 to 1.455 billion.

### Reproduction

Run from the root in a fresh ticket work directory. Script 01 retrieves the two pinned tarballs. Check their printed digests against apps/js/ladder/manifest.json. Script 02 produced the source census. The raw profiles and binaries stay in ignored scripts/work.

```sh
D=ttmp/2026/12/11/CTK-JS-025--compile-regexp-literals
bash "$D/scripts/01-sources.sh"
~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node "$D/scripts/02-count.cjs"
mkdir -p "$D/scripts/work"
git archive 08bafb2 apps/js/src apps/js/runtime apps/js/package.json | tar -xC "$D/scripts/work"
TMPDIR=$PWD/$D/scripts/work node --stack-size=4000 --max-old-space-size=8192 --conditions=ctk-source $D/scripts/04-build.mts semver before
bash $D/scripts/05-count.sh semver before
TMPDIR=$PWD/$D/scripts/work node --stack-size=4000 --max-old-space-size=8192 --conditions=ctk-source $D/scripts/04-build.mts semver after
bash $D/scripts/05-count.sh semver after
TMPDIR=$PWD/$D/scripts/work node --stack-size=4000 --max-old-space-size=8192 --conditions=ctk-source $D/scripts/04-build.mts picomatch before
bash $D/scripts/05-count.sh picomatch before
python3 $D/scripts/06-shares.py semver.before semver.after picomatch.before
```

## Next step for picomatch

**Reduce stack setup first.** The allocator at regexp.rtq:46 fills every word of a fresh array sized for 64 frames (lines 1435–1437). RegExpMatchAt initializes its registers again and starts with no saved frames (1205–1218). A smaller initial stack could use the existing grow-and-retry path. Check whether the allocator already provides GC-safe zeroed slots before considering omitting the fill. The 63.89% includes allocation and collection, so it is an upper bound on this opportunity. The open question is how often smaller capacity would force a retry.

**Cache by source and flags.** A cache could reuse immutable programs across newly allocated regexp objects. Even eliminating all compilation would save just 976,506 instructions out of 1.747 billion in this pass. The 24 glob programs already serve 2,000 paths each.

**Optimize opcode execution.** The loop in RegExpMatchAt accounts for 22.55%. Improving common class checks and backtracking could benefit constructed patterns, but the larger setup cost would remain. Reassess the loop after changing stack setup.

**Compile constructed patterns at runtime.** The generated globs get enough reuse to consider this eventually. It requires installation of code and support for lookahead, choices and lazy repetition. The cheaper stack change reaches these same patterns without adding an execution tier.

## Remote qualification

The semver reduction justified both requests. The following commands each failed before submission with `gate: no forwarded socket from manuel@uu.local after 15 s:`. See sources/checkpoint.txt and sources/timing.txt. No verdict or new uu timing is available.

```sh
npm run gate -- checkpoint --base origin/main --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs --arch x64
OUT=$PWD/$D/sources/timing tools/bench/uu.sh js025-regexp bench-js --workloads semver-many,picomatch-many --builds node,ours-pgo --rounds 3
```

## Later

- Complete the narrowed checkpoint and timing once uu is reachable to establish correctness and wall time.
- Investigate interpreter stack setup for constructed expressions, keeping GC safety and retry cost visible.
- Leave richer backtracking, Unicode and indices support to their own runtime work.
