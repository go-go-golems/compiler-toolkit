Continue ticket CTK-JS-023 in this worktree (compiler-toolkit-wt/js-023-v8-compare, branch ctk-js-023/map-checks, cut from current main). Read AGENTS.md, then the ticket: ttmp/2026/12/11/CTK-JS-023--v8-comparison-for-react-ssr-and-acorn (design-doc/01, the end of log/01-diary.md, scripts/). Your goal: find out why acorn's parser functions fail their map check on every call, show what V8 does there instead, and fix it if the fix is small.

## What is known
Your report's ranked ticket 2, "Stabilize parser map checks", left the cause open. CTK-JS-022's bailout census (ttmp/2026/12/11/CTK-JS-022*/sources/03-bailout-census-osr.txt, line 74 on) matches your Callgrind edges (sources/acorn-parse.edges.tsv) exactly:

| function | bytecode offset | FillMapCell calls | bailouts there |
|---|---:|---:|---:|
| pp.fullCharCodeAtPos | 0 | 1,324,832 | 1,324,832 |
| pp$9.eat | 0 | 861,544 | 861,544 |

So these fills always return -1. Each call of the two functions pays for a failed validation and then runs the rest of its body in generic code. acorn-parse has 6,224,166 bailouts in total over eight parses; pp.skipSpace, pp.finishToken, pp.readToken and pp.next fail a check_maps in the same way. Your data says the training profile saw a single map at the loads in fullCharCodeAtPos.

Code to read: lowerCheckMaps (apps/js/src/ics.ts, near line 721), FillMapCell and ValidateClaim (apps/js/runtime/ics.rtq, near lines 572 and 787), and apps/js/src/layout.ts, which predicts where the runtime puts an object's fields. Its header says a wrong prediction costs a failed validation and a bailout. That is a lead, not a finding.

Already on main, so don't redo: the collector scans each image object once (024), the regexp matcher starts with a small stack (025), long loops get a second, wider version after a bailout (022). CTK-JS-022's report §5.5 sketches a second version entered at the next call. That treats the symptom. Find the cause first.

## Questions, in this order
1. Why does validation fail? For fullCharCodeAtPos at offset 0, name the exact test that returns false, the claim's expected value and the object's real one (map, slot count, offset, representation, dictionary mode, prototype epoch). Trace the wrong value back to the code that produced it. Use the smallest JavaScript program that reproduces it, not acorn.
2. Is it one cause? Check the six functions named above. Say how many of the 6.22 million bailouts the cause explains.
3. What does V8 do there? With trace-repl (scripts/05-join.sh and 09-query.sh), capture fullCharCodeAtPos and eat: the feedback, the map checks TurboFan keeps, and what happens after the first mismatch. One capture per function.
4. What should we do? Compare the smallest fix of the cause with the alternatives (correct the prediction, take the layout from the profile, stop checking a site that keeps failing, §5.5's second version). Recommend one.

## Then
If the recommended fix is small (about 100 lines of production code, no new mechanism), build it with one focused test that fails without it. If it is larger, stop at the design and write it so that another engineer can build it.

Measure once, before and after, on current main:
- acorn: instructions for the eight parses (scripts/02-count.sh acorn-parse 8). Main has changed since your counts, so count main again.
- acorn: bailouts for one parse (scripts/06-bail.sh acorn-parse).
- react-ssr: instructions (scripts/02-count.sh react-ssr 6), to see that it does not get worse.
The output must equal node's. scripts/pinned/ holds your earlier inputs and captures; the profiles there predate main's changes, so make them again.

## Rules
- Start every heavy command (whole-program build, valgrind, trace capture) with `batch`, for example `batch bash scripts/02-count.sh …`. It queues and pauses jobs under one shared memory budget and returns the exit status. If your sandbox blocks it, ask for permission to run it outside. One heavy command at a time, no tmux, no background jobs left behind.
- Test only what you changed: your new test and the one or two test files that cover the code you touched. No full suites, and no gate or timing requests: the coordinator sends those.
- Stop measuring once a question is answered. No new tool, option or framework; put such ideas in one "Later" line each. "Not worth fixing" is a good answer if the numbers say so.
- Keep outputs in the worktree, not in /tmp. Don't commit any file of about 1 MB or more.
- If git can't write the index or a signature hangs, ask for permission; don't work around it.

## Write down
- A second report, design-doc/02-why-acorns-map-checks-fail.md: full, for a reader who doesn't know the engine. Explain map, map cell, claim and bailout when they first appear, and follow one call of fullCharCodeAtPos through our code and through V8's. Then the evidence with file:line and commands, the alternatives, the decision, the results, what is open. Plain prose, no analogies. Correct design-doc/01 wherever this changes it.
- Number new scripts from 14 in scripts/. Continue log/01-diary.md as you go, failures included.
- Commit at each step with "CTK-JS-023: …" messages. Don't push and don't open a pull request.

Finish with: the cause in two sentences, bailouts and instructions before and after, what is open, and the last commit hash.
