# Gate friction log — CTK-032-F

Problems with the gate, its output or its documentation, written when they happened.

## ~00:47 `test --base` planned the whole wasm backend and bench, not a quick iteration

- **Command:** `npm run -s gate -- test --base d02bca240a9a --detach` (request `r1150`)
- **What happened:** the plan it printed lists `spec/native` (x64 and arm64), `test/apps/wasm`, `bench` (x64 and
  arm64) and several typechecks as `required`, and uploaded 2292 files to both hosts, for a change whose only
  behavioural surface is the decoder and validator of `apps/wasm`.
- **What I expected:** `test` while iterating to be the cheap event ("while working"), `checkpoint` the milestone one;
  `AGENTS.md` says "neither selects every suite, however far a change reaches" — but a `test` event for a change in
  `packages/mid` seems to reach everything that links mid, which is every app.
- **Cost:** the upload and the jobs took a few minutes of shared machine time for a change that mostly proves itself in
  one `node --test` of `apps/wasm/test/*.test.ts`. I have not waited for the verdict yet; if it is slow I will report
  the total time in the diary.
- **Severity:** slowed

## ~01:05 300+ "error … (the runner reported no outcome for it)" under one real failure

- **Command:** `npm run -s gate -- wait r1150`
- **What happened:** the verdict listed `error  bench @x64  clang/fib  [j1160]  (the runner reported no outcome for it)`
  for the bench items — "… and 323 more" — beside the two genuine failures. The real cause was one line in
  `typecheck/tools/bench @x64`: `apps/c/src/lower/program.ts(318,11): error TS2741: Property 'tags' is missing …`, and
  the bench job could not build its binaries without it.
- **What I expected:** the summary to say that the bench job could not start because a typecheck it depends on failed,
  or at least to rank the causes above their consequences (the first lines I read were 20 identical bench errors).
- **Cost:** a few minutes of `npm run gate -- log r1150 <suite>` fishing for the first real error; I also had to
  notice on my own that `test/apps/wasm`, the only item I cared about, was fine in the *other* direction (its failure
  was real and separate).
- **Severity:** slowed
