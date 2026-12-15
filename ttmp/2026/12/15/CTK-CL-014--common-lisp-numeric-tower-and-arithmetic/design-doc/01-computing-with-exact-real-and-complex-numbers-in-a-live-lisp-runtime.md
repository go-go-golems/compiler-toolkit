---
Title: Computing with exact real and complex numbers in a live Lisp runtime
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/common-lisp/src/world/heap.ts
      Note: "Canonical numeric values and precise roots."
    - Path: apps/common-lisp/src/world/primitives.ts
      Note: "Current exact procedures and equality algorithms."
    - Path: apps/common-lisp/src/world/numeric.ts
      Note: "Optional guarded Mid execution."
    - Path: apps/common-lisp/src/world/reader.ts
      Note: "Token conversion and complex construction."
    - Path: apps/common-lisp/src/world/printer.ts
      Note: "Readable numeric syntax."
    - Path: apps/common-lisp/src/world/unit.ts
      Note: "Independent file literals."
    - Path: apps/common-lisp/src/world/machine.ts
      Note: "Execution, rooting and condition boundary."
ExternalSources:
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_ada.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_add.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_aec.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_aed.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_floorc.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_ration.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_exp_e.htm
Summary: "Extend exact arithmetic to mixed real and complex inputs while preserving identity, rounding, comparison and condition semantics."
LastUpdated: 2026-12-15T10:04:03.782697618-05:00
WhatFor: "Extend exact arithmetic to mixed real and complex inputs while preserving identity, rounding, comparison and condition semantics."
WhenToUse: "Read before implementing CTK-CL-014 or revising its contracts."
---

# Computing with exact real and complex numbers in a live Lisp runtime

## One fraction, two different questions

Evaluate the following form in a session that implements this proposal. A Lisp form is an expression. The function `values` returns each argument as a separate result, in order.

```lisp
(values (= 1/10 0.1d0)
        (+ 1/10 0.1d0)
        (/ #C(1 2) #C(1 -2))
        (sqrt -4))
```

The expected first result is NIL. A ratio represents the exact quotient of two integers. A double float stores a finite binary approximation. The nearest double to one tenth represents the fraction `3602879701896397 / 36028797018963968`. Multiplying its numerator by ten gives a value two greater than the denominator. That difference decides the comparison. Addition follows a different rule. It rounds the ratio to double precision first and returns the double conventionally written `0.2d0`. The quotient of the two complex rationals has exact components `-3/5` and `4/5`. The square root of a negative real takes the principal complex value, with positive imaginary part, approximately `#C(0.0f0 2.0f0)` under the proposed defaults.

This difference between arithmetic and comparison is specified in [CLHS 12.1.4.1](https://www.lispworks.com/documentation/HyperSpec/Body/12_ada.htm). It also explains why one conversion to a JavaScript number at procedure entry cannot implement the language. A numeric *tower* here means the nested sets of integers, rationals, reals and numbers, together with the operations that may move a result from one set into another. A real can be a rational or a float. A number can also be a complex pair of real components.

### Domain and implementation choices

This guide proposes the live runtime semantics for finite Lisp numbers, arbitrary precision integers and ratios within available resources, binary32 single floats, binary64 double floats, and complexes formed from those real types. Use single for short and double for long. Keep signed zero and representable subnormals. A subnormal has magnitude below the smallest normal value and fewer significant bits. The runtime has no public NaN or infinity values. Specify and test how overflow, underflow and invalid operations signal through CTK-CL-013 before enabling the operations. The mathematical domain of each operator remains the one in the [CLHS numeric operations list](https://www.lispworks.com/documentation/HyperSpec/Body/12_aa.htm). In particular, order comparisons take reals and equality accepts numbers.

Target ordinary evaluated code, loadable Core, character input and readable output. The existing integer optimizer is an optional execution strategy. No floating backend is required to expose the language operations. Condition dispatch and type registration depend on CTK-CL-013. Its interfaces are provisional at the source baseline `ca43b40`. Confirm them before editing code.

## Trace the current call

Within `apps/common-lisp/src/world/`, a `World` owns packages and a `Heap`. Each Lisp value is represented by a `Word`, a tagged signed 64-bit bigint. An even word holds a signed 63-bit integer shifted left once. Larger integers use heap limbs. A heap handle stays stable as collection moves storage. Host variables containing words have to be included in the collector's root set if they will be used after an allocation.

A `Session` reads one form at a time. The resolver assigns lexical binding IDs and produces Core, the application's analyzed expression tree. The bytecode compiler translates that tree into instructions for `Machine`. A primitive is a synchronous host function receiving Lisp words and returning a packet of zero or more words. Global function cells allow ordinary Lisp code to replace definitions, so operator identity matters when selecting a native implementation.

```text
"(/ #C(1 2) #C(1 -2))"
       reader.ts    heap.complex(2n, 4n) and heap.complex(2n, -4n)
            |
       resolve.ts   function / plus two literal expressions
            |
       bytecode.ts  load operands and call
            |
       machine.ts   primitive registered for / receives rooted Word[]
            |
       proposed arithmetic.ts
            |       (-3/5, 4/5) in exact host arithmetic
            v
       heap.ts      ratio handles, then one complex handle
            |
       Session      packet containing that handle
```

The words `2n` and `4n` encode integers 1 and 2. A ratio's components are themselves tagged integers. A float stores raw payload bits and its format. The heap scanner treats these payloads as raw data. It traces both components of a complex value. Inspect `heap.ts` at `layouts`, `integer`, `ratio`, `float` and `complex` and compare `unit.ts` at `capture` and `instantiate`. The latter recreates immutable numeric subobjects and preserves their aliases in a fresh world.

At this baseline, `primitives.ts` uses `exact` for most arithmetic and comparison procedures. In the example `=` reaches the current diagnostic `expected an exact rational` on the double. The same file already decodes finite float bits into an exact fraction for `EQUALP`. The reader accepts float syntax through `Number(...)` and the heap rounds singles with `Math.fround`. The file named `numeric.ts` serves a different purpose. It selects eligible integer definitions, lowers them to Mid (the toolkit’s reusable intermediate representation for machine-level operations), verifies a pass plan and guards calls against changed definitions and out-of-range arguments. Read `kernel.ts` and `test/numeric.test.ts` before changing a fast path.

## Organize conversions around their consumers

Keep the storage constructors authoritative. Move the existing normalization, sign, integer quotient and bit-decoding helpers out of `primitives.ts` into a small computation module, tentatively `real.ts`. It operates on host data and can be imported by the heap without importing a World. Move the direct rational rounding algorithm currently called `rounded` there too. The thin Word conversion and procedure installation layer in `arithmetic.ts` can then depend on both `Heap` and the pure operations. Moving everything into the heap would entangle arithmetic conditions and function registration with storage. A host class per numeric type would duplicate the heap's classification.

The following internal TypeScript sketch identifies data crossing those boundaries. Prefer the existing `Registration` methods used by `strings.ts`. There is no need for a new public JavaScript number builder.

```ts
type Fraction = readonly [numerator: bigint, denominator: bigint]
type Real = Fraction | { value: number, format: FloatFormat }
type Components = { real: Real, imag?: Real }

function normalize(n: bigint, d: bigint): Fraction
function asFraction(x: Real): Fraction
function roundTo(n: bigint, d: bigint, format: FloatFormat): number
function decode(h: Heap, word: Word): Components
function encode(h: Heap, parts: Components): Word
function installArithmetic(world: World, r: Registration): void
```

A fraction has positive denominator and no common factor. Normalize zero to `[0n,1n]`. Decode a finite binary float as an integer significand times a power of two. Cancel common powers of two for a canonical fraction. Preserve a float's sign bit separately when its value is zero. Calling `asFraction` intentionally discards the distinction between the zeros. That is correct for arithmetic equality and incorrect for `FLOAT-SIGN` and branch selection.

Use three relationships deliberately.

| Consumer | Decision |
|---|---|
| `EQL` and typed literal identity | Compare numeric types, float formats and values. Preserve the existing distinction between signed zeros using `Object.is`. |
| `=`, `/=` and numeric `EQUALP` | Compare exact real projections of corresponding components. Supply a mathematical zero for a real's missing imaginary component. Test all pairs for inequality. |
| `<` and related ordering, type interval bounds | Cross-multiply positive-denominator real fractions. Complex operands have no order. |

Keep `eql` available to the machine's catch lookup. Give CTK-CL-014B the same comparison and canonical fraction functions for hash keys and type intervals. Include `#C(1.0f0 -0.0f0)` versus `1` in the tests. Numeric equality should agree with the hash policy, and typed object equality still observes the complex type. See [numeric comparisons](https://www.lispworks.com/documentation/HyperSpec/Body/f_eq_sle.htm) and [EQL](https://www.lispworks.com/documentation/HyperSpec/Body/f_eql.htm).

### Arithmetic and rounding

For an operation on several values, inspect the operands once to determine the widest participating float format and the presence of a complex operand. This propagation of format is called contagion. Coerce the rational inputs directly to the chosen format. Keep the exact path when all components are rational. A real entering a complex calculation has zero imaginary part. Use exact fraction algebra with cross-cancellation for multiplication and division, and reduce sums during folds. Encode only at the result boundary. This keeps large temporaries outside the Lisp heap and avoids transient handles, though host bigints still consume memory.

For the four basic finite float operations a direct candidate is to convert the rounded operands to exact fractions, apply a single operation, then round once at the selected precision. Preserve signed-zero rules separately, including unary negation, multiplication and division. In addition under round-to-nearest, exact cancellation of opposite nonzero values produces positive zero, while adding two negative zeros preserves the negative sign. Unary `+` and `*` return their input. A fold initialized with a positive zero would change a one-argument negative zero. Compare this candidate with binary64 host arithmetic for the double operations and with `Math.fround` on single results. Avoid retaining parallel production paths without a measured reason.

The existing direct conversion in `heap.ts` provides the significant steps. Derive the binade exponent from integer bit lengths and correct it by exact comparison. For precision `p` and the smallest normal exponent `emin`, choose the spacing `2^max(e-p+1,emin-p+1)`. Scale the rational by the inverse spacing. The quotient gives the lower significand, the remainder decides rounding. Increment above halfway, or exactly halfway when the quotient is odd. Handle significand carry and overflow before constructing a heap float. Single has `p=24` and `emin=-126`, double has `p=53` and `emin=-1022`. These yield the existing minimum spacing exponents -149 and -1074.

A paper experiment distinguishes the two conversion designs. Consider the exact rational `1 + 2^-24 + 2^-54`. At 1, adjacent singles differ by `2^-23`. The input lies just above their midpoint. A direct conversion rounds up. An intermediate double loses the final `2^-54` because it is below half a double spacing. The resulting midpoint rounds down to the even single 1. This is a one-single-spacing difference. It motivates a generated decimal reader fixture using the exact terminating decimal expansion. It is an analytical result, with execution still to be measured through Gate.

For `reader.ts`, parse the decimal sign, digits and exponent separately and convert a scaled integer ratio directly. Keep the sign of textual negative zero. Bound work for extreme exponents by checking the adjusted decimal order against the format's representable range before constructing giant powers of ten. Test the boundary orders by exact comparison. Link `*READ-DEFAULT-FLOAT-FORMAT*` to the live reader context when unmarked decimals or E markers are used. `printer.ts` already emits explicit F or D markers. Verify that printing and rereading reproduces bits and format, including signed zero. Share that conversion with CTK-CL-014C.

### Quotients, conversions and multiple values

The second result of `round` is observable even if most callers request only the first. Retain the current quotient helper and generalize it to finite reals. First apply the operation's format rules. Use exact fractions of the chosen values to make the tie decision. This pseudocode omits sign-bit handling for zero and the condition dispatch for a zero divisor.

```text
x = a/b, y = c/d
N = a*d, D = b*c
q = truncate_toward_zero(N / D)
r = N - q*D
if r != 0:
    direction = sign(N) * sign(D)
    if floor and direction < 0: q -= 1
    if ceiling and direction > 0: q += 1
    if nearest and (2*abs(r) > abs(D)
        or (2*abs(r) == abs(D) and odd(q))):
        q += direction
remainder = normalize(N - q*D, b*d)
return packet(encode_quotient(q), encode_remainder(remainder))
```

For `(round -7 2)`, truncation yields -3. The tie is adjusted to the even integer -4, giving remainder 1. The same calculation with `truncate` gives -3 and -1. `MOD` takes the floor remainder and `REM` takes the truncate remainder. The F-prefixed quotient functions return a floating quotient, with single as the default for all-rational inputs. Follow [the quotient and remainder contracts](https://www.lispworks.com/documentation/HyperSpec/Body/f_floorc.htm) for the second result's type. Register multiple-result functions with `define`. In `h.scope(keep => ...)` retain the first result before allocating the second. The same rule applies to `DECODE-FLOAT` and `INTEGER-DECODE-FLOAT`, which return three values.

`RATIONAL` returns the exact projection. For `RATIONALIZE` compute the interval bounded by the midpoints to the neighboring representable values. Midpoints belong to the interval for even significands. Seek the simplest fraction in it using integer parts and reciprocal intervals, tracking open endpoints. Reflect negative arguments, handle zero, powers of two and the largest finite magnitudes separately. Validate conversion back to the input format. The [two functions have different intents](https://www.lispworks.com/documentation/HyperSpec/Body/f_ration.htm).

### Complex values and mathematical functions

For `(a+bi)/(c+di)` calculate real numerator `ac+bd` and imaginary numerator `bc-ad` with common denominator `c²+d²`. Substitution of `1,2,1,-2` gives the example result. Exact components remain rational. For finite floating components, scaling or exact intermediate projections prevent an overflowing intermediate square from destroying a representable answer. Call `Heap.complex` once on rooted component words. It collapses a rational zero imaginary part but retains a floating zero, as required by [complex canonicalization](https://www.lispworks.com/documentation/HyperSpec/Body/12_aec.htm).

Use a common magnitude and phase calculation. A scaled hypotenuse avoids premature overflow. Signed imaginary zero determines which side of a discontinuity is selected. A branch cut is the locus where a single choice among multiple mathematical values must switch. For `LOG` the negative real axis is such a boundary. Check both signs of imaginary zero against [principal values](https://www.lispworks.com/documentation/HyperSpec/Body/12_aed.htm) and [LOG](https://www.lispworks.com/documentation/HyperSpec/Body/f_log.htm). Implement stable square root with the larger component computed first, recover the other from the product relation, and handle the origin explicitly.

Implement integer powers by squaring with exact intermediates for rational and complex rational bases. Negative integer powers require a reciprocal. For other powers, consult [EXPT](https://www.lispworks.com/documentation/HyperSpec/Body/f_exp_e.htm) before applying exponential and logarithm, especially at zero. Build the circular and hyperbolic functions and their inverses from tested real kernels, complex identities and explicit cut cases. Use the real implementation where the real domain applies. A blanket conversion to a host real function would lose the valid complex result of `(sqrt -4)`. Probe host functions and their boundary behavior in the gated application before adopting them.

## Implementation and evidence

1. At ticket entry read the completed condition protocol. Capture current names, arguments and outcomes in `test/primitives.test.ts`, `test/reader.test.ts`, `test/heap.test.ts` and `test/unit.test.ts`. Introduce the pure helpers while preserving the exact baseline. Retire duplicated projection and gcd logic. Round-trip integer and ratio components in the same complex literal, two singles, two doubles and an input mixing single and double that must widen to two doubles.
2. Integrate arithmetic, equality, ordering, integer and float conversion, decoding, scale, rounding, `MIN`, `MAX`, `SIGNUM` and predicates. Preserve integer bit operations. Cover integer length, logical operations, fields and `ISQRT` using arbitrary-precision arithmetic. Route arithmetic failures through the existing condition hierarchy with the operation and operand list rooted. A representative handler should observe `DIVISION-BY-ZERO` on `(/ 1 0)`. Settle gradual underflow and tininess detection with [CLHS 12.1.4.3](https://www.lispworks.com/documentation/HyperSpec/Body/12_adc.htm). A candidate signals for an inexact tiny result after rounding while permitting exact subnormals.
3. Add complex arithmetic and mathematical families, their condition cases and readable syntax. Include independent compilation and load, and request collection on every allocation. Re-run `test/kernel.test.ts` and `test/numeric.test.ts`. A float, bignum or changed function definition sent to a previously eligible kernel must exercise the general implementation.
4. Build a reviewed selection from `ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv`. Its archived numbers chapter has 1,443 rows. These are candidate names, not current execution results. Reuse the registration and SBCL comparison approach in CTK-CL-011 `scripts/04-differential.mjs` and CTK-CL-012 `scripts/01-phases.mjs`. Save new scripts, Gate configuration and raw observations under this ticket. Categorize missing helpers, unsupported features, implementation choices and wrong values separately.
5. Use exact comparisons for rationals, result packets, integer signs, format tags and conversion bits. Generate halfway neighbors around powers of two, the subnormal transition and the largest finite values. For transcendental functions report differences in representable spacings and sign or branch disagreements. Derive any tolerance from a reference of demonstrably higher precision and a per-function error analysis. SBCL disagreement alone does not establish which implementation rounded correctly.

Start with the existing client API below. Use the `native` or `web` linker fixture from `apps/common-lisp/test/numeric.test.ts` to repeat with `new Session(world).use(numeric(link))`. The backend can accelerate eligible integer definitions and must decline unsupported calls. Consume the result packet before the next submission. Compilation can execute compile-time forms, while inspecting an existing file has no such effects.

```ts
const session = new Session()
try {
  const output = printer(session.world)
  const words = session.evaluate('(round -7 2)')
  const rendered = words.map(w => output.print(w))
  const beforeCompile = session.describe()
  const file = session.compile('(round -7 2)', 'round.lisp')
  const contents = file.describe()
} finally {
  session.close()
}
```

Use `npm run gate -- plan test --base <branch-start>` to inspect coverage and `npm run gate -- test --base <branch-start>` while working. Register the corpus under this ticket's `gate/`, then submit the coordinated checkpoint through Gate for x64 and AArch64. Record revisions, per-case comparisons, counts, exact failures and resulting commits in the implementation diary. Never use raw test durations as benchmark evidence.

## Decisions to revisit before coding

- Confirm CTK-CL-013's actual arithmetic condition constructor, dynamic variable lookup and restart behavior. Do not translate every host exception into the same Lisp condition.
- Decide whether exact binary intermediates for basic operations justify their cost after comparison with single-rounding hardware results and a scheduled timing run. Preserve the midpoint regression either way.
- Agree with CTK-CL-014A and 014B on exported internal numeric projections and type aliases. The proposed array specializations require no new float payload layout.

## Later

- CTK-CL-014D should assign ownership of random-state policy and bootstrap definitions after the numeric surface inventory.
- CTK-CL-014C adds stream formatting and format-control directives using the same reader and numeric printer.
- CTK-CL-017 defines external representation and versioning of compiled numeric constants.
- Future backend work may specialize floating operations after proving the same rounding and condition behavior.
