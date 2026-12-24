# Brief: CTK-DATALOG-005 (packages D6 and D7)

You own this ticket: its design, its code, its diary and its commits. The coordinator reviews, uploads documents, and publishes the vault reports.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-datalog`, branch `ctk/datalog-005`. It starts from `ctk/logic-phase-2`, which has CTK-DATALOG-004.

**Goals**
- **D6:** the database in linear memory (`open(graph.get('mid'))`) can remove facts. One edge less costs less than a tenth of a first evaluation, on the graph with 1,000 nodes and 2,000 edges.
- **D7:** `degree(X, count(Y)) :- edge(X, Y).` and `total(X, sum(W)) :- edge(X, Y, W).` work in both databases, and stay up to date when facts come and go. One new edge changes one key and touches no other.

The guide's author tried neither. Do D6 first: a changed count is a lost row for the groups behind it.

**The user's rule for testing:** no more than needed. Targeted tests while you build. The big testing comes once, at the end, and the coordinator does it.

**Read first:** D6 and D7 in `reference/01-work-packages.md` of CTK-LOGIC-002; §7 (last paragraph) and §8 ("The same in Mid") of the guide in its `sources/`; §13 of your guide of CTK-DATALOG-004; §15.6 to §15.11 of the textbook (`logic/textbook`).

## Part A: removals in linear memory

Design first, as in your last ticket: one guide for a new intern, committed, one line to me, and then **start building at once**.

What the design must decide
- **Heights.** A row's number is its height in a group with one relation. What do groups with several relations use, and what does a program pay that never removes a fact?
- **Nothing changes until everything is known.** A repair in linear memory must be able to give up without an undo list. Where does "out" stand meanwhile, and what clears it?
- **Dead rows.** `insert` must treat a dead row as missing, the slot of the hash table must lead to the new copy, and index chains rely on falling row numbers. How do the heirs of CTK-DATALOG-003 fit in? When are dead rows left behind?
- **The version before the batch**, with `start`, `lo`, `hi` and `n`, when rows of other groups are gone as well as new.
- **A full relation or a failed batch in the middle of a repair.** What stays valid, and what runs again?
- **When to give up.** The same rule as in the JavaScript database, in units that fit here, with its own measured weights.
- **Batches that remove a large part of the facts.** They are 8 to 18 times slower than starting again in the JavaScript database, because the estimate describes the version before. Find a rule that needs no constant from one kind of program. One candidate, for you to check: after the first part of the lost rows of an input has been followed, compare the cost so far with the share of the input that is done, and give up as soon as the projected cost passes the limit. Whatever you choose goes into both databases, with a measurement of the table in §10 of your last guide. If no rule is clearly better, say so and leave it.
- **Code size.** Every program gets more functions. What does a program without removals pay in Wasm bytes and in time to compile? Is an option needed?

## Part B: count and sum

A second, short guide, committed before the code.

What it must decide
- **What is counted.** Rows are sets. Does `count(Y)` in `degree(X, count(Y)) :- edge(X, Y, W)` count two edges with the same Y once or twice? What do two rules for the same head do? Say it with examples, compare with the textbook and with what common systems do, and choose.
- **Groups.** Such a rule reads finished relations only, like `not`. Which error does a program get that counts inside its own recursion?
- **How a key is computed again**, in both databases, and whether a sum can simply be adjusted by the difference. Adjusting is faster, and computing again is simpler to trust. Say what each costs for a key with many rows.
- **Overflow** in linear memory. `min` over a sum already has a rule for integers that are too large.
- **Questions** (magic sets) about such a relation, and a count of nothing: is there a row with 0?

## At the end of each part

One `npm test` of `apps/datalog` with checks off and on, one minute of random programs against the JavaScript database and a naive evaluator, planted mistakes where the argument is subtle, the README, the test counts in `.gate.d/10-suites-packages.ts`, and one `timing` request on uu. Programs without the new features must not get slower.

After each part, a vault report in the style of the earlier ones (`Projects/2026/12/24` in `/home/manuel/code/wesen/go-go-golems/go-go-parc`, textbook style, no analogies). Do not commit or push it there. Tell me when part A is finished, and go on with part B without waiting.

## Working rules

The same as in your last ticket: diary in the investigation format, written as you go; numbered scripts; commits with specific paths and the `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` line; no push, no merges into other branches, no gate requests except the `timing` requests; heavy commands through `batch`, at most two at the same time; checking scripts of about a minute; no weakened or skipped tests.
