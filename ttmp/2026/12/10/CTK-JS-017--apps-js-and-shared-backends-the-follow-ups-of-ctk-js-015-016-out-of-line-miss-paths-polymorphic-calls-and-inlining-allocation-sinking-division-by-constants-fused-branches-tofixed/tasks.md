# Tasks

## Design (done)

- [x] Evidence for each item (scripts 01–04, sources/), toFixed's state
- [x] design-doc/01: six items, three build tracks, questions, breaks

## Track A — shared compiler code (packages/mid, packages/backend, apps/js runtime) — PR #64, merged in #67

- [x] A0 timing and React compile table before (uu r3561, r3565, r3575, r3636; bling) — log/02, step 1
- [x] A1 D1: no per-call zero stores (9b1f79f); redesigned after measuring: a reservation zeroes its words once at
  entry, no high-water mark (4b15a13)
- [x] A2 D2: one home word per root, no redundant saves (d70563d, caa030a, b4b92b2); built because A1 left React's
  allocate slope at 1.53 (Q1)
- [x] A3 D8: `i64.mulh_u`/`i64.mulh_s` in mid, the interpreter and every backend (b4861ff)
- [x] A4 D9: division by constants in simplify; rtq's Div10/UMulHigh64 replaced (b4861ff); emitter stack fix (1528cad)
- [x] A5 timing after (uu r3694, r3696, r3698, r3700, r3707/r3709; bling), checkpoint r3812 PASS (narrowed), PR #64

## Track B — native branches (packages/backend) — PR #62, merged in #67

- [x] B0 timing before (Track C's uu before runs, Track A's js017a-c-before; bling)
- [x] B1 D10: split and/or/select conditions into branch chains before selection, x86-64, AArch64, RV32 (c71088e)
- [x] B2 AArch64 redoes a compare with other uses (98a2209)
- [x] B3 timing after (uu r3579, r3581; bling), checkpoint r3585 (narrowed; only the known bench-js-programs out of
  memory of main), PR #62

## Track C — apps/js calls, inlining, allocation sinking — PR #66, merged in #67

- [x] C0 timing before (uu r3622, r3626, r3624, r3620; bling) — log/04, step 4
- [x] C1 D5 (5354d58)
- [x] C2 D3: `call_targets` (up to four targets, local fallback) (65f1bfa)
- [x] C3 D4: inlining of hot calls in tjs (be5b6e1); no inlining into callers entered rarely, for Wasm only
  (ace79d3, 07547e6, `WholeOptions.tierUpOnEntry`)
- [x] C4 D6: `construct_targets` (be5b6e1)
- [x] C5 D7: virtual objects, `MaterializeObject` (be5b6e1); ConvertReceiver inline (03c19a9)
- [x] C6 timing after (uu r3794, r3725; bling), narrowed checkpoint r3785 + r3821 PASS (x86-64), profile.test fix
  (14d79a7), PR #66

## V8 comparison (branch `ctk-js-017/v8-compare`, not merged)

- [x] analysis/01-v8-vs-ours-sched-props-nbody.md, log/06-v8-compare-diary.md (62b14e5, 39fe3e5): the remaining gap on
  sched, props and nbody is the property access (recommendations R1–R6, taken up by CTK-JS-018)

## Integration — PR #67 (874cfa6), log/07-integration-diary.md

- [x] #65 (bench-js-programs: one build process per program), #62, #64, #66 merged in that order as #67
- [x] the full `integrate` verdict on 874cfa6: r3883 PASS (7186 items, x86-64 and AArch64, real-world C included)
- [x] timing deferred to integration, before 80a7cd2 → after 874cfa6: JS kernels and real programs (uu, bling), C
  benchmarks (uu), React's compile time (uu, CTK-043's format); bling's C pair and package programs completed after (log/07 steps 15-16)
- [x] the verdict and the tables on PR #67 (comment 7637432737); the vault report

## Follow-ups

- [x] Q4: remove mid's `HOT_CALL` and `InlineOptions.maxHotCallee` (no producer since Track C): 6a0f82d, test r3971
  PASS, PR #68 (open)
- [x] Track A's open movements, checked against the integration timing: fib 1.02, strbuild 0.95, props 1.02 (ours,
  uu); numstr's Wasm 1.01; acorn-parse's profiled build: see the next item
- [ ] **acorn-parse's profiled builds 2.4–2.5× slower** (2142 → 5093 ms natively on uu; 903 → 2094 on bling), splay's
  unprofiled builds 1.2× on uu only, profiled Wasm of splay/crypto/deltablue 1.3–1.8×: arrive with #66's merge (three bisection points), cause
  not established (log/07 steps 9, 12)
- [ ] the division rule on Wasm: strsearch's Wasm builds 1.12–1.13 on bling, numstr's Wasm flat on both hosts while
  native gains; the modules now multiply where they divided by constants (scripts/13). Measure with the rule off for Wasm
- [ ] the V8 comparison's R1–R6 (CTK-JS-018: map checks and constant field offsets in tjs, then load elimination)
