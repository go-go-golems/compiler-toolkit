---
Title: Diary
Ticket: CTK-CIRCUIT-002
Status: active
Topics:
    - frontend
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/24/CTK-CIRCUIT-002--device-laws-as-a-small-language/scripts/01-try-laws.sh
      Note: Reproduces every figure
ExternalSources: []
Summary: From a question about notation to a prototype that parses device laws and derives their slopes, and what failed on the way.
LastUpdated: 2026-12-24T08:26:27.702598601-05:00
WhatFor: Reviewing the evidence and resuming the work
WhenToUse: Before continuing CTK-CIRCUIT-002
---

# Diary

## Step 1: Two syntaxes, one tree, and slopes that nobody types

The question was about notation: arithmetic on symbols in `apps/circuit/src/devices.ts` is written as nested method calls. Reading the block showed a second cause. Each current is there twice, as a value and as its hand-derived slopes. So the prototype tests both ideas together: laws as text, and slopes derived while the law is built.

### Prompt Context

**User prompt (verbatim)**

> Create a new worktree and let's analyze https://github.com/go-go-golems/compiler-toolkit/pull/140/changes .
>
> I think the repeated arithmetic syntax in JS (example attached) is a bit hard to read.
>
> What would it look like in a scheme like syntax? What would a dedicated parser / language frontend look like? (answer here)..

The attached example is the JFET branch of `flows`, `devices.ts:130–153`.

**User prompt (verbatim), while the prototype's tests ran**

> Craete a new docmgr ticket and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

**Assistant interpretation:** An analysis and a guide, not a change to `apps/circuit`. A prototype outside the application supplies the evidence.

**Inferred user intent:** Decide whether device laws deserve a language of their own, with enough explanation that someone new could build it.

### What I did

- Made the worktree `compiler-toolkit-wt/circuit-syntax`, branch `ctk/circuit-syntax`, at 1b0de6c9, the head of PR #140.
- Wrote `scripts/laws/law.ts`: an infix parser, an S-expression parser, and `derive`, which carries slopes along by the chain rule over the existing `Arith`.
- Wrote all four devices as infix text and the JFET also as Scheme.
- Wrote `scripts/01-try-laws.sh`, which replaces `flows` in a copy of the application and runs its tests, a comparison with the hand-written laws, and a count of operations.
- Wrote the guide in `design-doc/`.

### What worked

- The two parsers give the same tree for the JFET.
- With the derived laws all 102 tests of `apps/circuit` pass, checks off and on.
- The number of Newton tries per sample is the same to three decimals in all eight circuits.

### What did not work

- **A slope of 0 is falsy.** The first version tested for a missing slope with `x && y`. On IR values that works. On plain numbers a slope of `0` dropped its partner. Three tests failed, all of them for small signals, because only `slopesOf` runs laws on numbers (`sources/06-zero-is-falsy.txt`):

```text
two field-effect stages: 0.00014647339171188574
{"drain":4700,"source":1000}: 0.0036891362137652073
seed 48: 0.03519453041465091
```

- **An absent slope in a main current.** A small example law that ignores `w` was built as `null - 1e-12`. None of the four devices does that. `derive` handles it now and `compare.ts` checks it.
- **My script counted wrong.** Its last lines said `total checks=on: tests 0, pass 0, fail 102` while every job had passed: node's reporter puts a mark before each count, which shifted the columns that `awk` added up. A first repair with `sed` did not help. The counts are looked up by name now, and the totals in `sources/04-tests.txt` were computed again from the recorded lines of the last run.
- **The first version did not type-check** (`error TS2456: Type alias 'E' circularly references itself`). The tests do not notice, since Node only strips types. The script runs `tsc` too.
- **A claim about `front.ts` was wrong** in the draft of the guide: that a kernel returns one number. It can return a short array. Reading `ReturnStatement` corrected the argument in D3.

### What I learned

- The triode differed most from the hand-written slopes, 3.3·10⁻⁷. At the worst point the plate is below the cathode, where the true slope is 0. The derived law gives 0, the hand-written one −3.3·10⁻¹⁶.
- Computing each slope factor once, and not once per direction, saved 3 to 12 operations per try in the examples with JFETs and tubes.

### What was tricky

`pos(x)²` needs no choice in its slope, since `2·pos(x)` is already 0 on the closed side. Without that special case every JFET would carry two more selections in the loop.

### What warrants a second pair of eyes

- The uniform trace of 10⁻¹² S. The main currents of Q and J have none today.
- The 2 to 12 % more operations per try. Nothing was timed.

### What should be done next

The three questions in section 13 of the guide. The first, which syntax, blocks phase 1.

### Code review instructions

Read `scripts/laws/laws-infix.ts` beside `apps/circuit/src/devices.ts:97–233`, then `derive` in `scripts/laws/law.ts`. Then run:

```bash
npm ci
ttmp/2026/12/24/CTK-CIRCUIT-002--device-laws-as-a-small-language/scripts/01-try-laws.sh /tmp/laws
```

It took about two minutes on a busy laptop with `JOBS=6`.
