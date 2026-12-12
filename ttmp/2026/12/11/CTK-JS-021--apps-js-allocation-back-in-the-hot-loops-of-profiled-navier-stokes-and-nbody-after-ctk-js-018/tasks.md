# Tasks

## Done / to do
- [x] Reproduce: navier-stokes ours-pgo-wasm gc 1 → 74, nbody 0 → 858 (laptop)
- [x] Find the cause: R1's store_field/store_transition missing from storedDoubles (nbody); keyed `doubles=0` sites bailing out on double arrays since R1e (navier-stokes)
- [x] Fix: storedAt with R1's stores; every fast elements kind inline in keyed access; `doubles` attribute deleted
- [x] Focused test: corpus/inplace.js, test/inplace.test.ts
- [x] Design doc with V8 comparison and the gate setup
- [ ] Gate verdict: from the integration run (r4370 cancelled after 7 failures, fixed; r4505 cancelled unfinished: 804 passed, 0 failed, 123 not run)
- [x] Timing on uu (js021-after), compared with CTK-JS-018's js018i runs
- [x] PR #81 (not merged), vault report
- [x] crypto: cause counted and fixed (5c15b73, branch ctk-js-021/crypto): 8.97 G to 7.57 G instructions, 7.46 G before PR #81
- [ ] Integration run: time crypto, acorn-parse and deltablue, native and Wasm profiled
