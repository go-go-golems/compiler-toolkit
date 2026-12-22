# One meaning per op, and checks of rules, lowerings and passes

This is the document workspace for ticket CTK-MEANING-001. Start with [index.md](index.md).

## Scripts

Run them from the repository's root with `node --conditions=ctk-source`. With the default arguments they print the
numbers in section 8 of the [implementation guide](../../../../../packages/meaning/docs/implementation.md). The times
are from Node 22.24.0 on a 2.1 GHz Xeon.

| Script | What it does | Takes |
| --- | --- | --- |
| [01-mid-passes.ts](scripts/01-mid-passes.ts) | compares 3,000 random functions with what each of Mid's passes makes of them, and runs both where the answer is "equal" | 2 min |
| [02-changed-copies.ts](scripts/02-changed-copies.ts) | changes 8,000 copies in one place, and counts how many of the changes that matter are found by random inputs, by inputs at the edges, and by `compare` | 2 min |
| [03-rule-sets.ts](scripts/03-rule-sets.ts) | checks the rule sets of `apps/typed` and `apps/egraph` | 5 s |
| [04-clamp-clamp.ts](scripts/04-clamp-clamp.ts) | counts for how many limits the old and the new rule `clamp-clamp` are wrong | 5 s |

The first two take a number of functions and a seed. `compare` stops after some seconds, so a slower machine can leave
a few more results open.
