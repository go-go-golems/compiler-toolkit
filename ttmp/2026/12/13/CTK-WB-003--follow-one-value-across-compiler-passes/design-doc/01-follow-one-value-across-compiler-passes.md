---
Title: Follow one value across compiler passes
Ticket: CTK-WB-003
Status: active
Topics:
    - js
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/backend/src/rv32/legal/split.ts
      Note: keepOrigins
    - Path: repo://packages/workbench/src/compare.ts
      Note: Pairs values by identity and follows one
    - Path: repo://packages/workbench/src/page/ir-view.ts
      Note: The IR view
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T13:03:09.304393058-05:00
WhatFor: ""
WhenToUse: ""
---

# Follow one value across compiler passes

## The question a reader has

"What did the optimizer do to this expression?" Today the answer takes a line diff of two printed functions. That diff is wrong in both directions:

- **It reports changes that did not happen.** `rv32/rv32-i64` rebuilds `twice` and renumbers every value. The text diff marks `%5 = f64.add %4, %4` as removed and `%9 = f64.add %8, %8` as added. It is the same operation on the same inputs.
- **It does not explain changes that did.** In `gcd`, `mid/simplify` turns `%11 = f64.eq %4, %10` into `%11 = f64.eq %4, %35`. The diff shows two lines. It does not say that `%10` was replaced by `%35`, which the toolkit recorded.

Each step also clears the selection, so the reader has to find the value again by eye. See `../sources/before-gcd.png`.

## Principles

1. **Compare recorded identities.** The toolkit knows which value is which. Text is the fallback when there is no shared identity (a snapshot pinned in an earlier compile, or an old capture). The view says which of the two it used.
2. **Never claim more than was recorded.** An explanation quotes the compiler's event (`simplify: replaced by %35`). With no event, it says nothing was recorded. A jump to assembly is labelled as a jump to the function.
3. **The followed value is the anchor.** Stepping changes the pass. It keeps the value, its place on screen and the keyboard focus.
4. **One selection for pointer and keyboard.** Both go through the same state.
5. **Improve IR and Passes.** No new panel.

## What a snapshot records

`Tracer` and `printFunction` (`packages/workbench/src/trace.ts`) add display data to the existing `IRSnapshot`:

| Field | Meaning |
| --- | --- |
| `IRLine.id` | The identity of the value on this line. A clone made for a target has the identity of the value it copies. Terminators have one too, although they print no `%ref`. |
| `IRLine.from` | The identities it was made from, nearest first, through every recorded origin. |
| `IRSnapshot.params` | The same for parameters, which are printed on the header line. |
| `IRSnapshot.events` | What the toolkit recorded on each value since the previous snapshot of this function: `created by inline`, `simplify: replaced by %35`, `licm: moved to entry`. It includes values that are gone. |

Identities are numbers from one counter in the compiler worker. They mean something only within one compile. They are optional, so captures made before this ticket still open and compare by text.

Nothing changes in the toolkit. `history()`, `origin()` and `erased` are public.

## Comparing two snapshots

`packages/workbench/src/compare.ts` has no DOM and no compiler. `compare(before, after)` gives rows in the order of the later listing:

- A later value pairs with the earlier value of the same identity, or else the nearest one in `from`. When one value became several, one of them is the pair and the rest are additions that name the value they came from.
- The text of a pair is compared after renaming the earlier operands to the values they pair with. Equal means unchanged, and the row notes that it was only renumbered. An operand whose value is gone never compares equal, even if the number was reused.
- The longest increasing run of pairs stays in place. A pair outside it has moved. When a whole block moved, only its label says so.
- Earlier values with no pair are removed.

This is O(n log n). The Myers diff stays for text.

`track(snapshots, at, id)` composes the pairs from step to step, in both directions. A value that was replaced continues as its replacement, with the event shown. A value that was erased ends.

## The IR view

- **Header:** function, previous and current stage, pin, the settings the compile used, counts of each kind of change. The earlier snapshot is always on the left.
- **Listing** shows the current IR with a mark in the gutter for each changed row. **Compare** shows both, side by side in a wide tile and as `−`/`+` rows in a narrow one. **Only changes** folds unchanged rows into a line that opens on click.
- **The followed value** sits under the listing: its path through the passes as steps to jump to, what this step did and why, its inputs, uses, source position, Lineage and the function in Output.
- Every mark has a glyph as well as a colour.

| Key | Action |
| --- | --- |
| ↑ ↓ Page Home End | move the selection |
| `n` `N` | next, previous changed row |
| `]` `[` | next, previous step that changed the function |
| `}` `{` | next, previous step that changed the followed value |
| `c` `u` `p` | Compare, Only changes, Pin |
| Enter, `s`, `o` | Lineage, Source, Output. Escape returns to IR |

## Alternatives

- **Improve the text diff** by matching lines with similar text. It would still guess, and the recorded answer is available.
- **Add events with value references to the toolkit history.** `replaced by %35` is text. The view resolves the ref in the next snapshot. Refs are unique within a function, so this is enough for display. If another client needs it, the toolkit should record the value.
- **Three columns like QJS Bench.** QuickJS has three passes. We have up to 43 steps, so two columns and a path through the steps fit better.
- **Keep the selection by ref.** Refs are renumbered by lowerings, and `jump` and `ret` have no number.

## Limits

- Assembly has symbols and no line table. The link goes to the function.
- A pass that rebuilds values without naming their origins breaks the path. The view shows the value as removed with no recorded reason.
- The compiler worker keeps lineage for C only for the final IR of each stage.
