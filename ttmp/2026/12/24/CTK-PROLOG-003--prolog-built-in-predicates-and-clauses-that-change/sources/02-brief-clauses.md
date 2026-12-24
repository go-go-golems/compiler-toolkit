# Brief: CTK-PROLOG-003, part B (package P6, clauses that change)

You own this part: its design, its code, its diary and its commits. Part A (P5, built-in predicates) is being built by another agent on `ctk/prolog-003-builtins`. The coordinator reviews, uploads documents, and publishes the vault report.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-prolog`, branch `ctk/prolog-003-clauses`. It starts from `ctk/logic-phase-2`, which has your CTK-PROLOG-002, and has the design guide of part A. The code of part A is not in it. Part A changes the symbol table, the reader, the writer and the library, so keep your changes there small and in places of their own. The coordinator merges the two.

**Goal.** `dynamic/1`, `asserta/1`, `assertz/1`, `retract/1`, `abolish/1` and `clause/2` work as in the ISO standard. A program that adds and removes a clause a million times takes the same time per step throughout.

**The user's rule for testing:** no more than needed. Targeted tests while you build, on one engine. The big testing comes once, at the end of phase 3, and the coordinator does it.

**Read first**
1. P6 in `reference/01-work-packages.md` of CTK-LOGIC-002, and §14 of the guide in its `sources/`, up to "An interpreter for clauses". That interpreter is P10 and not part of this.
2. The trial `trials/prolog/stored-clauses.ts` in the worktree `logic-trials`. It is a claim to check, not a base to copy. It lacks the clauses that a program text gives for a dynamic predicate, and it never frees a removed clause.
3. Your own guide of CTK-PROLOG-002, and the guide of part A for the symbol table.

## Step 1: the design guide

Same form as your last one. Commit it, report in one line, and **start building at once**.

What the design must decide
- **The store.** Where the area lies, how large it is, what happens when it is full (`resource_error`, catchable, and nothing half added), and how `collect` treats it. Stored terms contain no references into the heap: say what guarantees that.
- **The view of a call.** A call sees the clauses that existed when it began. `born`, `died` and a counter do this. What happens when the counter reaches its last value?
- **Freeing.** A removed clause may go when no running call has noted a counter below its `died`. How is the oldest such call found? Consider calls whose choice point a cut, an error or a new query has removed, and calls that a collection has kept. What does it cost per `retract/1`?
- **Which predicates exist.** Names decide what is compiled (CTK-PROLOG-001). A stored body can call a predicate that no compiled clause mentions, and `assertz(new(1))` can name a predicate that nobody declared. Say what each does, what the standard asks for, and what a program without `assertz/1` pays (it should be nothing).
- **Control constructs in stored bodies.** `!`, `;`, `->`, `\+`, `catch/3` and variables as goals. A cut ends the clauses of its own predicate and no more. `$body` checks and converts a goal already: at which moment is a body converted, and what does `clause/2` give back?
- **First arguments.** The record keeps the kind of the first argument, so that a call skips clauses that cannot match and leaves no choice point behind its last one.
- **Between queries.** Does the database keep its changes when the host asks another query, or opens another run of the same program? What do `redo` and an abandoned query see?
- **Errors.** `permission_error` for a predicate with compiled clauses, and the others of the standard, from `Prolog.TABLE`.
- **What tables (P9) will need.** Tables will use this store. Name the interface they would use, but build nothing for them.

## Step 2: build

The random generator writes programs that change themselves, and the textbook's machine is the reference. Put one feature inside the other, with several answers on both sides: `retract/1` in `findall/3`, `assertz/1` in a `catch/3` that throws after some answers, a call that is still running while its clauses go. The defect of `catch/3` in `findall/3` was of this kind, and neither the random programs nor 66 directed goals saw it.

At the end: one `npm test` of `apps/prolog` with checks off and on, one minute of random programs, a handful of planted mistakes where the argument is subtle (freeing, views, a full store), the README, the test counts in `.gate.d/10-suites-packages.ts`, and one `timing` request on uu: the seven programs, reversing 30 elements with stored clauses (trial: 170 µs, and 65 with the kind of the first argument), and the loop of a million changes.

Then a vault report in the style of the earlier ones. Do not commit or push it there.

## Working rules
The same as in the brief of part A: diary in the investigation format, scripts numbered in `scripts/`, commits with specific paths and the `Co-Authored-By` line, no push, no merges into other branches, no gate requests except the one `timing` request, heavy commands through `batch`, checking scripts of about a minute, no skipped or weakened tests, `out of bounds` and `unreachable` are failures.
