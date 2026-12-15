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
      Note: Canonical numeric values and precise roots.
    - Path: apps/common-lisp/src/world/machine.ts
      Note: Execution, rooting and condition boundary.
    - Path: apps/common-lisp/src/world/numeric.ts
      Note: Optional guarded Mid execution.
    - Path: apps/common-lisp/src/world/primitives.ts
      Note: Procedure registration and EQL semantics.
    - Path: apps/common-lisp/src/world/printer.ts
      Note: Readable numeric syntax.
    - Path: apps/common-lisp/src/world/reader.ts
      Note: Token conversion and complex construction.
    - Path: apps/common-lisp/src/world/unit.ts
      Note: Independent file literals.
    - Path: repo://apps/common-lisp/src/world/arithmetic.ts
      Note: Typed procedure registration
    - Path: repo://apps/common-lisp/src/world/coerce.ts
      Note: Target type conversion
    - Path: repo://apps/common-lisp/src/world/complex.ts
      Note: Principal values and scaling
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Arithmetic operation and operand slots
    - Path: repo://apps/common-lisp/src/world/conditions.ts
      Note: Before-unwind dispatch
    - Path: repo://apps/common-lisp/src/world/float-formats.ts
      Note: Float limits, aliases and default format
    - Path: repo://apps/common-lisp/src/world/floats.ts
      Note: Float inspection and quotient results
    - Path: repo://apps/common-lisp/src/world/integers.ts
      Note: Arbitrary precision integers and parsing
    - Path: repo://apps/common-lisp/src/world/list.ts
      Note: List construction for arithmetic conditions
    - Path: repo://apps/common-lisp/src/world/places.ts
      Note: Existing integer field place plans
    - Path: repo://apps/common-lisp/src/world/real.ts
      Note: Finite operation and rounding core
    - Path: repo://apps/common-lisp/src/world/types.ts
      Note: Exact interval and alias consumers
    - Path: repo://apps/common-lisp/src/world/world.ts
      Note: Deferred constant definition and tracing
    - Path: repo://apps/common-lisp/test/ownership.test.ts
      Note: Regression tests for live word ownership
ExternalSources:
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_ada.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_add.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_aec.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/12_aed.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_floorc.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_ration.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_exp_e.htm
Summary: Extend exact arithmetic to mixed real and complex inputs while preserving identity, rounding, comparison and condition semantics.
LastUpdated: 2026-12-15T10:04:03.782697618-05:00
WhatFor: Extend exact arithmetic to mixed real and complex inputs while preserving identity, rounding, comparison and condition semantics.
WhenToUse: Read before implementing CTK-CL-014 or revising its contracts.
---

# Computing with exact real and complex numbers in a live Lisp runtime

## Reading the measured edition

This document preserves the design at `9619b91` and its implementation revision after RET3. The final section, **Implementation and measured results**, explains the code at `2095bf3`. It supersedes the early arithmetic pseudocode for floating operations. Read the worked example and the caller diagram first. Then use the final module map when changing a function.

## One fraction, two different questions

Evaluate the following form in a live session. A Lisp form is an expression. The function `values` returns each argument as a separate result, in order.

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

Target ordinary evaluated code, loadable Core, character input and readable output. The existing integer optimizer is an optional execution strategy. No floating backend is required to expose the language operations. Condition dispatch and type registration now use the CTK-CL-013 machine. The detailed implementation contract below incorporates the collector changes through `c5658f8`.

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
       arithmetic.ts
            |       (-3/5, 4/5) in exact host arithmetic
            v
       heap.ts      ratio handles, then one complex handle
            |
       Session      packet containing that handle
```

The words `2n` and `4n` encode integers 1 and 2. A ratio's components are themselves tagged integers. A float stores raw payload bits and its format. The heap scanner treats these payloads as raw data. It traces both components of a complex value. Inspect `heap.ts` at `layouts`, `integer`, `ratio`, `float` and `complex` and compare `unit.ts` at `capture` and `instantiate`. The latter recreates immutable numeric subobjects and preserves their aliases in a fresh world.

At the ticket-entry baseline `9619b91`, `primitives.ts` uses `exact` for most arithmetic and comparison procedures. In the example `=` reaches the current diagnostic `expected an exact rational` on the double. The same file already decodes finite float bits into an exact fraction for `EQUALP`. The reader accepts float syntax through `Number(...)` and the heap rounds singles with `Math.fround`. The file named `numeric.ts` serves a different purpose. It selects eligible integer definitions, lowers them to Mid (the toolkit’s reusable intermediate representation for machine-level operations), verifies a pass plan and guards calls against changed definitions and out-of-range arguments. Read `kernel.ts` and `test/numeric.test.ts` before changing a fast path.

## Organize conversions around their consumers

Keep the storage constructors authoritative. Move the existing normalization, sign, integer quotient and bit-decoding helpers out of `primitives.ts` into a small computation module, tentatively `real.ts`. It operates on host data and can be imported by the heap without importing a World. Move the direct rational rounding algorithm currently called `rounded` there too. The thin Word conversion and procedure installation layer in `arithmetic.ts` can then depend on both `Heap` and the pure operations. Moving everything into the heap would entangle arithmetic conditions and function registration with storage. A host class per numeric type would duplicate the heap's classification.

The following internal TypeScript sketch identifies data crossing those boundaries. Prefer the existing `Registration` methods used by `strings.ts`. There is no need for a new public JavaScript number builder.

```ts
type Fraction = readonly [numerator: bigint, denominator: bigint]
type Real = Fraction | { value: number, format: FloatFormat }
type Components = { real: Real, imag?: Real }

function normalize(n: bigint, d: bigint): Fraction
function asFraction(x: Real): Fraction
function roundTo(n: bigint, d: bigint, format: FloatFormat): {value: number, inexact: boolean}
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

A paper experiment distinguishes the two conversion designs. Consider the exact rational `1 + 2^-24 + 2^-54`. At 1, adjacent singles differ by `2^-23`. The input lies just above their midpoint. A direct conversion rounds up. An intermediate double loses the final `2^-54` because it is below half a double spacing. The resulting midpoint rounds down to the even single 1. This is a one-single-spacing difference. It motivates a generated decimal reader fixture using the exact terminating decimal expansion. The final section compares this prediction with the Gate results.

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

## Questions from the original proposal

- Confirm CTK-CL-013's actual arithmetic condition constructor, dynamic variable lookup and restart behavior. Do not translate every host exception into the same Lisp condition.
- Decide whether exact binary intermediates for basic operations justify their cost after comparison with single-rounding hardware results and a scheduled timing run. Preserve the midpoint regression either way.
- Agree with CTK-CL-014A and 014B on exported internal numeric projections and type aliases. The proposed array specializations require no new float payload layout.

## Implementation contract after the recovery and ownership reviews

The remainder of this guide is the ticket-entry revision. The original proposal predates programmable handlers and collection of private names. Those changes affect numeric operations at each allocation boundary, including when the runtime prepares an error for a caller. A numeric operator runs in exactly the same machine as a user's function and can transfer control to a handler in its caller.

### A division that fails before the cleanup

Compile the expression below into an independent unit. Load the unit into a fresh session with forced collection enabled. On the correct path, the result packet is the symbol /, the original three operands as a list and the keyword :INSIDE. The binding is still active while the handler inspects the condition. The cleanup can then record that it ran.

```lisp
(defvar *where* :outside)
(defvar *clean* nil)
(block done
  (handler-bind
      ((division-by-zero
         (lambda (c)
           (return-from done
             (values (arithmetic-error-operation c)
                     (arithmetic-error-operands c)
                     *where*)))))
    (let ((*where* :inside))
      (unwind-protect (/ 2 3 0)
        (setq *clean* t)))
    :missed))
```

Use the existing `checked` registration path for argument counts. A domain check that fails inside a numeric function calls `typeFault` with the offending word and the expected Lisp type. The operation-specific arithmetic callback invokes `fault` with the condition's standard name, a diagnostic and the fields OPERATION and OPERANDS. Construct the operands with `list(h, originalArgs)` so the handler sees the arguments the caller passed. Reconstructing operands from rounded components or only recording the last divisor would change a public observation.

```text
caller and argument words remain on the machine
     |
     v
Registration.define -> validate -> decode -> compute -> encode a packet
                                      |
                                 arithmetic failure
                                      v
                           fault(message, name, fields)
                                      v
                    Machine dispatch -> Conditions.problem
                                      |
              ConditionClasses.make and active handler search
                                      |
                    possible transfer and pending cleanup
```

Read `src/world/faults.ts`, `machine.ts` at `drive` and the invocation path, `conditions.ts` at `problem`, and `condition-classes.ts` at the built-in descriptor table. `world.types` already knows the arithmetic hierarchy. Retain the original failure message when a familiar operation such as division by zero reaches the host. Keep defects in JavaScript code visible to its programmer. Catching every thrown exception at the arithmetic boundary could hide a stale handle or a range error caused by incorrect arithmetic code.

### Modules and internal API

Work inside `apps/common-lisp/src/world/`. The pure operations consume host values. No Lisp allocation is needed until they return a packet or request a condition. The same representation serves decimal input, comparisons and arithmetic. There is no need to add a toolkit arithmetic facility for a single language.

| Module | Owned behavior | Existing consumers to preserve |
|---|---|---|
| `real.ts` | Normalization, exact binary projections, real comparison, real arithmetic and direct rounding | `heap.ts` uses normalization and rounding. `types.ts` still consumes a signed bigint comparison. |
| `floats.ts` | Float accessors and conversion, exact and simplest rational recovery, integral quotients and remainders | One multiple-value call under the same registration used for other primitives. |
| `complex.ts` | Components, arithmetic with a complex operand, powers and elementary functions on real and complex arguments | `arithmetic.ts` supplies checked inputs and encodes the result. |
| `arithmetic.ts` | Decode and encode, contagion, typed checks, procedure registration, predicates, numeric equality and comparison | `primitives.ts` delegates through `Registration`, keeping `eql` available for catch matching. |
| `integers.ts` | Integer-only procedures, byte fields, logical truth tables, limits and string conversion | `places.ts` already emits DPB and DEPOSIT-FIELD. `strings.ts` already knows digit weights. |
| `reader.ts`, `printer.ts`, `world.ts` | Decimal syntax, default format, numeric constants in value cells | `session.ts` processes top-level forms in order. `unit.ts` captures and relocates numeric literals. |

The following names fix the initial contracts between independent changes. Keep these interfaces internal. A fraction has a positive denominator and is reduced. A float carries a finite value in its declared format. Marking the imaginary field optional distinguishes a real from a complex number with a floating zero imaginary part. For arithmetic, the unit of computation is one binary operation at its chosen precision. The type of the final returned value is an observable part of that operation.

```ts
// real.ts
type FloatValue = { value: number, format: FloatFormat }
type Components = { real: Real, imag?: Real }
type Binary = '+' | '-' | '*' | '/'
type Fail = (kind: 'DIVISION-BY-ZERO' | 'FLOATING-POINT-OVERFLOW' |
  'FLOATING-POINT-UNDERFLOW' | 'FLOATING-POINT-INVALID-OPERATION') => never

function isFloat(value: Real): value is FloatValue
function gcd(a: bigint, b: bigint): bigint
function compare(a: Real, b: Real): bigint
function asFloat(value: Real, format: FloatFormat, fail: Fail): FloatValue
function binary(op: Binary, a: Real, b: Real, fail: Fail): Real
function negate(value: Real): Real

// floats.ts and complex.ts
function floatOperation(op: string, args: Real[], fail: Fail): Real[]
function complexBinary(op: Binary, a: Components, b: Components, fail: Fail): Components
function elementary(op: string, args: Components[], fail: Fail): Components
```

The words that will emerge from `encode` need careful ownership. Suppose a quotient is a bignum and the remainder a ratio. Encoding the latter can allocate several times. The machine has a reference to the input operands, but it has no reference to the quotient until it receives the completed packet. Use `heap.scope(keep => parts.map(x => keep(encode(h,x))))`. Apply the same rule to the first component of a new complex number. If no conversion is needed, the accessors for a complex value can return existing component words, maintaining the sharing visible to the file loader.

For rational inputs `binary` uses normalized exact arithmetic. For a floating operation first choose the widest participating precision and round exact operands directly. Combine their mathematical values, round the result once and preserve signed zero separately. The initial implementation uses exact fractions as the intermediate for basic operations. A hardware arithmetic prototype belongs in a ticket experiment and must be compared with the one-round result and condition policy. The simpler prototype handles ordinary doubles cheaply. It cannot justify a double intermediate for arbitrary rational conversion, as the midpoint example in this guide shows.

`floatOperation` covers FLOAT, FLOAT-SIGN, FLOAT-RADIX, FLOAT-DIGITS, FLOAT-PRECISION, SCALE-FLOAT, DECODE-FLOAT, INTEGER-DECODE-FLOAT, RATIONAL, RATIONALIZE, the four quotient rules and their F forms, MOD and REM. Quotient and decode functions return a full packet. Check [the decode identities](https://www.lispworks.com/documentation/HyperSpec/Body/f_dec_fl.htm) on positive, negative, normal, subnormal and signed-zero values. The precision of a subnormal reflects the available significand bits. The scale operand may itself be a bignum. Decide exponent range before attempting a host shift proportional to its magnitude.

`complexBinary` computes the binary result when at least one operand has an imaginary part. `elementary` covers ABS, SIGNUM, CONJUGATE, PHASE, CIS, SQRT, EXP, EXPT, LOG with optional base, SIN, COS, TAN, ASIN, ACOS, ATAN with optional second real argument, SINH, COSH, TANH, ASINH, ACOSH and ATANH. The integer exponent of a rational or complex rational must preserve exactness. Handle exponent zero and bases 0, 1 and −1 before expensive products. A logarithmic multiplication count does not bound storage for the result. The supported exact domain is values whose representations and intermediate computations fit the running host and configured heap. Evaluate representable floating results with an algorithm that avoids unnecessary overflowing intermediates.

### Numeric policy decisions

1. Use a signed 63-bit immediate integer, matching the tagged word encoding. The interval is −2^62 through 2^62−1. Widen at the endpoints and demote a result that fits. Represent SHORT and SINGLE together and LONG and DOUBLE together. A four-width design would require new payload layouts, decimal conversions and file tags with no matching target.
2. Use round-to-nearest with even ties for conversion and basic arithmetic. Signal overflow before the heap sees a nonfinite value. Signal underflow for an inexact tiny arithmetic result after rounding, where tiny means magnitude below the smallest normal of the destination format. Permit exact subnormal results. Reading a decimal literal uses the same direct rounding algorithm but permits finite subnormal round trips. Explicit FLOAT also permits a nonzero rounded subnormal, so converting the simplest approximation returned by RATIONALIZE can recover the original value. It reports underflow on conversion of a nonzero rational to zero. This distinction was prompted by the least-positive single in the initial reference probe. Preserve both signs of zero. Distinguish invalid arithmetic from a zero divisor. This is the implementation policy within [the Common Lisp rules for overflow and underflow](https://www.lispworks.com/documentation/HyperSpec/Body/12_adc.htm).
3. Keep integer and rational equality exact. A hash key built from both reduced components can implement all-pairs `/=` without a quadratic scan. For `EQL` include the numeric representation and the sign of zero. Later hash tables can reuse these decisions. The type interval checker calls `compareReal` and depends on the sign of its bigint result.
4. Set the initial default reader format to SINGLE-FLOAT. The explicit markers S, F, D and L take precedence. An absent precision marker or E consults the active default on the read that consumes the token. Ordinary cell lookup suffices outside execution. Dynamic reads inside a machine use the active binding. The simple alternative of caching the value when constructing a reader would miss a change in an earlier form.
5. Use the existing value cells for numeric constants. The original `Cell.constant` only handles self-valued symbols. Support constants that refer to a distinct value, root heap-valued constants and reject assignment through the ordinary constant check. Preserve the distinction between a symbolic reference to PI and the literal in `'pi`. Treating a new constant as a self-valued symbol would silently return PI when a float was expected.

### Integer operations and constants

The standard exports already exist in `names.ts`. Installation needs actual function and value definitions. Implement the complete truth table of BOOLE and its named constants with signed bit operations. A truth-table test can generate four single-bit input combinations for each of the sixteen operations. Check each against its Boolean definition and repeat with values that require several limbs. Include GCD, LCM, ISQRT, ASH, INTEGER-LENGTH, LOGCOUNT, LOGBITP, LOGTEST, LOGNOT and the AND, IOR, XOR, EQV, NAND, NOR, ANDC1, ANDC2, ORC1 and ORC2 forms. LOGCOUNT and INTEGER-LENGTH for a negative input operate on the complement. Huge right shifts and bit positions only need a sign bit once the finite part has been exhausted. Avoid materializing `1 << index` to answer LOGBITP.

The initial probe found an existing BYTE record in `place-primitives.ts` as well as the expansion in `places.ts`. Reuse that representation. Its tag and two fields already encode size and position, so a second representation would only duplicate dispatch. Extract with a shift and a mask for LDB. Preserve the position of the selected bits for MASK-FIELD. DPB shifts its new argument into position, while DEPOSIT-FIELD uses the source in its existing position. A zero-width field has no bits. At `places.ts` the expander for both kinds of place already evaluates the byte expression once and uses the correct deposited value in the underlying place. Exercise those expressions with side effects. Avoid a second implementation of SETF inside a numeric function.

PARSE-INTEGER uses the runtime's keyword parser for START, END, RADIX and JUNK-ALLOWED. Walk logical characters, accumulate a bigint and return both the result and the end index. Distinguish a sign without a digit from a signed integer. Use the same character weights as DIGIT-CHAR-P when possible. Make the existing character and sequence index conventions explicit in the tests. Keep RANDOM and random-state persistence with CL-014D, which owns the stateful bootstrap services.

Derive the limits from representation properties. A single has 24 significand bits and a minimum exponent for a normal number of −126. Double has 53 bits and −1022. The least-positive constants differ from their normalized counterparts. The positive and negative epsilons depend on rounding at 1, where the adjacent gaps on the two sides differ. Verify a declared epsilon by testing its predecessor and the result of addition or subtraction at the correct precision. Do not assume a host constant named EPSILON satisfies both tests.

### Coverage plan grounded in the archived inputs

The static join at ticket entry found 1,443 numeric registrations, 1,437 located originals and six generated or unresolved cases for UPGRADED-COMPLEX-PART-TYPE. Earlier coverage consists of 64 CL-011 IDs and 90 CL-013 IDs in this chapter. That leaves 1,283 located rows for new review. These counts describe the archive. Do not add a row to an execution claim until its source, setup, expected packet and actual observation are available.

Begin with the helper-free and simple helper forms without iteration, excluding random state and tests requiring later compiler or array work. An initial inspection identified 263 ordinary and 103 direct PROGRAM-ERROR candidates. An additional eight overflow and eight underflow cases exercise the stated numeric policy. Review integer parsing separately. Reconcile any exclusions by identity in a ledger and report per-class counts. A failure to execute the reference, a language gap, an intentional implementation choice and a wrong value have different remedies. Retain all four observations.

The CL-004 registration script accepts integer, string and identifier packets. Add a numeric wire representation for this comparison. Each exact fraction contributes both reduced integers. A finite float contributes precision, a signed significand and exponent, with the sign of zero represented separately. A complex value contributes both components recursively. Compare the complete result packet, including zero values. Use the original suite assertion for a predicate result. For a function returning a numerical approximation, compare known identities or analyze the error in units of the output spacing. Keep a separate list of branch, format and sign disagreements. A global decimal tolerance could make two nearby but distinct rational results appear equal.

A particular weakness deserves an independent check. The archived `auxiliary/division-aux.lsp` helper `divide-by-zero-test` can return zero values on either a normal completion or the expected condition. Its seven registrations are insufficient to prove signaling. Include the `:missed` control above and a second control with the wrong handler type. The earlier runtime already has a recovery test for `(/ 2 3 0)`. Repeat that contract with a ratio, a float and a complex numerator and inspect both slots under collection.

For exact division generate cases from a Cartesian product. Choose the four quotient conventions, both quotient signs, both divisor signs, even and odd integral parts and five residual positions. These are zero, just below a half, exactly a half, just above a half and just below one. The resulting 160 packets cover every branch of the sign and parity adjustment. Use exact fractions to place each neighbor. Verify `a = q*b + r`, the required remainder bounds and the sign rule separately from a comparison with the reference. Repeat with floating quotient forms and preserve format assertions. Count these generated checks apart from the archived originals.

### Work sequence and verification commands

1. Add the real kernels, move the existing direct converter, and verify the old heap identities and signed-zero probes. Compile the pure complex functions against that contract. In parallel, review upstream registrations and extend the reference observation format inside the ticket.
2. Install the procedures through the existing registration. Update the two exact-only expectations in `test/primitives.test.ts`. Keep the earlier rational, bitwise, condition, package, file and numeric backend tests enabled. Check that an optimized function accepts a new non-integer argument through its ordinary path.
3. Exercise printing, reading and a compile/load cycle in a fresh world. Combine extreme magnitudes, subnormal examples, midpoint neighbors and the two sides of a complex cut with normal and forced collection. Record both the measured wins and the remaining disagreements.
4. Re-run every earlier reviewed cohort. Use the ticket's numbered Gate script and keep its link scoped to that request. For an implementation change run the app tests in both modes and the two-host checkpoint. The ticket-entry base is `9619b91`, the closing commit of RET3. The checked route to the existing server is in the [roadmap transport note](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/01-usage.md). SBCL is available locally. The earlier two-host request did not require it on the executors.

```sh
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
"$route" test --base 9619b91 --no-supersede
"$route" checkpoint --base 9619b91 --no-supersede
```

Keep working scripts inside this ticket's `scripts/` directory. Report the old and new rows separately. Commit the final guide, ledger, diary and readme changes with the qualified implementation.

## Implementation and measured results

### Following an operator through the final code

The final implementation uses `src/world/` under `apps/common-lisp/`. Begin with the following reading order for a change to arithmetic.

1. `primitives.ts` creates a `Registration` whose `one`, `test` and `define` wrap the same arity checker. `installArithmetic` in `arithmetic.ts` installs scalar, complex and multiple-value operators. `installIntegers` in `integers.ts` covers integer operators and parsing. The bytecode caller holds all the input words during the invocation.
2. `realValue(h, word)` and `components(h, word)` decode immutable payloads. A real is a reduced pair or a value with a format. Single and double floats are both held in JavaScript numbers. The single has already been rounded to binary32. `asFraction` recovers the represented mathematical value. That projection intentionally loses the sign of zero. `negative` preserves it. `PLUSP` and `MINUSP` use a comparison with mathematical zero.
3. `real.ts` handles direct rounding and binary arithmetic. `floats.ts` defines integral quotients, decoding, scaling and rational recovery. `complex.ts` handles two-component arithmetic and principal elementary functions. The failure callback captures the initial operator and entire argument array. `list.ts` constructs the Lisp operands list under the ordinary caller lifetime.
4. `encodeReal` and `encode` construct the results inside the required heap scope. A rational imaginary zero drops the complex wrapper. A floating zero retains that wrapper and its sign. The same `Heap.complex` is used by the source reader. `unit.ts` records literal graphs and reconstructs them on file load.
5. `coerce.ts` first asks `Types.matches`. Successful membership preserves the original word. An explicit conversion to a floating type selects its destination before rounding. Bare COMPLEX accepts real inputs with the canonical rational-zero rule. Numeric part types may specify a floating format. Sequence conversion belongs in this same dispatch in CL-014A. Compare the [COERCE specification](https://www.lispworks.com/documentation/HyperSpec/Body/f_coerce.htm) and [complex part upgrading](https://www.lispworks.com/documentation/HyperSpec/Body/f_upgrad.htm).

`MIN` and `MAX` return an actual extreme argument, keeping the first equal candidate. Converting it to the widest format could lose information and requires an extra operation. Both choices are allowed by [the specification](https://www.lispworks.com/documentation/HyperSpec/Body/f_max_m.htm). For `/=` the reduced real and imaginary fractions form one key. Treating a real as having imaginary zero detects a repeated value separated by other arguments, even if its two representations differ.

### A choice forced by a three-word heap

The first integration boxed PI and the 32 spelled float limits and epsilons when constructing a World. Ten tests in each mode failed. The reader tests observed 33 live objects after releasing all input. The smallest file loader test could no longer start. Its heap fits only the three words needed for one pair with a header.

The final `Cell.defineConstant` accepts an immediate value or an initializer over host data. `Cell.bound` is true immediately. The first `get` of a deferred constant computes the boxed word, retains it in the cell and registers the root. Its definition version stays fixed. The collector visits `Cell.reference` on an unattached symbol and never evaluates an initializer. The simpler arrangement of calling `get` while marking would allocate recursively. Arithmetic tests retain an uninterned symbol with a pending initializer while the only available float slot is already occupied. All low-level ownership assertions remain in force.

### Rounding a source value versus computing with two rounded operands

The baseline experiment in `scripts/01-boundary.mjs` confirmed the midpoint argument above. The host decimal conversion followed by `Math.fround` returned 1. The selected SBCL read produced the same value. The new reader consumes the exact digits, compares decimal order against the extremal binary exponents, and calls `roundTo` on a ratio. For the exact input `1 + 2^-24 + 2^-54`, the upper single is closer. The result is `1.0000001192092896f0`. The test verifies the tie and both adjacent probes at spacing `2^-54`. This additional example is outside the archived count.

For already rounded operands the simpler implementation uses machine arithmetic. The [ECMAScript Number operations](https://tc39.es/ecma262/multipage/ecmascript-data-types-and-values.html#sec-numeric-types-number-multiply) and [Math.fround](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-math.fround) supply the target rounding. The input restriction matters for binary32.

- The product of two significands of at most 24 bits needs at most 48 bits. Its exponent range fits inside binary64.
- For addition and subtraction of normalized significands with exponent gap at most 25, even allowing a carry, the alignment requires at most 50 bits. For larger gaps the smaller term is strictly below the closest halfway distance, including just below a power of two. Rounding the intermediate to binary64 cannot bridge that gap.
- A normalized division result is a ratio of two 24-bit integers, with the numerator possibly doubled to reach the interval from 1 to 2. A binary32 midpoint on this interval has denominator `2^24`. Unless the ratio equals the midpoint, its distance is at least `1 / (2^24 * denominator)`, greater than `2^-48`. Half a binary64 spacing here is `2^-53`. Rounding to the wider type therefore preserves the side. Coarser subnormal midpoints give the same or a larger separation.

The host supplies no inexact flag. Any tiny sum or difference is an integer multiple of the least subnormal and is representable. For a tiny product or quotient with nonzero inputs `binary` compares the returned float with the exact rational operation. Inequality signals floating-point underflow. A zero divisor is checked before forming a host quotient. A nonfinite magnitude triggers overflow. Exact-to-float conversions still require direct rounding, including conversion of the rational operand in mixed arithmetic.

### Checking and timing the change

`test/real.test.ts` builds a signed set from six values at the lower normal boundary, five significands near one and the same five at two other exponents. For each precision, 42 by 42 ordered pairs times four operators exercise 7,056 calls. The comparison expression uses the public internal real operations in a different order. Decode both operands as fractions, compute in the exact domain and round once. The two precision sets produce 14,112 checks. Separate signed-zero tests cover information intentionally lost by projection.

The first implementation at `69cd3fb` performed the full projection on each operation. The second at `2095bf3` checks exactness only where required. Two timing requests on the reserved CPU 15 of uu ran one warmup followed by two forward and reverse pairs. The pure batches vary every fractional bit over the normal exponent range except the two endpoints. A factor of 1.5 stays inside the intended range. The load workload instantiates an already compiled four-operation form once per binary64 normal exponent. The sums recorded in the two JSONL files agree for each workload.

| Workload | Batch size | Original median ms | Revised median ms | Revised range ms |
| --- | ---: | ---: | ---: | ---: |
| Binary32 arithmetic | 23,184 | 67.92 | 1.08 | 0.97–1.10 |
| Binary64 arithmetic | 425,152 | 1,720.41 | 18.20 | 18.05–18.38 |
| Instantiate and execute | 2,046 | 284.14 | 257.57 | 249.02–318.62 |

These results measure the particular batches in `scripts/03-measure.mjs`. The load intervals overlap and a single run cannot separate relocation time, allocation and scheduling variation. The second run also recorded 7.2% activity on CPU 29 in the same group. Use `scripts/04-timing-report.py` to compare medians and verify counts and checksums from the two timing responses. Keep speed outside the correctness verdict.

### Error analysis and qualification

- `scripts/02-quotients.mjs` implements the earlier 160-case matrix in six combinations of number family and quotient type. All 960 packets matched SBCL, including exact reconstruction, sign, parity and magnitude checks. A separate set of 120 signed-zero and sign-rule cases passed.
- `scripts/20-complex.mjs` made 2,208 SBCL comparisons across 21 operations, including repeated real CIS calls. The shape, precision and signs agree on that grid. A difference of 41 local spacings in a small single-precision LOG component motivated the independent rational bounds in `scripts/20-bounds.lisp`. Both endpoints round to the CTK single result. The two double controls for LOG and EXPT are 16 and 34 local spacings from the bounded result. See `sources/complex-inverse.txt`. This is measured error on those examples, with no global accuracy guarantee.
- The [numeric observation report](../reference/01-exact-numeric-observations-and-reviewed-ansi-matrix.md) records 663 matches in a chapter of 1,443 registrations. This includes 154 earlier matches, giving 509 additions. The union across CL-011, CL-013 and this ticket has 2,175 names among 21,829 registrations. Reviewed helper definitions and the reference trap setting are described in that report. Direct probes check for the actual division condition, original slots and cleanup. A weak archived helper alone could accept a normal return.
- The [remaining chapter ledger](../sources/numbers-outside.tsv) identifies 780 cases outside the replay. There are 590 original forms with LOOP in the body. Other groups require helper programs, sequences, class operations, random state or the compiler API. Six names lack independently verified expression bodies. None of the generated or timed tests contributes an ANSI identity.
- Reference request `r6969` passed all 15 items, including earlier VM, expansion, condition, lifetime and stage tests. uu ran SBCL 2.1.11 and the laptop ran 2.2.9. See `sources/n14-replay.txt`, `sources/ansi-qualified.txt` and `sources/timing.csv`.
- The [milestone checkpoint](../sources/n14-checkpoint.txt), `r6985` on tree `b27796919b3758fe`, passed all 146 items. This includes 352 Lisp tests per mode on each native architecture, 56 Workbench tests per mode on uu and both application typechecks. The Gate server identified its runtime revision as `b24aba9e4bbc` and this checkout as `f00d4eacdefd`. The client supplied the plan. No scheduler deployment was performed during this ticket.

### Remaining precision limits

The elementary kernels use binary64 host approximations and explicit formulas for scaling, argument reduction and branch choices. Two independently bounded double components miss correct rounding. Complex elementary components can be tiny without a reliable inexactness indication. Trigonometric reduction of an exact rational larger than the host's finite range is outside the supported argument reduction range. The scaled logarithm and inverse functions have dedicated tests for large ratios and exact distances from branch points, which have different numerical requirements.

## Later

- CTK-CL-014D should assign ownership of random-state policy and bootstrap definitions after the numeric surface inventory.
- CTK-CL-014C adds stream formatting and format-control directives using the same reader and numeric printer.
- CTK-CL-017 defines external representation and versioning of compiled numeric constants.
- Future backend work may specialize floating operations after proving the same rounding and condition behavior.
