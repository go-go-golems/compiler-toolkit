---
Title: One tree, two syntaxes, three slopes
Ticket: CTK-CIRCUIT-003
Status: active
Topics:
    - frontend
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implements CTK-CIRCUIT-002 with both syntaxes. Slopes are kept per voltage that a law names, a device is one block of text, and a part can bring its own law.
LastUpdated: 2026-12-24T10:16:40.401016723-05:00
WhatFor: The decisions behind apps/circuit/src/laws
WhenToUse: Before changing the law language, its derivation, or how a part finds its law
---

# One tree, two syntaxes, three slopes

## Summary

[CTK-CIRCUIT-002](../../CTK-CIRCUIT-002--device-laws-as-a-small-language/design-doc/01-device-laws-as-text-with-derived-slopes.md) explains how `apps/circuit` works, why the laws of its transistors and tubes are hard to read, and how text with derived slopes would replace them. Read it first. This document says what is built and where it departs from that guide.

The guide left three questions open. The user answered the first: "can you impement both?" So there are two syntaxes, infix and Scheme, with one meaning. The answers to the others follow from that and are marked below as mine, to be overruled.

## What is built

```text
  infix text ──▶ infix.ts ───┐                      ┌──▶ derive.ts on Sym      ──▶ the stamp
                             ├──▶ Law ── check.ts ──┤
  Scheme text ─▶ scheme.ts ──┘     │                └──▶ derive.ts on numbers  ──▶ slopesOf
                                   └──▶ print.ts ──▶ either text again
```

| File in `apps/circuit/src/laws` | Content |
| --- | --- |
| `law.ts` | the tree (`Law`, `Expr`), `LawError` with line and column, the tokens |
| `infix.ts`, `scheme.ts` | a parser each. They know nothing about devices beyond the shape of the tree |
| `check.ts` | what both syntaxes refuse: names, arguments, ends, currents |
| `print.ts` | a law as text in either syntax |
| `arith.ts` | the arithmetic a law is built with, and the rules of calculus over it |
| `functions.ts` | `exp`, `softplus` and the others, each with its slope |
| `derive.ts` | `flowsOf`: from a law to currents and slopes; `slopesAt` for a small signal |
| `devices.ts` | the four built-in devices, in infix, `LAWS`, and `lawOf(part)` |
| `index.ts` | `parseLaws`, and what the package exports |

`src/devices.ts` goes away, with `flows`, `VALUES`, `PLACES`, the interfaces of the parameters and `tube()`.

## Decisions

### 1. The text says which syntax it is

`parseLaws(text)` reads both. The first character that is neither space nor comment is `(` in Scheme and a letter in infix, so an option would only be a way to be wrong. Everything after the parser is shared: the checks, their messages, the derivation.

*Alternative:* two exported functions. A page with a text box would have to ask its user.

### 2. The trees are equal, and a printer proves it

The meaning of the Scheme syntax is defined by the tree of the infix syntax. `(* a b c)` is `a * b * c`, which is `(a * b) * c`. `printLaw(law, syntax)` writes either text, so a test can send every built-in and many random trees through text and back, in both syntaxes. It is also a feature: a law written in one syntax can be read in the other.

### 3. A slope for each voltage that a law names

The prototype kept two slopes, with `u = V(g, b)` and `w = V(g, a)`. The third voltage, `V(a, b) = u − w`, was a derived quantity. A term that depends only on it, such as the factor `1 + la · |V(a, b)|` of the JFET or the knee of a tube, then carried two slopes that differ in their sign, and every operation on it was done twice. This is most of the 2 to 12 % that the prototype lost.

So a value carries three slopes, one per voltage, each of which may be absent:

```ts
type Slopes<N> = [u: Slope<N> | null, w: Slope<N> | null, v: Slope<N> | null]
interface Dual<N> { v: N; d: Slopes<N> }

V(g, b) = { v: u,     d: [1, null, null] }
V(g, a) = { v: w,     d: [null, 1, null] }
V(a, b) = { v: u − w, d: [null, null, 1] }
```

The rules stay the same, applied to three components. At the end, the chain rule for `V(a, b) = u − w` gives what the stamp wants:

```text
slope with u  =  du + dv
slope with w  =  dw − dv
```

This is how the hand-written laws were organized, without saying so: `t` in the JFET and `dp` in the tubes are slopes with `V(a, b)`.

**A slope is two factors** (added while building). With three slopes alone, the loop still had 2 to 10 % more operations than the laws by hand. The reason was the order of products. The slope of `Is · exp(u / VT)` came out as `(1 / VT · e) · Is`, with a value of the loop in the middle, so neither constant factor could leave the loop. Now a slope is a pair: a *still* factor made of numbers and parameters, and a *moving* one. A product multiplies the two parts separately, and the still parts meet outside of the loop:

```ts
interface Slope<N> { still: N | null; moving: N | null }   // null is 1

(still, moving) · (still′, moving′) = (still · still′, moving · moving′)
```

A sum of two slopes has to join each pair first, and is still only if both sides are.

*Alternative:* leave it to the optimizer. It would have to find that two products differ in a sign and share a factor. `signs` and `cse` find some of these, and the measurement shows what they miss.

### 4. The trace of slope belongs to the current's own voltage

`I(x, y)` gets 10⁻¹² S in `V(x, y)`. This is one rule for all currents, and it says what it means: a resistor of 10¹² Ω beside each of them. The main currents of Q and J had none before.

### 5. A device is one block of text

The trial settings for pivots (`PLACES`) and the rule for Newton's steps (chosen by `tube()`) are facts about a device, so they move into its law:

```text
  trials (0, 0), (-1.5, -200), …      # pairs of V(g, b) and V(g, a)
  steps plate
```

- **`trials`** is optional. Without it, twelve general settings are used.
- **`steps`** is `junction`, `plate` or `full`. Without it, the law decides: `junction` when `exp` is applied to something that depends on a voltage, else `full`. A junction needs the limit because its current grows by a factor of e every 26 mV. The limit would hurt elsewhere: a gate that moves to 5 V would do so in steps of about 0.1 V.

### 6. A part can bring its law

*My decision; the guide called it optional.* Without it, nobody outside `src/laws` could use either syntax. The guide proposed `opts.laws`. Then `slopesOf`, `startOf` and `structure` would all need that list too, and could be given a different one. So the law is part of the part:

```js
const [mosfet] = parseLaws(text);
{ kind: 'M', law: mosfet, a: drain, b: source, g: gate, v: { k: 2e-3, Vt: 1.5 } }
```

- A law is plain data, so a netlist still crosses to a worker.
- `structure` includes the law without its positions. Two parts of the same kind with different laws do not share a kernel.
- `kind` must be the law's name, so knobs and messages (`M3.Vt`) agree with the text. The kinds with a stamp of their own (`R`, `C`, …) cannot be replaced. `Q`, `J`, `T` and `P` can.

### 7. `softplus` needs one exponential

Its value uses `e^−|x|` and its slope, the logistic curve, `e^−x`. With `t = e^−|x|` the slope is `(x < 0 ? t : 1) / (1 + t)`. An exponential is about thirty instructions, so this matters more than the count of operations shows.

### 8. No hand-written laws remain

`flows` is deleted in the commit that switches over. The independent check is `test/reference.ts`, as before: it shares no code with `src/`, and gets its slopes by differences.

## The syntaxes side by side

| Infix | Scheme |
| --- | --- |
| `device J "JFET" (d, s, g) { … }` | `(device J "JFET" (d s g) …)` |
| `param Vp "pinch-off voltage"` | `(param Vp "pinch-off voltage")` |
| `e = a + b` | `(define e (+ a b))` |
| `half(x) = pos(x - Vp)^2` | `(define (half x) (expt (pos (- x Vp)) 2))` |
| `I(d, s) = …` | `(current d s …)` |
| `V(g, s)` | `(V g s)` |
| `if a < b then x else y` | `(if (< a b) x y)` |
| `trials (0, 0), (1, -2)` | `(trials (0 0) (1 -2))` |
| `steps plate` | `(steps plate)` |
| `# comment` | `; comment` |

## Interfaces

```ts
parseLaws(text: string): Law[]                          // throws LawError
printLaw(law: Law, syntax: 'infix' | 'scheme'): string
LAWS: Record<string, Law>                               // Q, J, T, P
FUNCTIONS: Record<string, { args: number; what: string }>
class LawError extends Error { line; col }              // message: "3:12: …"

// inside src/
flowsOf<N>(law, s: Arith<N>, par, u, w, nm?): [Flow<N>, Flow<N> | null, Flow<N> | null]
lawOf(part): Law | undefined
```

## Tests

- Both syntaxes give the same tree for all four devices; text and back, for these and for random trees.
- Every refusal, in both syntaxes, with its position.
- Every function and every device against central differences, on numbers.
- A small law on text arithmetic, so that what is built is visible in a test.
- A MOSFET that comes with its part, in both syntaxes, against the reference simulator, over time and over frequency.
- Everything that was there. The limits do not change.

## What came out

Measured with [`scripts/01-size.sh`](../scripts/01-size.sh) against the hand-written laws of PR #140. Counts of operations and bytes, not times.

| Circuit | Operations per try, by hand | Derived | Bytes of Wasm, by hand | Derived |
| --- | --- | --- | --- | --- |
| a transistor that clips in its own feedback | 192 | 194 (+1.0 %) | 4190 | 4216 |
| a fuzz of two germanium transistors | 208 | 211 (+1.4 %) | 4374 | 4425 |
| a pair with a mirror | 363 | 370 (+1.9 %) | 7052 | 7155 |
| a field-effect transistor as a resistor | 97 | 99 (+2.1 %) | 2075 | 2122 |
| a signal across all three, in both directions | 308 | 318 (+3.2 %) | 7183 | 6865 |
| two field-effect stages | 220 | 223 (+1.4 %) | 3924 | 4017 |
| two triodes in a row | 259 | 271 (+4.6 %) | 7490 | 6708 |
| two pentodes in turn | 207 | 207 (0 %) | 7041 | 6293 |

- The mean number of tries per sample is the same for all eight, to three digits.
- Tubes need about 10 % less code, because the slope of `softplus` takes the exponential of its value (decision 7).
- More runs once per block of samples: 84 operations and not 56 for the two pentodes.
- `dist/engine.cjs`, the file that only runs kernels, grew from 14 KB to 34 KB. `slopesOf` needs the laws, and they are text now, so the infix parser and the checks come along. The alternative is a build step that turns the laws into data.

## Not in this ticket

Capacitances and temperature in laws, parts with more than three ends, and laws for shaders over time.
