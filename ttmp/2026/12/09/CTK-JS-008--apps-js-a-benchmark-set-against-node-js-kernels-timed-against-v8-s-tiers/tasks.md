# Tasks

## Done

- [x] design-doc/01 before code
- [x] the kernels (apps/js/bench) and the js workloads in tools/bench, README, tests, gate suite bench/js
- [x] timed run on uu (r2516) and bling (ctk-js-008-bling-2), tables in the diary

## TODO

- [ ] the dashboard artifact: sources/ctk-js-008-js.csv (the coordinator; this session's artifact tools do not find it)
- [ ] after PR #47 is on main: merge main, switch js.ts's import to @go-go-golems/ctk-wasm/run/native
- [x] merge main (b50fa0a: CTK-JS-009, CTK-JS-006); the native runner from @go-go-golems/ctk-wasm
- [x] the JS workloads in their own workspace, tools/bench-js (design-doc/01 §11); tools/bench without apps/js
- [x] the gate: bench-js and test/tools/bench-js on tools/bench-js, the timing family runs either runner, tools/gate's recorded plans
- [x] checkpoint --base b50fa0a passes (r2760)
