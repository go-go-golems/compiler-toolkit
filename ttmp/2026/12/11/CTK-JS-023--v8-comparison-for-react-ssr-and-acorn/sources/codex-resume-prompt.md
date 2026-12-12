Continue CTK-JS-023 in this worktree. You have most of the data already. Commit your uncommitted work first.

Finish the analysis from what is in `sources/` and `scripts/pinned/`. Run at most one more capture or count per program, and only if a specific claim in the report depends on it. Say which claim.

The report must answer, for react-ssr and acorn-parse:
1. where our time goes and where V8's goes, as one table per program;
2. for the three to five largest gaps, what V8 does that we do not, with evidence, and a rough estimate of the instructions it would save;
3. a ranked list of at most five candidate tickets, each with a two-line scope and its expected gain, marked as evidenced or conjecture.

You already found that acorn's megamorphic keyed loads come from the one-time AST walk, and that react-ssr bails out at a keyed load in `pushStartGenericElement` and at a string add in `Row`. Findings like these are what the report is for. No production code, no tests, no gate request.
