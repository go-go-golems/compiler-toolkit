---
Title: 'Diary: Math'
Ticket: CTK-JS-004
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The Math helper's diary: V8 12.4's ieee754.cc ported to rtq (runtime/math.rtq), the Math object's table row, and its tests bit for bit against node 22.23.5"
LastUpdated: 2026-12-09T00:50:15.602219426-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: Math

The diary of the helper that builds CTK-JS-004's `Math` object (design-doc/01 §5.8, the `Math` row; §4 principles 3
and 5; §7.2) on branch `ctk-js-004/math`, in the worktree `compiler-toolkit-wt/js-004-math`. Steps are chronological.

## Step 1: The sources, the port, the Math object

I read the contract and CTK-JS-003's numbers helper (the precedent: `Float64Pow` and its fixture), fetched node
v22.23.5's V8 sources, checked which implementation node 22.23.5 runs for each function, and ported V8 12.4's
`src/base/ieee754.cc` to rtq function by function, with `Math`'s JavaScript functions, V8's `hypot` and V8's
`Math.random` around it. The runtime checked on the first try.

### Prompt Context

**User prompt (verbatim):** the brief of the CTK-JS-004 building agent, quoted in full:

> You are a helper of the CTK-JS-004 building agent in the compiler-toolkit repository. Your piece: **the `Math` object for compiled JavaScript**, written in rtq, bit-exact with node v22.23.5. Work carefully and keep a diary.
>
> ## Where
> - Worktree: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-004-math`, branch `ctk-js-004/math` (created at baa5b07, `npm install` done). Work only there. Read the repo's `AGENTS.md` first.
> - Ticket: `ttmp/2026/12/08/CTK-JS-004--apps-js-the-object-model-in-compiled-code-maps-properties-prototypes-elements-a-first-library/`. Its design-doc/01 §5.8 (the `Math` row) is your contract; §4 principles 3 and 5. Write your diary as `log/03-diary-math.md` in that ticket (create it with `docmgr doc add --ticket CTK-JS-004 --doc-type log --title "Diary: Math"`, then rename/keep the file it makes; one file only).
> - What exists: apps/js (a JS engine compiling V8 bytecode through the toolkit). The runtime language rtq is in `apps/js/src/rtq/`, its sources in `apps/js/runtime/*.rtq`. A precedent to copy closely: CTK-JS-003's number helper (its ticket `ttmp/2026/12/08/CTK-JS-003--*/log/03-diary-numbers.md`), which ported V8's `base::ieee754::pow` as `Float64Pow` in `apps/js/runtime/conversions.rtq`, tested in `apps/js/test/conversions.test.ts` against a fixture recorded with node 22.23.5 (`apps/js/test/pow-node22.ts`, made by CTK-JS-003's `scripts/02-pow-against-node22.ts`). The pinned node is `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node` (or `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/node-v22.23.5-linux-x64/bin/node`). Built-in functions have the uniform signature `(closure: Object, receiver: Object, newTarget: Object, argc: int32, argv: int32): Object` and read arguments with `GetArgument(argc, argv, i)` (see `runtime/builtins.rtq`, e.g. `GlobalIsNaN`); `ToFloat64(x)` is ToNumber to a double (transitioning); `Float64ToNumber(d)` makes a Number. The built-in objects are one table in `apps/js/src/builtins.ts`.
>
> ## What to build
> 1. `apps/js/runtime/math.rtq`: V8 12.4's `src/base/ieee754.cc` (fdlibm) ported function by function to rtq on float64 — `log`, `log2`, `log10`, `exp`, `expm1`, `log1p`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `sinh`, `cosh`, `tanh`, `cbrt` (and whatever helpers they need: `__kernel_sin/cos/tan`, `__ieee754_rem_pio2` with its large-argument path) — plus `abs`, `floor`, `ceil`, `round` (JS semantics: -0, .5 rounding toward +∞), `trunc`, `sign`, `min`, `max` (any number of arguments, NaN and -0 rules, ToNumber of every argument in order), `sqrt`, `fround` (round to float32: mid has f32 conversions, check `packages/mid` ops), `imul`, `clz32`, `hypot` (V8's algorithm: check what V8 12.4 does — it is in Torque `src/builtins/math.tq`), `pow` (reuse `Float64Pow`), `random` (V8's xorshift128+ with a fixed seed: deterministic; keep its state in an image object, as `numtables.ts` registers image objects with `registerImageObject`), and the constants (`E`, `LN10`, `LN2`, `LOG10E`, `LOG2E`, `PI`, `SQRT1_2`, `SQRT2`, `Symbol.toStringTag` excepted). Each JS-callable function a builtin with the uniform signature named `Math<Name>` (e.g. `MathSin`), with V8's `length`. Fetch V8's sources for exact algorithms if you need them (V8 12.4.254.21 is in `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/v8-12.4.254.21` or `/home/manuel/code/wesen/go-go-golems/v8-12.4.254.21` — check; prefer reading those over memory).
> 2. The `Math` object: put its table rows in a new file `apps/js/src/math.ts` exporting `MATH_OBJECT: BuiltinObject` (the type from builtins.ts; methods non-enumerable, constants read-only/non-enumerable/non-configurable as the spec says), and wire it with the smallest possible change to `builtins.ts` (add it to `BUILTIN_OBJECTS` and a `Math` property on the global object). The coordinating agent is rewriting builtins.ts and the object model on another branch and will merge yours, so keep your edits outside math.rtq/math.ts tiny.
> 3. Tests in a new `apps/js/test/math.test.ts`: each function against node 22.23.5 **bit for bit** — a special-value grid (±0, ±∞, NaN, subnormals, ±1, π multiples, huge arguments for the trig reduction, values near the branch thresholds in fdlibm) plus seeded random doubles (`test/rng.ts`), recorded as a fixture generated by a ticket script (`scripts/02-math-against-node22.ts`, numbered in the ticket's scripts/ folder; the fixture as `apps/js/test/math-node22.ts`, like pow-node22.ts). The host node of the tests may be newer, so the fixture, not the host, is the oracle. The design asks 10^5 doubles per function; keep the fixture small enough to commit (e.g. hashes of the results over 10^5 inputs plus a few hundred explicit cases), and keep the test fast: fewer inputs under `TK_CHECKS=1`, and run the full count on Wasm and native, a sample on mid's interpreter (look at how conversions.test.ts and test/rtq-harness.ts do it). Also check that `Math.random` is deterministic and in [0, 1).
> 4. One whole-program check: a small test that compiles a JS program using several Math functions whole (`compileWhole`/`runWhole`, see test/whole.test.ts and the CLI `npm run js -- run <program.listing> --whole --engine native --check`) is welcome but optional; the coordinating agent will add corpus programs.
>
> ## Pitfalls known here
> - AArch64: node on AArch64 (the gate's bling host) may compute some fdlibm results differently from x86-64 node (C++ compiled with fused multiply-add contraction; CTK-JS-003 hit this with parseInt, see its diary Step 7/8). The fixture recorded on x86-64 is the oracle everywhere; compiled code must give the x86-64 answer on every engine (mid's interpreter and Wasm have no FMA; check the native backends do not fuse). Never take the host's Math as the oracle in a test that the gate runs on bling.
> - rtq is a small language: read `src/rtq/syntax.ts`/`check.ts` for what it supports (no generics, int32/uint32/int64/float64 machine types, `extern macro` bindings in `src/rtq/externs.ts`). Missing float ops (f32 demote/promote, copysign, etc.) are added as extern macros bound to mid ops in externs.ts.
> - `npm run js -- rtq check` checks the runtime sources; `npm run js -- rtq mid --fn MathSin -O` shows a builtin's mid.
>
> ## Rules
> - Correct output, not identical output; no timing of any kind (the user: none until significantly bigger packages work).
> - Tests: `cd apps/js && npm test` must end `fail 0` in both modes (TK_CHECKS off and on) on your final tree; while working, run your own test files (`node --conditions=ctk-source --test test/math.test.ts`, and with `TK_CHECKS=1`). Do not run the gate (`npm run gate`) — the coordinating agent gates the merged result.
> - Diary: write as you go (the request quoted, what you did, what failed with the exact command and error, what you learned, commits). Never invent output.
> - Commits: small, explained, each ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push with `git push origin refs/heads/ctk-js-004/math:refs/heads/ctk-js-004/math`. No PR, merge nothing into other branches.
>
> ## Final report
> Branch head and commits; the functions built and how each was checked (counts per engine); any function not bit-exact with node and why; anything the coordinating agent must do at the merge (builtins.ts lines, extern macros added, image objects); open questions.

**Assistant interpretation:** port V8 12.4's fdlibm and Math builtins to rtq, add the `Math` row to the built-in table
with minimal edits to shared files, and prove bit-exactness against node 22.23.5 through a recorded fixture on every
engine; keep a diary.

**Inferred user intent:** compiled programs that use `Math` print what node 22.23.5 prints, on every engine and both
hosts, so that the corpus and the package ladder can rely on it.

### What I did
- Read `AGENTS.md`, design-doc/01 §4, §5.7, §5.8, §7; CTK-JS-003's `log/03-diary-numbers.md` (Steps 1–3);
  `src/builtins.ts`, `src/rtq/{syntax,check,externs,sources}.ts`, `runtime/{base,builtins,generic,conversions}.rtq`,
  `test/{image-harness,conversions.test,rtq-harness,rng}.ts`, `src/image.ts` (registerImageObject), `src/native.ts`.
- The V8 sources: neither `_third_party/v8-12.4.254.21` nor `~/.cache/ctk-js/v8-12.4.254.21` has `src/base` or
  `src/builtins` (the cache holds the parser and bytecode files only), so I fetched node v22.23.5's copies into the
  scratchpad (not committed): `deps/v8/src/base/ieee754.{cc,h}`, `src/builtins/math.tq`,
  `src/numbers/math-random.{cc,h}`, `src/base/utils/random-number-generator.{h,cc}`, `src/codegen/external-reference.cc`,
  and node's `tools/v8_gypfiles/{features.gypi,v8.gyp}`.
- Which code node 22.23.5 runs:
  - `ieee754.h` has `libm_sin`/`fdlibm_sin` only under `V8_USE_LIBM_TRIG_FUNCTIONS`; node's gyp files never define it
    (`grep -i libm_trig features.gypi v8.gyp` finds nothing), so `external-reference.cc` binds sin and cos to
    `base::ieee754::sin/cos`, fdlibm's, like every other function.
  - `math.tq`: `MathHypot` stores the absolute values in a zeroed FixedDoubleArray (a NaN argument leaves 0 in its
    slot), returns Infinity, then NaN, then 0 before Kahan summation of `(abs / max)^2`, and `sqrt(sum) * max`.
    `MathMax/Min` start at ∓Infinity and fold `Float64Max/Min` over ToNumber of each argument. `MathSign` returns the
    number itself for ±0 and NaN. `MathFround` is a float32 conversion and back. `MathRandom` hands out a cache of 64
    doubles from its end and refills it with `MathRandom::RefillCache`.
  - `math-random.cc`: the state starts at (0, 0); the first refill seeds it with `MurmurHash3(seed)` and
    `MurmurHash3(~seed)`, where `seed` is `--random-seed` when given. So V8's sequence is reproducible:
    ```
    $ node22 --random-seed=42 -p '[Math.random(),Math.random(),Math.random()].join(" ")'
    0.7939112874678715 0.5254990606499601 0.3518347850388237
    ```
    (twice, the same), and a BigInt model of MurmurHash3, XorShift128 and the reversed cache
    (`scratchpad/rand.mjs 42`) printed the same three numbers. The port uses seed 42, so it is node 22.23.5 run with
    `--random-seed=42`.
- `apps/js/runtime/math.rtq` (new):
  - `KernelRemPio2(e0, nx): int32` (`__kernel_rem_pio2` with prec 2, as V8 calls it), `RemPio2(x): int32`
    (`__ieee754_rem_pio2`), macros `KernelCos`, `KernelSin`, builtin `KernelTan`; `Float64Sin`, `Float64Cos`,
    `Float64Tan`, `Float64Asin`, `Float64Acos`, `Float64Atan`, `Float64Atan2`, `Float64Exp`, `Float64Expm1`,
    `Float64Log`, `Float64Log1p`, `Float64Log2` (with the macro `KLog1p`), `Float64Log10`, `Float64Cbrt`,
    `Float64Cosh`, `Float64Sinh`, `Float64Tanh`, and `Float64Acosh`, `Float64Asinh`, `Float64Atanh` (see "Why").
    The C's words through CTK-JS-003's macros (`HighWord`, `LowWord`, `FromWords`, `SetLowWord`, `SetHighWord`,
    `Scalbn`, `Float64NaN` in conversions.rtq); hexadecimal int32 constants as hexadecimal literals where they fit in
    an int32 (easier to compare with the C), else decimal (0xBFD2BEC4 is -1076707644, 0x80000000 -2147483648); C's
    double-to-int conversions as `CInt` (`i32.trunc_sat_f64_s`: every use is in range).
  - The arrays of the argument reduction (`y[2]`, `tx[3]`, `f[20]`, `fq[20]`, `q[20]`, `iq[20]`) live in one image
    ByteArray, `MathScratch` (rtq has no local arrays; nothing that uses it reenters), read and written through new
    externs; `y[0]`, `y[1]` are `RemPio2`'s second and third results.
  - `Float64Round` (V8's CSA `Float64Round`: the ceiling, less one when it is more than 0.5 above x), `Float64Sign`.
  - `MathRandomRefill(): int32` and `MathRandom`: state, index and cache in the image ByteArray `MathRandomState`.
  - The JavaScript functions, each `Math<Name>` with the uniform signature: ToNumber (`ToFloat64`) of each argument in
    order, the double operation, `Float64ToNumber`; `MathClz32` and `MathImul` on `ToInt32`; `MathHypot` V8's algorithm
    with the absolute values in a ByteArray of 8 × argc bytes; `MathMax`/`MathMin` with `f64.max`/`f64.min` (Wasm's
    semantics are JavaScript's: NaN wins, -0 < +0); `MathPow` on CTK-JS-003's `Float64Pow`.
- `apps/js/src/rtq/externs.ts`: appended bindings `ByteArrayFloat64`, `StoreByteArrayFloat64`, `ByteArrayInt32`,
  `StoreByteArrayInt32`, `StoreByteArrayUint64` (element loads and stores of 8 and 4 bytes), `Float64Abs`,
  `Float64Ceil`, `Float64Trunc`, `Float64Min`, `Float64Max`, `Float64RoundToFloat32` (`f64.promote_f32 ∘
  f32.demote_f64`), `TruncateFloat64ToInt32Saturated`, `CountLeadingZeros32`; and five names in `IMAGE_OBJECTS`:
  `TwoOverPi`, `NPio2HighWords`, `PiOver2Chunks`, `MathScratch`, `MathRandomState`.
- `apps/js/src/mathtables.ts` (new): the tables `two_over_pi[66]`, `npio2_hw[32]` (int32s) and `PIo2[8]` (as the bits
  in ieee754.cc's comments), the two buffers; imported from `src/index.ts` (one appended line) after `builtins.ts`. A
  scratch check read the three arrays out of the fetched `ieee754.cc` and compared:
  ```
  two_over_pi 66 true
  npio2_hw 32 true
  PIo2 8 true
  ```
- `apps/js/src/math.ts` (new): `MATH_OBJECT` (functions `ATTR.dontEnum`, constants `readOnly | dontEnum | dontDelete`,
  in node 22.23.5's property order with its lengths) and `MATH_FUNCTIONS`. `src/builtins.ts`: three lines (the import,
  `MATH_OBJECT` at the end of `BUILTIN_OBJECTS`, `Math` on the global object).
- `npm run js -- rtq check`:
  ```
  ok: base.rtq, builtins.rtq, conversions.rtq, generic.rtq, js.rtq, math.rtq, number.rtq, objects.rtq, strings.rtq, strmethods.rtq, values.rtq: 23 classes, 233 builtins, 120 macros, 93 extern macros
  ```

### Why
- `acosh`, `asinh`, `atanh`: not in the design's list, but node 22.23.5's `Math` has them, they are a few lines each on
  top of `log` and `log1p`, and a `Math` without them would fail where node computes. I added them (the same tests
  cover them).
- The random state in the image rather than in the native context: compiled programs have one context, and an image
  object is what CTK-JS-003 used for mutable runtime buffers (`DecimalScratch`).
- `mathtables.ts` apart from `math.ts`: `builtins.ts` registers an image object for every name in `IMAGE_OBJECTS`
  when it loads (its `installBuiltins` provider); a later `registerImageObject` replaces it. `math.ts` is imported by
  `builtins.ts`, so its registrations would run first and be replaced; `mathtables.ts` is imported by `index.ts` after
  `builtins.ts`, as `numtables.ts` is.

### What worked
- The rtq checker accepted the whole file on the first `rtq check`.

### What didn't work
- Nothing in this step.

### What I learned
- node 22.23.5 runs fdlibm for every Math function (no glibc trig), so one port serves every tier: the TurboFan
  reducers and the builtins call the same `base::ieee754` functions.
- `--random-seed` makes V8's `Math.random` reproducible, so even `random` can be bit-exact with node.

### What was tricky to build
- Three results from `__ieee754_rem_pio2` (n, y[0], y[1]): n is the builtin's result, the two doubles go through the
  scratch ByteArray, which `__kernel_rem_pio2` also uses for its arrays.
- C's mixed signed/unsigned expressions: `(lx | -lx) >> 31` on a uint32 is `>>> 31`; `(k & 0x80000000) >> 31` in
  log10 is `k >>> 31`; `ix | (unsigned)` compares unsigned, which equals the signed comparison since ix ≥ 0.

### What warrants a second pair of eyes
- `MathScratch` and `MathRandomState` are mutable image state: fine while compiled code is single-threaded and the
  collector does not move image objects (as CTK-JS-003's `DecimalScratch`).

### What should be done in the future
- `Math[Symbol.toStringTag]` when symbols exist.

### Code review instructions
- `apps/js/runtime/math.rtq` beside V8 12.4's `src/base/ieee754.cc` (node v22.23.5's `deps/v8`), `math.tq`,
  `math-random.cc`.

### Technical details
- The scratch layout (doubles): 0–1 y, 2–4 tx, 8–27 f, 28–47 fq, 48–67 q; iq as int32s from int32 index 136; 640
  bytes. `MathRandomState`: uint64s 0–1 the state, int32 4 the index, doubles 3–66 the cache.

## Step 2: Against node 22.23.5, the fixture, the tests

I wrote the shared inputs and probes (`test/math-probes.ts`), the ticket script that runs node 22.23.5 and the port
side by side (`scripts/02-math-against-node22.ts`), and the suite (`test/math.test.ts`). The port agreed with node
22.23.5 on every explicit case, on 10^5 generated doubles per function and on Math.random's sequence at the first
run. The harness needed three fixes (below). Commits 7b60d49 (the runtime) and c8447ec (the tests).

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** items 3 and 4 of the brief.
**Inferred user intent:** a fixture small enough to commit, from which every engine is checked bit for bit, and a
suite fast enough for both modes.
**Commit (code):** 7b60d49 — "apps/js: Math for compiled code — V8 12.4's ieee754.cc ported to rtq
(runtime/math.rtq)"; c8447ec — "apps/js: Math's tests, bit for bit against node 22.23.5 (test/math.test.ts and its
fixture)"

### What I did
- `test/math-probes.ts`:
  - The explicit inputs: `GRID` (≈150 doubles: ±0, ±1, ±∞, NaN, subnormals, the extremes, multiples of π, π/4 and its
    successor, 3π/4, 2^19·π/2, 2^20·π/2, n·π/2 near npio2_hw's end, 1e22, 2^66, the small-argument thresholds 2^-27,
    2^-28, 2^-29, 2^-54, 2^-57 and their predecessors, atan's 0.4375/0.6875/1.1875/2.4375, kernel_tan's 0.6744,
    kernel_cos's 0.3 and 0.78125, asin's 0.975, log1p's ±0.2929, exp's 0.5 ln2/1.5 ln2/56 ln2, the overflow and
    underflow thresholds of exp, sinh and cosh, rounding ties, float32 boundaries) for every one-argument function;
    every pair of 24 values (`PAIRS`) for atan2, pow, max, min, hypot; int32 boundaries for clz32 and imul;
    max/min/hypot with no argument and with one: 7801 cases.
  - `HASHED`: the 29 functions with a double operation (`Float64Sin` …, the externs for abs/ceil/floor/trunc/sqrt/
    fround, `Float64Round`, `Float64Sign`, `Float64Pow`, `Float64Atan2`), each with the exponent range of its
    generated inputs (e.g. sin/cos/tan 2^-30…2^70, so the medium and the large reductions both run; log 2^-1022…2^1023
    positive; exp/expm1/sinh/cosh/tanh 2^-30…2^10; asin/acos/atanh 2^-40…2^-1); one input in four is any bit pattern.
  - The generator: splitmix64's output function on a counter (number k of seed s is mix(s + (k + 1)γ)), so rtq and
    TypeScript compute input i directly; the hash: `h = (h ^ bits) × FNV prime; h ^= h >> 32`, NaNs canonical.
  - Probes (rtq source, compiled with the runtime): `ProbeMathCall(which, argc, x, y)` (LoadGlobal "Math",
    GetProperty, Call0/1/2, ToFloat64 of the result: the path compiled code takes), `ProbeMathCore(which, x, y)`,
    `ProbeMathHash(which, count, seed, ranges…): uint64`.
  - `mathModule()`: image-harness.ts's `imageModule` plus a root stack after the image (see below).
- `scripts/02-math-against-node22.ts [count] [--fixture]`: generates the inputs, runs node 22.23.5
  (`--random-seed=42`; every case through `Reflect.apply(Math[name], …)` and through a function TurboFan optimized after
  10^5 warm-up calls; the random values first), runs the port on WebAssembly, compares, and on a hash difference names
  the first differing inputs.
  ```
  $ node --conditions=ctk-source scripts/02-math-against-node22.ts 100000
  node v22.23.5: 7801 explicit cases, 29 × 100000 generated inputs; the builtin and optimized code disagree on 0
  explicit: 0 of 7801 differ
  generated: 0 of 29 functions differ on 100000 inputs each
  random: 0 of 256 differ from node 22 --random-seed=42
  ```
  `--fixture` wrote `apps/js/test/math-node22.ts` (89 KB: base64 of the explicit results per function, hashes at 100,
  1000 and 100000 inputs, the 256 random values).
- That the comparison can fail: I changed `S5` of `KernelSin` from -2.5e-08 to -2.5e-07 and `P5` of `Float64Exp`
  likewise, ran the script with 20000 inputs, and restored the file:
  ```
  explicit: 183 of 7801 differ
  generated: 5 of 29 functions differ on 20000 inputs each
  DIFF cos(1): port 0.5403023053956892, node 22 0.5403023058681398
  ```
  (A first try that changed only the last digits of `S6` and `Lg7` found no difference on 20000 inputs: too small a
  change to move any rounding there.) The same `S5` change made all four groups of `math.test.ts` fail (Wasm explicit
  `79 of 7801 differ`, the hashes, the interpreter's sample, native).
- The host node (v24.18.0) against the fixture, in a scratch script: it differs only in `pow` (8 explicit cases, e.g.
  `pow(0.5, -2.5)`: 5.656854249492381, node 22.23.5 5.65685424949238; and the pow hash), so the fixture is needed.
- `test/math.test.ts`: the Math object's row against node 22.23.5's `Object.getOwnPropertyNames(Math)` with lengths
  and constants, and its attributes; WebAssembly: the 7801 explicit cases through `ProbeMathCall`, the 29 hashes of
  10^5 inputs, Math.random's 256 values in two fresh instances (and in [0, 1), all distinct); mid's interpreter: every
  fourth explicit case of the hashed functions (every eighth under TK_CHECKS) through `ProbeMathCore`, and the hashes
  of the first 100 inputs; native code: everything Wasm runs, in one host session (an i64 result crosses as hex).
- A whole program, `test/math-program.js` (every function through `Math` on 20 values including '2', null, undefined,
  true; atan2/pow/imul/hypot/max/min with 0 to 7 arguments; the constants; lengths and a name; Math.random in [0, 1);
  objects whose valueOf logs, passed to max, hypot, atan2), captured under node 22.23.5 by
  `scripts/03-capture-math-program.ts` into `math-program.listing` and `.stdout` (in test/, not corpus/, so that the
  corpus-wide tests do not take it up before the coordinating agent does). Before the test, by hand:
  ```
  $ npm run js -- run …/mathprog.js --whole --engine {wasm,mid,native} --check
  same output as node      (each engine)
  ```
- `node --conditions=ctk-source --test test/math.test.ts`: 8 tests, 8 pass, with and without `TK_CHECKS=1`;
  `npm run check` (tsc) clean.

### Why
- Hashes computed inside the engine: 10^5 inputs × 29 functions on native code would otherwise be 2.9 million host
  calls; a probe that generates the inputs itself needs one call per function.
- `ProbeMathCall` goes through `LoadGlobal`, `GetProperty` and `Call1`, so the table row, the attributes, the function
  objects and the uniform signature are all exercised, not just the double operations.

### What worked
- Every comparison with node 22.23.5 at the first run of the script.

### What didn't work
- My first `GRID` had a C hexadecimal float, which TypeScript rejects:
  `SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Expected ',', got '<lexing error>'` at `0x1.921fb54442d18p+1`;
  replaced by `Math.PI * 1e10`.
- `ProbeMathCall` on Wasm trapped: `RuntimeError: unreachable` with `abort 4` (root stack overflow). image-harness.ts's
  module has no root stack (`memory.rootStack` unset: base and limit 0), and `Call1` puts its arguments there. Fixed in
  my own `mathModule()` (a 64 KiB root stack after the image, as whole.ts lays it out) rather than in the shared
  harness.
- On mid's interpreter `ProbeMathCall` threw `Error: call_indirect is not part of the rtq prototype` (src/rtq/lib.ts
  `callIndirect`): the harness's interpreter context cannot call through the function table. The interpreter runs the
  double operations through `ProbeMathCore` instead; the whole-program test covers the JavaScript functions on mid's
  interpreter (runWhole's mid engine has the table).
- `npm run check`: `src/rtq/externs.ts(116,45): error TS2322: Type 'void' is not assignable to type 'AnyValue |
  undefined'` for the three store bindings (`rt.store` returns void); they now return `undefined` explicitly.
- The first whole-program run through the CLI overflowed the stack: `RangeError: Maximum call stack size exceeded at
  installBuiltins (src/builtins.ts:248)`, `Image.object` ↔ the provider at builtins.ts:296. The CLI imports
  `whole.ts`, not `index.ts`, so `mathtables.ts` (then imported from index.ts) never registered `TwoOverPi` and the
  others, and builtins.ts's provider for every IMAGE_OBJECTS name (`installBuiltins` then `image.object(name)`) called
  itself. Fixed by taking Math's names out of `IMAGE_OBJECTS` into their own list, `MATH_IMAGE_OBJECTS` (externs.ts
  binds both), and importing `mathtables.ts` from `math.ts`: no provider of builtins.ts competes, and every path that
  loads the built-in table loads the tables. The index.ts line went away.
- The second program run aborted: `ctk-js: abort: a feature this build does not support yet` — my program built an
  array literal (arrays are CTK-JS-004's object model, not there yet). The program now calls a function per row.

### What I learned
- image-harness.ts's modules have no root stack and its interpreter no `call_indirect`: tests that call JavaScript
  functions from rtq need a root stack, and on mid's interpreter a whole program.
- builtins.ts's loop over `IMAGE_OBJECTS` makes that list only for objects the built-in table makes; tables
  registered elsewhere must not be in it, or whoever loads second wins.

### What was tricky to build
- A generator that rtq and TypeScript compute identically without state crossing: a counter-based splitmix64 with a
  fixed stride of four numbers per input.

### What warrants a second pair of eyes
- The fixture depends on the order of `explicitCases()`: changing `GRID`, `PAIR_VALUES`, `INTS`, `HASHED` or the
  generator means regenerating it (`scripts/02-math-against-node22.ts 100000 --fixture`); math-probes.ts says so.

### What should be done in the future
- The coordinating agent may move `math-program.js` into corpus/ once the corpus-wide tests (the IGN interpreter's
  host runtime) know `Math`.

### Code review instructions
- `cd apps/js && node --conditions=ctk-source --test test/math.test.ts` (and with `TK_CHECKS=1`).
- `cd ttmp/…/CTK-JS-004…/ && node --conditions=ctk-source scripts/02-math-against-node22.ts 100000`.

### Technical details
- The native backends do not fuse: ctk-backend's AArch64 selection folds only integer multiply-adds (`madd` on `alu`
  `mul`), and there is no `fmadd` anywhere in packages/backend; float min/max are `fmin`/`fmax` (Wasm's semantics,
  a64/emit.ts). So compiled code computes the x86-64 answers on AArch64 too; the test's oracle is the fixture.

## Step 3: The suite in both modes, the README, the push

`npm test` in apps/js on the final tree (tsc, then every test file with TK_CHECKS off and on): both modes end
`ℹ tests 309`, `ℹ pass 309`, `ℹ fail 0`, exit 0. (An earlier run, started before the whole-program test and the
image-object fix, ended 308/308 in both modes.) apps/js/README.md names the new files in its components table
(d95b673). Pushed with `git push origin refs/heads/ctk-js-004/math:refs/heads/ctk-js-004/math`.

### What the coordinating agent needs at the merge
- `src/builtins.ts`: three lines — `import { MATH_OBJECT } from './math.ts';`, `{ key: 'Math', value: { object:
  'MathObject' }, attrs: DE }` on the global object, `MATH_OBJECT` at the end of `BUILTIN_OBJECTS`. If the rewritten
  table builds built-in objects as fast-mode objects, `MATH_OBJECT` is an ordinary `kind: 'object'` row (prototype
  `ObjectPrototype`).
- `src/rtq/externs.ts`: `MATH_IMAGE_OBJECTS` (five names, bound like `IMAGE_OBJECTS` but registered by
  `mathtables.ts`, which `math.ts` imports) and thirteen appended bindings (ByteArray element loads/stores, `Float64Abs`,
  `Float64Ceil`, `Float64Trunc`, `Float64Min`, `Float64Max`, `Float64RoundToFloat32`, `TruncateFloat64ToInt32Saturated`,
  `CountLeadingZeros32`). Keep Math's names out of `IMAGE_OBJECTS` as long as builtins.ts registers a provider for every
  name in it.
- math.rtq uses conversions.rtq's `HighWord`, `LowWord`, `FromWords`, `SetLowWord`, `SetHighWord`, `Scalbn`,
  `Float64NaN`, `Float64Sqrt`, `Float64Pow`, and generic.rtq's `ToFloat64`, `ToInt32`.
- `test/math-program.js` (with its listing and stdout) can move to corpus/ when the corpus-wide tests know `Math`.

### Commits
- 7b60d49 — the runtime and the table row; c8447ec — the tests, fixture and ticket scripts 02 and 03; d95b673 — the
  README; this diary.
