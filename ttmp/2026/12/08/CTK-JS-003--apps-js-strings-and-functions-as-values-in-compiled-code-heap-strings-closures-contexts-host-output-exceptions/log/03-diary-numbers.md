---
Title: 'Diary: numbers'
Ticket: CTK-JS-003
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
Summary: "The numbers helper's diary: NumberToString (Ryu), Float64Pow (V8 12.4's ieee754::pow), StringToNumber, parseFloat and parseInt as rtq builtins"
LastUpdated: 2026-12-08T22:10:52.062380512-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: numbers

The diary of the helper that builds CTK-JS-003's number conversions (design-doc/01 §5.4) on branch
`ctk-js-003/numbers`, in the worktree `compiler-toolkit-wt/js-041-num`. Steps are chronological.

## Step 1: The brief, the sources, and NumberToString by Ryu

I set up the worktree, read the contract and the rtq compiler, fetched the reference sources (Ryu, V8 12.4's
conversions and ieee754 code, Go's strconv from the local Go installation), generated the four tables with BigInt,
checked them against their published sources, and wrote `NumberToString` as a port of Ryu's d2s.c. It passed against
`String(x)` on mid's interpreter, WebAssembly and native code on the first run, and is commit 2d9c261.

### Prompt Context

**User prompt (verbatim):** the brief of the building agent (CTK-JS-003's main agent), quoted in full:

> You are a helper of the agent building ticket CTK-JS-003 (formerly CTK-041) of the compiler-toolkit repository: compiled JavaScript in apps/js. You build one well-separated part: the conversions between numbers and strings, and V8's `pow`, as builtins of the runtime language rtq. Work alone, carefully, and keep a diary.
>
> ## Where
> - Create your own worktree from my branch's head: `git -C /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-041 worktree add /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-041-num -b ctk-js-003/numbers ctk-js-003/strings-functions`, then `npm install` at its root. Work only there. Commit on branch `ctk-js-003/numbers` (no push needed: I merge it locally from the shared repository; do push if you like with an explicit refspec `git push origin refs/heads/ctk-js-003/numbers:refs/heads/ctk-js-003/numbers`). Do not touch other worktrees.
> - Ticket directory: ttmp/2026/12/08/CTK-JS-003--apps-js-strings-and-functions-as-values-in-compiled-code-heap-strings-closures-contexts-host-output-exceptions/ . Read its design-doc/01 §5.4 (your contract: NumberToString by Ryu with ECMAScript's layout; StringToNumber with Clinger's fast path, Eisel-Lemire, then Go strconv's decimal-shift fallback; parseFloat, parseInt; tables generated at build time with BigInt and placed in the image as ByteArrays) and §5.2 (the string representation). Keep your own diary in that ticket: `log/03-diary-numbers.md` (docmgr frontmatter like log/02-diary.md; use the `diary` skill's investigation format: what you did, what worked, what failed with the exact command and error, what was tricky, commits). Never invent output.
>
> ## Rules (AGENTS.md at the repo root binds you; read it)
> - No timing measurements at all (the user: "we don't care about timing for any of this work").
> - Erasable TypeScript; apps/js's tests must pass in both modes (`npm test` in apps/js runs tsc, then the tests with TK_CHECKS off and on). Keep the run time of the tests you add reasonable on shared hosts: a few thousand random cases in the suite; the design's 10^6-case random check goes into a numbered ticket script (`scripts/NN-….ts`, documented in the diary), run once.
> - Do not run the gate (`npm run gate`); I run it for the whole branch.
> - Correct output, never byte-identical output.
>
> ## What exists (read these first)
> - rtq, the runtime language (Torque-like): apps/js/src/rtq/{syntax,check,lower,types,externs,lib}.ts; runtime/*.rtq. Phase 3 was just added: classes with instance types, indexed fields (`s.chars[i]`, uint8/uint16 elements load as int32), `new C{f: v, …}`, field/element stores (`o.f = v;`), string constants ("…" become internalized strings of the program's image), `UnsafeCast<T>(x)`, `Cast<T>(x) otherwise L`, `Is<T>(x)`, `try … catch (e: Object)`, the inferred `throws` effect. Examples: test/rtq-classes.test.ts, runtime/strings.rtq, runtime/objects.rtq, runtime/generic.rtq (Float64Mod: bit-level float code with uint64). Macros are inlined and cannot recurse; builtins can. Machine types: int32, uint32, int64, uint64, float64, bool; no implicit conversions (externs like ChangeUint32ToUint64, Signed/Unsigned, Float64ToBits, BitsToFloat64, ChangeInt32ToFloat64 convert; add bindings in src/rtq/externs.ts EXTERN_MACROS when you need new machine conversions, e.g. a 64-bit truncation or i64→f64 conversions: mid has the Wasm numeric ops). There is no 128-bit multiply: write `UMulHigh64` as an rtq macro of four 32×32→64 products.
> - Strings (runtime/strings.rtq, mine): classes SeqOneByteString / SeqTwoByteString (chars), cons strings; `Flatten(s): String` gives a sequential string; `SeqCharAt(s, i)` reads a code unit of a sequential string; `AllocateSeqOneByteString(n)` makes one (write `.chars[i]`); `StringAdd`, `SubString`. A string is one-byte iff every code unit ≤ 0xFF.
> - The image (src/image.ts): `registerImageObject(name, image => tagged)` makes a named object on demand (e.g. `image.byteArray(bytes)`); rtq reaches it through an extern macro of the same name: add the name to `IMAGE_OBJECTS` in src/rtq/externs.ts and declare `extern macro Name(): ByteArray;` in your rtq file. `ByteArray` has `bytes[length]: uint8` (base.rtq). Read wider values from bytes (little-endian) with a macro, or add an extern that loads an i64 at an element address if you prefer (src/rtq/lib.ts `Rt.element`, `Rt.load`).
> - Test harness: test/image-harness.ts (`imageModule(extraSources?)`, `onInterpreter`, `onWasm`, `place(run, h => h.string(s))`, `run.heap().readString(t)`, `run.call(name, args)` with BigInt for tagged i64 values); test/strings-builtins.test.ts is an example. HeapView (src/rtq/heap.ts) reads numbers (`read`, `value`) and strings. For native code, test/rtq-harness.ts has probes whose values cross as (kind, f64) pairs and a native engine; a number result checks directly; for a string result you may return a checksum (e.g. the code units' FNV hash and the length) from a probe. Wasm and mid's interpreter for every builtin, native for a sample, is enough.
> - The reference engine is node 22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`); the tests run on any node ≥ 22.18 (Number::toString, StringToNumber, parseInt, parseFloat are fully specified, so the host is a valid oracle; for `pow`, check your port against node 22.23.5 directly in a ticket script and record that in the diary).
>
> ## What to build, in this order (commit after each passes, so I can merge early)
> 1. `builtin NumberToString(x: Number): String` in a new file runtime/conversions.rtq: radix 10, ECMAScript Number::toString: a Smi by integer division; a HeapNumber: "NaN", "Infinity", "-Infinity", "0" for both zeros, otherwise Ryu's shortest correctly rounded digits (Ulf Adams, PLDI 2018) laid out by the specification's cases (k ≤ n ≤ 21; 0 < n ≤ 21; -6 < n ≤ 0; exponent form `d.ddde+n`/`e-n`). Ryu's tables generated in TypeScript with BigInt (a new src/ file, registered as image objects). I need this first: commit it as soon as it passes, and tell me nothing — I will look at the branch.
> 2. `builtin Float64Pow(x: float64, y: float64): float64`: exactly what node 22.23.5's `Math.pow`/`**` computes. V8 12.4 uses `base::ieee754::pow` (its port of fdlibm's e_pow.c, "legacy" pow) — confirm in V8's sources (v8/src/base/ieee754.cc, math.cc / src/numbers/math-random? search `Float64Pow`), port it, and check it against node 22.23.5 on special cases (the C99 table: NaN, ±0, ±Inf, negative bases with integer and non-integer exponents, y = 0.5, overflow, underflow, subnormals) and random pairs.
> 3. `builtin StringToNumber(s: String): Number` (ECMAScript StringToNumber: StrWhiteSpaceChar and LineTerminator trimmed — the full set: TAB, VT, FF, SP, NBSP U+00A0, ZWNBSP U+FEFF, Unicode Zs (U+1680, U+2000–U+200A, U+202F, U+205F, U+3000), LF, CR, U+2028, U+2029; empty → 0; `Infinity` with an optional sign; 0x/0o/0b integers (no sign); else StrDecimalLiteral; anything else NaN). The decimal-to-double conversion correctly rounded: Clinger's fast path, Eisel-Lemire (with its 128-bit table of powers of five, generated), then the exact decimal-shift fallback of Go's strconv (decimal.go/atof.go). Results as Numbers (Smi when integral in int32 and not -0, use the existing Float64ToNumber).
> 4. `builtin ParseFloat(s: String): Number` (the prefix grammar of parseFloat: leading whitespace, StrDecimalLiteral prefix, `Infinity`) and `builtin ParseInt(s: String, radix: int32): Number` (radix as after ToInt32: 0 means 10, or 16 with a 0x/0X prefix; 16 strips 0x; outside 2..36 gives NaN; digits up to the first invalid one; results past 2^53 must be what V8 gives: V8 computes them exactly for radix 10 by parsing the digit prefix as a decimal number, and for power-of-two radixes by exact rounding — check V8's NumberParseIntHelper / StringToIntHelper and match node).
>
> Tests: test/conversions.test.ts (grids of hand cases: subnormals, 5e-324, 2^53 ± 1, 1.7976931348623157e308, 1e21, 1e-7, 123e-20, 0.1+0.2, -0, the Eisel-Lemire paper's halfway cases, long digit strings; then seeded random doubles from random bit patterns, to string and back) on mid's interpreter (a sample) and Wasm (more), native for a sample. Compare with the host's `String(x)`, `Number(s)`, `parseFloat`, `parseInt`, and for pow with values recorded from node 22.23.5 if the host's node differs.
>
> ## Coordination with me
> - I am editing, in parallel: src/{lower,speculate,tjs,builtins,image,whole,index}.ts, runtime/{strings,objects,builtins,generic}.rtq, src/rtq/{lib,lower,check}.ts. Do not edit them, except: append bindings to EXTERN_MACROS and names to IMAGE_OBJECTS in src/rtq/externs.ts, append export lines at the end of src/index.ts, and if the rtq compiler has a bug that blocks you, fix it minimally in src/rtq/* and say so in your diary and final report (I will merge). Put your TypeScript in new files (e.g. src/numtables.ts) and import it for its side effects from src/index.ts (one appended line) so the image providers are registered.
> - If something in the string or image interface is missing, add a macro in your own rtq file rather than changing mine.
> - When done, report: the builtins and their exact signatures, the files, the test counts (both modes), what was checked against node 22.23.5 and how, the commits, open questions. Keep the report concise.

**Assistant interpretation:** build four groups of rtq builtins in a new runtime file with generated tables, test them
against the host (and pow against node 22.23.5), commit after each, keep this diary.

**Inferred user intent:** compiled JavaScript needs exact number/string conversions in its runtime; the lead wants them
in a mergeable branch without touching the files he is editing.

**Commit (code):** 2d9c261 — "apps/js: NumberToString by Ryu (runtime/conversions.rtq), its tables generated with
BigInt as image ByteArrays"

### What I did
- `git worktree add …/js-041-num -b ctk-js-003/numbers ctk-js-003/strings-functions` (HEAD 919122b), `npm install`.
- Read design-doc/01 §5.2 and §5.4, `src/rtq/{syntax,types,check,externs}.ts` (operators: `>>` on uint64 is
  `shr_u`, on int32 `shr_s`; `>>>` always unsigned; a literal takes the type of the other operand; `&` binds looser
  than `==`, as in C), `runtime/{base,number,strings,generic}.rtq`, `src/image.ts`, the test harnesses.
- Fetched the references into the scratchpad (not committed): `ulfjack/ryu` master `d2s.c`, `d2s_intrinsics.h`,
  `common.h`, `d2s_full_table.h`; node v22.23.5's `deps/v8/src/base/ieee754.{h,cc}`,
  `deps/v8/src/codegen/external-reference.cc`, `deps/v8/src/builtins/math.tq`, `deps/v8/src/numbers/conversions.cc`.
  Go's strconv is the local go1.25.5's (`/usr/local/go/src/strconv`).
- `apps/js/src/numtables.ts`: Ryu's `DOUBLE_POW5_INV_SPLIT` (342) and `DOUBLE_POW5_SPLIT` (326), Go's
  `detailedPowersOfTen` (696, 10^-348 to 10^347) and `leftcheats` (61), generated with BigInt and registered as image
  objects `RyuPow5InvSplit`, `RyuPow5Split`, `EiselLemirePow10`, `DecimalLeftCheats` (ByteArrays of little-endian
  uint64 pairs, low half first). `src/index.ts`: one appended side-effect import.
- Ticket script `scripts/01-check-number-tables.ts` compares the generated tables with the published ones:
  ```
  $ node --conditions=ctk-source scripts/01-check-number-tables.ts <scratchpad>/ref $(go env GOROOT)/src/strconv
  Ryu DOUBLE_POW5_INV_SPLIT: 342 entries, all equal
  Ryu DOUBLE_POW5_SPLIT: 326 entries, all equal
  Go detailedPowersOfTen: 696 entries, all equal
  Go leftcheats: 61 entries, all equal
  ```
- `src/rtq/externs.ts`: appended the four names to `IMAGE_OBJECTS` and bindings `ByteArrayUint64(ByteArray, int32):
  uint64` (an i64 load at element i, 8 bytes each), `ChangeUint64ToFloat64`, `ChangeInt64ToFloat64`,
  `CountLeadingZeros64` (i64.clz wrapped to i32), `Float64Sqrt`; one import line (`fieldOffset` from classes.ts).
- `apps/js/runtime/conversions.rtq`: `UMulHigh64` (four 32×32→64 products), Ryu's helpers, `RyuShortest` (d2d and
  d2d_small_int), `Int32ToString(int32): String`, `Float64ToString(float64): String`, `NumberToString(Number): String`.
- `apps/js/test/conversions.test.ts`: a hand grid (layout boundaries 1e21, 1e-6/1e-7, subnormals, extremes, 2^53±,
  …) and seeded random doubles of four kinds (bit patterns, integers, short decimals, powers of ten and neighbours):
  300 on mid's interpreter, 4000 on Wasm, 1000 on native code through an rtq probe (`ProbeFloat64ToString`, an FNV-1a
  hash of the code units and the length, passed to `imageModule` as an extra source).

### Why
- One builtin per number kind: `Int32ToString` for Smis (and later for parseInt-like callers), `Float64ToString` for
  doubles, so compiled code that knows the representation can call either.
- `ByteArrayUint64` instead of eight byte loads per table word: the brief allowed either; a load at an element address is
  one op.

### What worked
- `Float64ToString` matched `String(x)` on every case and engine on its first run.

### What didn't work
- First compile: `TkError: verify-ssa: Float64ToString: 2 problems / jump (jump) in RyuShortest_return11 uses %1015,
  which does not dominate it`. `RyuShortest` was a `void` macro that always leaves through its label `Done`; the
  lowering (`inline` in src/rtq/lower.ts) binds the macro's return label even when nothing jumps to it, and the caller's
  code after the call then read variables in a block with no predecessors. Declaring the macro's result `never` makes
  the lowering end the block after the call (the `never` case of the expression statement), and it verified. Not a
  change to the compiler; worth knowing for anyone who writes a macro that only exits through labels.
- A first run of my scratch script passed doubles to mid's interpreter as JavaScript numbers: `TypeError: Cannot
  convert 1 to a BigInt` (numeric.ts `f64`): the interpreter takes and returns an f64 as its bits (a BigInt). The
  tests convert (`Conv.f64`, `Conv.toF64`).
- `npm test`'s two modes (run as `node --conditions=ctk-source --test test/*.test.ts`, with and without TK_CHECKS):
  236 pass, 6 fail in each, all six the native tests of generic-builtins, rtq-builtins and rtq-compiler with
  `AssertionError [ERR_ASSERTION]: the host did not load the module: error module ABI version 3, runtime 4`. Their
  native runtime directory, `/tmp/ctk-js-rtq-native`, is shared by every checkout, and another checkout rebuilt
  `libctkwasm.so` there at 22:04 with ABI 4, which this branch's modules (ABI 3) do not match. Not caused by this
  work; my own native test builds in a directory named by a hash of its checkout's path, so it cannot collide.

### What I learned
- rtq's `>>` follows the operand type (unsigned for uint64), and a literal operand takes the other operand's type, so
  Ryu's 64-bit code reads almost as in C.
- mid's interpreter wants f64 values as bit patterns; Wasm takes numbers.

### What was tricky to build
- Ryu's two outputs (digits and exponent) from a macro: rtq has no tuples, so `RyuShortest` passes them to a label
  `Done(uint64, int32)` and has result `never` (see above).
- `Int32ToString(-2^31)`: the magnitude is `0 - value` zero-extended to uint64 (2147483648), not a negated int32.

### What warrants a second pair of eyes
- I declared `TruncateInt64ToInt32` and `ChangeInt32ToInt64` (bound in externs.ts, declared nowhere) in
  conversions.rtq. If the lead declares them in his files too, the checker says "declared twice": keep one.
- The native-test failures above are environmental; the lead's harness may want a per-checkout directory too.

### What should be done in the future
- N/A for this step.

### Code review instructions
- `apps/js/runtime/conversions.rtq` against `ryu/d2s.c` `d2d` and `to_chars`; `apps/js/src/numtables.ts`.
- `cd apps/js && node --conditions=ctk-source --test test/conversions.test.ts`.

### Technical details
- Layout: with digits d₁…d_k and n = exponent + k: k ≤ n ≤ 21 digits then n − k zeros; 0 < n ≤ 21 a point after n
  digits; −6 < n ≤ 0 `0.`, −n zeros, the digits; else d₁[.d₂…d_k]e±(n − 1). Trailing zeros of Ryu's output are moved
  into the exponent first (Ryu's small-integer path leaves them; the specification wants k minimal).

## Step 2: Float64Pow, V8 12.4's pow

I confirmed what node 22.23.5's `Math.pow` runs, ported it, and compared the port with node 22.23.5 itself bit for
bit on 201,140 pairs: no difference. The suite checks 1,940 recorded pairs, since the host node (v24.18.0 here)
computes 59 of them differently. Commit a8135a5.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** item 2 of the brief.
**Inferred user intent:** compiled code's `**` must give node 22.23.5's results exactly, including its inaccuracies.
**Commit (code):** a8135a5 — "apps/js: Float64Pow, a port of V8 12.4's base::ieee754::pow (node 22.23.5's Math.pow
and **)"

### What I did
- Confirmed the path in node v22.23.5's V8 (12.4.254.21-node.57): `math.tq` `MathPowImpl` calls `Float64Pow`, and
  `external-reference.cc` line 986 binds `ieee754_pow_function` to `base::ieee754::pow`; `ieee754.h` declares a
  single `pow` (no libm variant in this version). `ieee754.cc` line 2645 is the port of fdlibm's e_pow.c.
- Ported it to `builtin Float64Pow(x: float64, y: float64): float64` with the C's int32 words (`HighWord`,
  `LowWord`, `SetLowWord`, `SetHighWord`), hexadecimal constants as decimal int32 literals (0xc090cc00 is
  -1064252416), `base::Divide` as plain division, `sqrt` as `Float64Sqrt`, and the libm `scalbn` of the subnormal
  result as musl's correctly rounded `scalbn`.
- Ticket script `scripts/02-pow-against-node22.ts [count] [--fixture]`: the special-value grid (30 x × 38 y: ±0,
  ±1, ±Infinity, NaN, ±0.5, subnormals, extremes, 1 ± ulp, integers odd and even, 2^31, 2^53, 2^64, 0.5, 1/3, …) and
  seeded random pairs of eight kinds (moderate, any bits, integers, x near 1 with huge y, results near the subnormal
  range, near overflow, negative bases with integer exponents, wide exponent ranges). node 22.23.5 computes each pair
  in a cold function and in a hot one after 200,000 warm-up calls; the port runs on Wasm.
  ```
  $ node --conditions=ctk-source scripts/02-pow-against-node22.ts 200000
  node v22.23.5: 201140 results, cold and hot disagree on 0
  201140 pairs (1140 grid, 200000 random, seed 20261208): 0 differ from node v22.23.5
  ```
- `--fixture` wrote `apps/js/test/pow-node22.ts` (the grid and the first 800 random pairs, as bit patterns); the
  suite checks the port against it on the interpreter (every 7th), Wasm (all) and native code (all).

### Why
- The host node is not the oracle for pow: `Math.pow(10, -5)` is `0.000009999999999999999` on node 22.23.5 (and in
  the port) and `0.00001` on node v24.18.0; on the 1,940 recorded pairs the host differs from node 22.23.5 on 59.

### What worked
- The port agreed with node 22.23.5 on every pair at its first run.

### What didn't work
- My first smoke test compared with the host node and reported `10 -5 0.000009999999999999999 0.00001 DIFF`; running
  node 22.23.5 (`Math.pow(x, y)` on values read from an array, cold and after warm-up) printed
  `0.000009999999999999999`: the port was right and the host is a different V8.

### What I learned
- V8 12.4's TurboFan and its builtins agree on pow (cold and hot gave the same bits on every pair), so one port serves
  every tier.

### What was tricky to build
- C's mixed unsigned/int arithmetic: `j = ly >> (52 - k)` with `ly` unsigned is a logical shift (`>>>` on int32);
  comparisons such as `(j << (52 - k)) == static_cast<int>(ly)` compare the int32 bits.
- `scalbn` is libm's in V8 (not defined in ieee754.cc); musl's version multiplies so that only the last product is
  inexact, which is the correctly rounded result libm gives.

### What warrants a second pair of eyes
- The fixture is 125 KB of hex; it could be smaller, but it is generated and plain.

### What should be done in the future
- When the reference engine moves past V8 12.4, pow moves to libm's (V8 13's results differ): regenerate the fixture
  with the script and port the new pow.

### Code review instructions
- `Float64Pow` in `apps/js/runtime/conversions.rtq` beside `ieee754.cc` lines 2645–2908.
- `cd ttmp/…/CTK-JS-003…/ && node --conditions=ctk-source scripts/02-pow-against-node22.ts 200000`.

### Technical details
- The C99 special cases are fdlibm's own (`(±1) ** ±Infinity` is NaN, as ECMAScript wants; `x ** NaN` NaN; `NaN ** 0`
  1).

## Step 3: StringToNumber, ParseFloat and ParseInt

I wrote the strings-to-numbers half: one decimal parser (`ParseDecimal`) shared by `StringToNumber`, `ParseFloat`
and parseInt's radix 10, V8's exact power-of-two-radix parser, Eisel-Lemire, and Go's decimal fallback. The host's
`Number`, `parseFloat` and `parseInt` found two real bugs (one Go's, one mine in reading V8) and two test-harness
limits; after the fixes the suite passes in both modes and the 10^6-case script finds no difference. Items 3 and 4 of
the brief were ready together, so they are one commit, 02ba259.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** items 3 and 4 of the brief.
**Inferred user intent:** exact string-to-number conversion in compiled code, including V8's implementation-defined
parseInt results.
**Commit (code):** 02ba259 — "apps/js: StringToNumber, ParseFloat and ParseInt (runtime/conversions.rtq)"

### What I did
- `runtime/conversions.rtq`, new builtins:
  - `StringToNumber(s: String): Number` (Float64ToNumber of `StringToFloat64(s: String): float64`): trims
    StrWhiteSpaceChar (`IsStrWhiteSpace`: TAB, LF, VT, FF, CR, SP, U+00A0, U+1680, U+2000–U+200A, U+2028, U+2029,
    U+202F, U+205F, U+3000, U+FEFF), empty → 0, `0x`/`0o`/`0b` (either case, no sign) to `ParsePowerOfTwoRadix`, else
    `ParseDecimal(s, from, end, whole: true)`.
  - `ParseFloat(s: String): Number`: leading whitespace, then `ParseDecimal(…, whole: false)` (longest prefix).
  - `ParseInt(s: String, radix: int32): Number`: V8's `StringToIntHelper::DetectRadixInternal` and
    `NumberParseIntHelper`: radix 10 through `ParseDecimal` on the digit run, 2/4/8/16/32 through
    `ParsePowerOfTwoRadix`, the others through `ParseIntGeneric` (V8's 32-bit parts, `result * multiplier + part` in
    doubles).
  - Helpers as builtins: `ParsePowerOfTwoRadix(s, from, end, log2, whole): float64` (V8's
    `InternalStringToIntDouble`), `ParseDecimal(s, from, end, whole): float64` (Go's `readFloat` grammar restricted to
    ECMAScript's, Clinger's fast path as `atof64exact`, then the macro `EiselLemire64`, then `DecimalToFloat64`),
    `DecimalToFloat64(s, from, to, exp, negative): float64` (Go's `decimal.set` and `floatBits`), `DecimalShift(d, p,
    k): uint64` (Go's `Shift`, `leftShift`, `rightShift` with the `DecimalLeftCheats` table). The decimal's digit
    count and point travel packed in a uint64, its `trunc` flag in byte 800 of the buffer.
- The fallback's 801-byte buffer is an image object, `DecimalScratch` (numtables.ts, IMAGE_OBJECTS), not an
  allocation: `DecimalToFloat64` calls nothing that uses it.
- `src/rtq/externs.ts`: one more binding, `TruncateUint64ToInt32` (see "What didn't work").
- Tests (test/conversions.test.ts): a hand grid (`STRINGS`: grammar edge cases, every whitespace character and some
  that are not whitespace (U+180E, U+200B, U+0085), radix prefixes including 54-bit binary ties, Infinity spellings,
  subnormal and overflow boundaries, 2^53 ± 1, the exact halfway case after 1 and its neighbours, long digit runs),
  seeded random strings (`randomStrings`: each double's toExponential/toFixed/toPrecision, exact midpoints between
  neighbouring doubles from BigInt and their nudges up and down, digit runs up to 900 long, hex/octal/binary, signs,
  whitespace, junk), a hand parseInt grid (`PARSE_INTS`) and random parseInt cases (every kind of radix, prefixes,
  junk, up to 400 digits); random doubles to string and back. Interpreter: a sample; Wasm: all (3000 random of each);
  native code: 1000 random doubles to string and back through the probe `ProbeRoundTrip`.
- Ticket script `scripts/03-conversions-random-million.ts [doubles] [strings] [ints]` (design-doc/01 §5.4's large
  check, on Wasm, the allocation space reset before each case):
  ```
  $ node --conditions=ctk-source scripts/03-conversions-random-million.ts
  1. 1000000 random bit patterns (seed 1000001): Float64ToString and back
  2. 200000 random strings (seed 2000002): StringToNumber and ParseFloat against the host
  3. 100000 random parseInt cases (seed 3000003): 0 differ from the host v24.18.0, 0 from node 22.23.5
  0 failures
  exit 0
  ```

### Why
- One decimal parser for the three callers keeps the grammar in one place; `whole` is the only difference between
  StringToNumber (the literal must reach the trimmed end) and parseFloat (the longest prefix).
- Go's decimal has a fixed 800-digit buffer and no big integers, as the design asks; an image buffer avoids an
  allocation per slow conversion (and the test heap filled up without it, below).

### What worked
- Every hand case of the first smoke test matched `Number(s)` (Wasm), including 5e-324's rounding boundary, the
  overflow boundary, 0x with 20 digits and an exact 10^-400-scaled literal.

### What didn't work
- First compile: `TypeError: Cannot read properties of undefined (reading '1')` at `ir.ts:734` (`param` value's
  `type`), from `Lowering.call` (src/rtq/lower.ts:523), which checks an extern's result type by reading `.type` of the
  value the binding returns. `Low32(x)` was `TruncateInt64ToInt32(Signed(x))`, and `Signed` is an identity binding:
  for a builtin's parameter it returns the parameter itself, whose type mid reads from `fn.meta.params`, and
  `RuntimeModule.define` (src/rtq/lib.ts:143–146) sets `meta.params` only after the body is built. A compiler bug
  (any identity extern — Signed, Unsigned, Uint32, Int32 — applied directly to a builtin's parameter crashes the
  lowering); I did not fix it in lower.ts/lib.ts (the lead's files) but avoided it with a binding of my own,
  `TruncateUint64ToInt32` (`i32.wrap_i64`), and said so in the comment above `Low32`. Fix suggestion: set
  `fn.meta.params` before building the body, or have the check in `call` take the type from the checker.
- `StringToNumber("9" × 1000 + "e-1000")` gave 1e-200 (Number gives 1). Go 1.25.5 itself:
  ```
  $ go run main.go        # strconv.ParseFloat(strings.Repeat("9", 1000)+"e-1000", 64)
  1e-200 <nil>
  ```
  Go's `decimal.set` places the decimal point after the digits it kept (at most 800), not after all the digits
  before the point; the bug shows only when Eisel-Lemire gives up (here, 19 nines times 10^-19 is too close to a
  tie). Fixed in `DecimalToFloat64` by counting every significant digit (`all`) for the point.
- `parseInt` in radixes other than 2^k and 10 differed from the host on 242 of 3000 long random strings (e.g. radix 5,
  325 digits: 7.498987135638591e+225, node 22.23.5 7.498987135638592e+225). A JavaScript simulation of
  `HandleGenericCase` as I had read it differed from node 22.23.5 the same way (224 of 2000), and neither matched exact
  rounding (1078 of 2000), so the port was faithful to the code but not to the input it receives: the shortest
  failing input began with "0". `DetectRadixInternal` skips leading zeros before `HandleGenericCase` starts its
  parts; with that skip the simulation agreed on all 5000 cases, and so did the port (0 of 3000 against both nodes).
- On WebAssembly, `ParseFloat` trapped with `RuntimeError: unreachable` in `DecimalToFloat64` and the next test with
  `Error: host space is full` (heap.ts): with no collector, the 64-page test heap ran out (thousands of placed strings
  and an 801-byte ByteArray per slow conversion). Fixed by the image buffer and a 256-page test module.
- The round-trip test failed `0: back 0`: x was -0, whose string is "0"; the test accepts +0 back for -0.
- My first Smi test computed its expectation by hand and was wrong for -2^31 under the i64 tagging (`AssertionError:
  -2147483648`); it now compares with what `HeapView.number` makes for the same value.
- With TK_CHECKS the interpreter sample was far too slow for a suite (the strings-to-numbers block on the interpreter
  ran for minutes): the exact fallback shifts hundreds of digits per step, for long strings and for short ones near
  5e-324 or 1.8e308. The interpreter now runs strings of at most 40 code units whose value is not near the ends of
  the range, plus two long ones (`LONG_ON_INTERPRETER`); WebAssembly and native code run everything.
- `npm test`'s two modes (tsc, then `node --conditions=ctk-source --test test/*.test.ts` with TK_CHECKS off and on):
  256 tests, 250 pass, 6 fail in each mode — the same six native tests as in Step 1, with the same `error module ABI
  version 3, runtime 4` (18 occurrences in each log). With a private temporary directory they pass:
  ```
  $ TMPDIR=<scratchpad>/tmpdir node --conditions=ctk-source --test --test-name-pattern="native" \
      test/generic-builtins.test.ts test/rtq-builtins.test.ts test/rtq-compiler.test.ts
  ℹ tests 6
  ℹ pass 6
  ℹ fail 0
  ```

### What I learned
- The host is a sound oracle for StringToNumber, parseFloat and parseInt (node 24 and node 22.23.5 agreed on 100,000
  parseInt cases, implementation-defined radixes included), but not for pow.
- A faithful port of a function can still be wrong when its caller prepares the input (V8 strips leading zeros in
  `DetectRadixInternal`, outside `HandleGenericCase`).

### What was tricky to build
- Go's decimal mutates three values (digit count, point, truncation flag) in every shift; rtq macros cannot write
  their caller's variables and builtins return one value, so the count and point are packed in a uint64 and the flag
  lives in the buffer.
- Eisel-Lemire's "fail" outcome is a macro label (`EiselLemire64(…) labels Fail`), used twice (mantissa and mantissa + 1
  when digits were dropped), both into one `Slow` label.

### What warrants a second pair of eyes
- `DecimalScratch` is shared mutable image state: correct while `DecimalToFloat64` cannot reenter (it calls only
  `DecimalShift` and macros), which matters once there are threads or a collector that moves image objects (it should
  not move them).
- The rtq compiler bug above (identity externs on parameters).
- The design-doc §5.4 says Eisel-Lemire's table is "powers of five"; it is Go's table of powers of ten (10^-348 to
  10^347, mantissas rounded down), which is what Go's algorithm reads.

### What should be done in the future
- Fix the identity-extern crash in the rtq lowering (lead's files).
- A per-checkout native build directory in test/rtq-harness.ts (as conversions.test.ts has), so that checkouts with
  different native ABIs cannot break each other's tests.
- Report Go's decimal.set bug upstream (out of scope here).

### Code review instructions
- `ParseDecimal`, `EiselLemire64`, `DecimalToFloat64` in conversions.rtq beside Go's `atof.go` (`readFloat`,
  `atof64exact`, `atof64`, `decimal.set`, `floatBits`), `eisel_lemire.go`, `decimal.go`; `ParseInt`,
  `ParsePowerOfTwoRadix`, `ParseIntGeneric` beside V8's conversions.cc lines 180–640.
- `cd apps/js && node --conditions=ctk-source --test test/conversions.test.ts` (19 tests).
- `cd ttmp/…/CTK-JS-003…/ && node --conditions=ctk-source scripts/03-conversions-random-million.ts`.

### Technical details
- The exponent of a literal is capped at 10^9 (digits after that are read but not added): a string has at most
  2^29 - 24 code units, so the decimal point is within ±5.4 × 10^8 and a capped exponent decides zero or infinity as
  the exact one would; every int32 sum stays below 2^31.
- Results are Numbers through `Float64ToNumber`: a Smi when integral, in range and not -0.
