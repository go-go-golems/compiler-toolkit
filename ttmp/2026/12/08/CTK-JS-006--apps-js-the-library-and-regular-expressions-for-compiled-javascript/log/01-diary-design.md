---
Title: 'Diary: design'
Ticket: CTK-JS-006
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The design of CTK-JS-006 (regular expressions, JSON, Map and Set, Symbol, iteration), as written by the design agent: what was read, decided and left open."
LastUpdated: 2026-12-08T20:44:15.217305931-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: design

The design agent's diary for CTK-JS-006. The design document is design-doc/01.

## Step 1: The request, the evidence on regular expressions, and the design

The same agent designed CTK-JS-003 to CTK-JS-007; the shared reading and the census (with its two failed first runs and
their fixes) are in CTK-JS-003's diary, Step 1. This step records the evidence specific to this ticket and the
decisions.

### Prompt Context

**User prompt (verbatim), 2026-12-08, as the coordinator's brief quotes it:** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", "how would you break this into tickets?", then "ok, create
the tickets and their design docs, and then send off agents to build them (and have them keep diaries and all)." And:
"we don't care about timing for any of this work, only once significantly bigger packages start working".

**The brief, for this ticket (summary):** a regular-expression engine of our own (a backtracking compiler to rtq/mid
or an interpreter in rtq; the feature set the ladder needs), RegExp and the string methods that use it, JSON, Map and
Set, Symbol; skim ms, cookie, semver, picomatch, acorn for what they use, especially regex features.

**Assistant interpretation:** choose the engine's form and its feature set from evidence, and design the rest of the
library the five packages need.

**Inferred user intent:** the five packages compiled natively next.

### What I did

- From the census JSON (CTK-JS-007 `sources/census/`), computed per package the distinct (source, flags) patterns and how
  many were made at run time: React 2 / 0, ms 1 / 0, cookie 3 / 0, semver 74 / 76 constructions, picomatch 6 / 2,
  acorn 24 / 19, fast-deep-equal 1 / 0; 111 distinct in all. Feature counts over distinct patterns: semver 35 with
  counted quantifiers; picomatch 2 with lookahead, 4 with lazy quantifiers; acorn 2 lazy. Flags seen: g, i, y.
- Grepped the packages' files for lookbehind `(?<[=!]`, named groups `(?<[a-zA-Z]`, backreferences, `\p{` and the `u`
  flag: none except one backreference in picomatch's constants.js line 100 (`/(\\?)((\W)(\3*))/g`).
- Read acorn's `new RegExp` sites (lines 48, 49, 249, 285, 5875) and its flag handling (lines 4068–4098: `u` and `v`
  are only parsed when acorn parses regex literals in its input, which the probe's input has none of).
- Ran node 22.23.5 on error and formatting cases (design-doc/01 §3.2).

### Why

- An interpreter in rtq, not a compiler to mid: 97 of the patterns the probes construct are made at run time, and
  native code cannot generate code at run time before the roadmap's step 11.
- The non-`u` Annex B grammar: that is what every observed pattern uses.

### What worked

- The census's regular-expression records were enough to fix the feature set; nothing needed a second run.

### What didn't work

- My first summary counted census entries (one per method and pattern) as patterns (e.g. "semver 107"); recounting
  distinct (source, flags) pairs gave 74. The design document uses the distinct counts.

### What I learned

- semver's patterns use counted quantifiers up to `{0,256}` and `{1,250}`; unrolling them would make programs of
  hundreds of copies, hence the counter instructions (`SET_COUNTER`, `LOOP`).
- Every regular expression in the React probe is for HTML escaping and attribute-name validation.

### What was tricky to build

- Not allocating while matching (the collector may move the subject) and still growing the backtrack stack: solved by
  abandoning the match and restarting with a larger stack, which is correct because matching has no effects.

### What warrants a second pair of eyes

- §5.1.5: refusing `u`, lookbehind and named groups with a SyntaxError naming the feature; a package that probes for
  support inside try/catch would take its fallback path, which is node-observable only if node's own probe succeeds
  differently. None of the five packages probes at load time (acorn only when parsing a regex literal).
- §12: iteration, BigInt and URI functions assigned to this ticket.

### What should be done in the future

- Add `u` first if a ladder package needs a refused feature.

### Code review instructions

- design-doc/01 §3.1 (evidence table), §5.1 (engine), §5.4 (Map and Set forwarding), §7 (differential tests).

### Technical details

- Instruction set modelled on QuickJS's libregexp: CHAR, CHAR_I, ANY, ANY_ALL, CLASS, NOT_CLASS, LINE_START, LINE_END,
  WORD_BOUNDARY, NOT_WORD_BOUNDARY, SAVE, RESET_CAPTURES, SPLIT_GREEDY, SPLIT_LAZY, JUMP, SET_COUNTER, LOOP,
  PUSH_POSITION, CHECK_PROGRESS, LOOKAHEAD, NEGATIVE_LOOKAHEAD, LOOKAHEAD_END, BACKREF, BACKREF_I, MATCH.
