Continue CTK-JS-024 in this worktree. Commit your uncommitted work first.

1. Find the cause. Count acorn-parse only, one build at a time, in this order: `before`, `after`, `main`. Compare the functions that grew. Then run an ablation (`noinline`, `nopoly`, `novirtual`) only if the comparison does not already name the cause, starting with the most likely one, and stop as soon as one explains it.
2. Fix it with the smallest change that addresses that cause. If the regression is the price of something that helps the other programs more, or the fix would need a new mechanism, do not build it: report the evidence and recommend.
3. If you fix it: one focused test for the mechanism, and instruction counts for sched and nbody to show they did not get slower. Nothing else locally.
4. If you fix it: one `npm run gate -- checkpoint --base origin/main --suites <only what you reach> --arch x64`, and one timing request for the real programs against origin/main, with the results written into your ticket.

CTK-JS-021 (PR #81, branch ctk-js-021/alloc-regression) changes `apps/js/src/access.ts` and `maps.ts` and fixes keyed accesses that bailed out on double arrays. Read that diff before you conclude, in case it is the same cause.
