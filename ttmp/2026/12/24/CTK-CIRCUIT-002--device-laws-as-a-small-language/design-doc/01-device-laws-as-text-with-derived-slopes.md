---
Title: Device laws as text with derived slopes
Ticket: CTK-CIRCUIT-002
Status: draft
Topics:
    - frontend
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/src/devices.ts
      Note: The laws and their hand-written slopes, which the proposal replaces
    - Path: repo://apps/circuit/src/netlist.ts
      Note: Sym, the stamp of a part with three ends, the elimination
    - Path: repo://apps/circuit/test/reference.ts
      Note: The independent laws without slopes
    - Path: repo://ttmp/2026/12/24/CTK-CIRCUIT-002--device-laws-as-a-small-language/scripts/laws/law.ts
      Note: 'Prototype: both parsers and the derivation'
    - Path: repo://ttmp/2026/12/24/CTK-CIRCUIT-002--device-laws-as-a-small-language/scripts/laws/laws-infix.ts
      Note: The four devices as text
ExternalSources: []
Summary: Write the laws of transistors, JFETs and tubes as formulas in a small language, and derive their slopes instead of typing them in. With a working prototype.
LastUpdated: 2026-12-24T08:26:24.37399403-05:00
WhatFor: Understanding how a device gets into a compiled circuit, and implementing the law language
WhenToUse: Before changing apps/circuit/src/devices.ts or adding a device
---

# Device laws as text with derived slopes

*A guide for someone new to this repository. It explains what `apps/circuit` does, how a transistor or a tube gets into a compiled kernel, why the code that describes these parts is hard to read, and how to replace it with a small language. Line numbers refer to commit `1b0de6c9`, the head of [PR #140](https://github.com/go-go-golems/compiler-toolkit/pull/140).*

**Status:** a proposal with a working prototype. Nothing in `apps/circuit` has changed. Section 9 says what was measured, section 13 what is still to be decided.

## 1. The proposal in one page

`apps/circuit` compiles electronic circuits to WebAssembly, shaders and JavaScript. PR #140 teaches it four parts whose current is controlled by a third terminal: transistors, JFETs, triodes and pentodes. The physics of each part is a handful of formulas. In the compiler they look like this (`apps/circuit/src/devices.ts:130`):

```ts
const B = s.op('div', Idss, s.mul(Vp, Vp));
const A = s.name(pos(s.sub(u, Vp)), `u_${nm}`);
const D = s.name(pos(s.sub(w, Vp)), `w_${nm}`);
const i = s.mul(B, s.sub(s.mul(A, A), s.mul(D, D)));
const uw = s.sub(u, w);
const more = s.add(s.k(1), s.mul(la, s.op('abs', uw)));
const li = s.mul(la, i);
const t = s.op('select', s.op('lt', uw, s.k(0)), s.neg(li), li);
const twice = s.mul(s.mul(s.k(2), B), more);
// … and a table of three currents and six slopes
```

There are two separate reasons why this is hard to read.

1. **The notation.** JavaScript has no operator overloading, so arithmetic on symbols is written as method calls. `a * b + c` becomes `s.add(s.mul(a, b), c)`.
2. **Every formula is there twice.** The compiler needs each current, and also how fast it grows with each controlling voltage (its *slope*, a partial derivative). The author worked the derivatives out on paper and typed in the results. `li`, `t` and `twice` exist only for them, and so do six of the nine entries in the table that the block returns.

A new notation fixes only the first. If the compiler also derives the slopes, the whole JFET is this:

```text
device J "JFET" (drain, source, gate) {
  param Idss "current at 0 V"
  param Vp   "pinch-off voltage"
  param la   "slope with the drain voltage"
  param Is   "gate leakage"

  half(v)     = pos(v - Vp)^2          # zero below pinch-off
  junction(v) = Is * (exp(v / VT) - 1)

  I(drain, source) = Idss / Vp^2 * (half(V(gate, source)) - half(V(gate, drain)))
                   * (1 + la * abs(V(drain, source)))
  I(gate, source)  = junction(V(gate, source))
  I(gate, drain)   = junction(V(gate, drain))
}
```

The proposal is to:

- write the laws of the devices as text in this language, one block per device;
- parse the text into a small syntax tree;
- walk the tree once to build each current *and* its slopes, by the chain rule;
- delete the hand-written formulas, their hand-written derivatives and the separate table of parameter names.

Everything after that point (elimination, optimizer, code generation) stays as it is.

## 2. What you need to know about circuits

You need four ideas. No electronics background is assumed.

### 2.1 Nodes, parts and one equation per node

A circuit is a set of **nodes** (places where wires meet) and **parts** (things connected between nodes). Each node has a voltage. Node 0 is *ground*, whose voltage is 0 by definition. The voltages are the unknowns.

Kirchhoff's current law supplies the equations: at every node, the currents flowing out through all parts add up to zero. A resistor of R ohms between nodes `a` and `b` carries `(v_a − v_b) / R`, so it contributes to the equations of `a` and `b`. Writing a part's contribution into the table of equations is called **stamping** the part. When all parts are stamped, the table is a linear system, and Gaussian elimination solves it.

### 2.2 Nonlinear parts and Newton's method

A diode's current is an exponential of its voltage: `i = Is · (exp(v / vt) − 1)`. Elimination cannot solve that. Newton's method replaces the curve with a straight line and tries repeatedly:

```text
guess v0
repeat (one "try"):
    i0 = current at v0
    g  = slope at v0                  # how fast the current grows with v
    use the line  i ≈ i0 + g·(v − v0)  instead of the curve
    stamp g like a resistor's conductance, and c = i0 − g·v0 like a current source
    solve the linear system for v
until v and v0 agree; otherwise v0 = v
```

An example with the silicon diode from the README, at a guess of 0.5 V. Its numbers are `Is = 2.52e-9` and `n = 1.752`. The 0.025693 V below is the thermal voltage at room temperature, `VT` in the code, so `vt = n · VT = 1.752 · 0.025693 = 0.045014`. Slopes are in siemens (S), amperes per volt.

| Quantity | Value | Meaning |
| --- | ---: | --- |
| `i0` | 1.6802·10⁻⁴ A | the current on the curve |
| `g` | 3.7328·10⁻³ S | the slope of the curve there |
| `c = i0 − g·0.5` | −1.6983·10⁻³ A | where the straight line starts |

**This is why the compiler needs slopes.** Every nonlinear part must give a current and its derivative at the guess. A wrong slope does not usually change the answer over time, because at convergence `v = v0` and the slope cancels out. It makes the search slower, or makes it fail. That makes mistakes in slopes easy to miss.

### 2.3 Parts with three ends

In a transistor, a JFET or a tube, the voltage at a control terminal decides how much current flows between the other two. The code uses the same three letters for all of them (`devices.ts:1–13`):

```text
              a                         kind          a          g      b
              │                         ─────────────────────────────────────────
              ▼  main current           Q transistor  collector  base   emitter
        g ──▶[ ]   a → b                J JFET        drain      gate   source
              │                         T triode      plate      grid   cathode
              ▼                         P pentode     plate      grid   cathode
              b

        u = v(g) − v(b)      from the control to b
        w = v(g) − v(a)      from the control to a
        so  u − w = v(a) − v(b)
```

Two voltages, `u` and `w`, describe the state of such a part completely. In them, all four kinds have the same shape: up to three currents, each a function of `u` and `w`.

| Current | Flows | Present in |
| --- | --- | --- |
| main | `a → b` | all four |
| control to b | `g → b` | all four |
| control to a | `g → a` | Q and J |

### 2.4 Small signals

For a very quiet sound the circuit hardly moves away from its resting voltages. Each curve is then as good as its tangent, so the circuit is linear, and its response to a frequency can be computed directly. The only thing this *frequency analysis* needs from a transistor is its **slopes at rest**. So slopes have a second consumer. Here a wrong slope does give a wrong answer.

## 3. How `apps/circuit` works today

### 3.1 The idea

A normal simulator stamps and eliminates numbers, for every audio sample and every try. The wiring never changes, so the same steps run every time. This compiler runs the simulator's algorithm **once, on symbols**: where the simulator has a number, the compiler has a node of a dataflow graph. The recorded arithmetic is the compiled program, called a **kernel**.

```text
  netlist (parts + nodes)                JavaScript text with 'use kernel'
          │                                          │
          ▼                                          ▼
  netlist.ts  timeKernel / planeKernel         front.ts  kernelFrom
          │   stamps parts, eliminates               │
          │        ▲                                 │
          │        │ currents and slopes             │
          │   devices.ts  flows()   ◀── THIS DOCUMENT CHANGES THIS BOX
          ▼                                          ▼
        CK IR: one block of values, no branches, no loops   (ir.ts)
          │
          ▼
  passes.ts   fold constants, identities, minus signs, common subexpressions
          │
          ▼
  levels.ts   how often must each value be computed?
          │
          ├──▶ lower.ts   WebAssembly, SIMD
          └──▶ print.ts   JavaScript, GLSL, WGSL, a readable listing
```

`compile.ts` connects these as a stage graph: a caller asks for `g.get('wasm')` and only the stages it depends on run.

### 3.2 The files

| File in `apps/circuit/src` | Role |
| --- | --- |
| `net.ts` | the types `Net` and `Part`; `structure()`, the cache key of a circuit |
| `netlist.ts` | the front end for circuits: class `Sym`, the stamps, `solve`, `check` |
| `devices.ts` | the laws of the three-terminal parts (`flows`), their parameters (`VALUES`), trial settings (`PLACES`) |
| `front.ts` | the front end for audio kernels written in JavaScript, parsed with acorn |
| `ir.ts` | the IR `CK`: its operations and what each one means |
| `algebra.ts` | `exp`, `log` and `sin` from basic arithmetic, so every target gives the same bits |
| `passes.ts`, `levels.ts` | the optimizer, and the placement of values |
| `lower.ts`, `print.ts` | code generation |
| `run.ts`, `host.ts` | running compiled kernels: `simulate`, `respond`, `knobsOf`, `slopesOf`, `startOf` |

### 3.3 Rates: why the place of an operation matters

Every value in the IR has a **rate**, the fastest rate among its arguments. It decides where the value is computed (`levels.ts`):

| Level | Changes when | Runs |
| --- | --- | --- |
| `knob` | someone turns a control | once per block of samples |
| `point` | a new sample arrives | once per sample |
| `try` | Newton's method has a new guess | about 2 to 4 times per sample |
| `after` | the tries agree | once per sample |

A three-terminal part is evaluated at the guess, so nearly all of its law lands in `try`, the most expensive level. Whatever depends only on parameters, such as `Idss / Vp²`, moves to `knob` by itself. When this document reports sizes, `try` is the number to look at.

### 3.4 `Sym` and `Arith`: arithmetic on something else than numbers

`Sym` (`netlist.ts:58`) builds IR values. `s.add(a, b)` does not add; it creates an `add` node and returns it. Each value also carries its rate and what it comes to at twelve trial settings. The elimination uses those numbers to judge whether a *pivot*, the entry it is about to divide by, stays far enough from zero.

The laws are written against an interface instead of `Sym` itself (`devices.ts:76`):

```ts
export interface Arith<N> {
  k(x: number): N;                      // a constant
  add(a: N, b: N): N;  sub(a: N, b: N): N;
  mul(a: N, b: N): N;  neg(a: N): N;  inv(a: N): N;
  op(kind: string, ...a: N[]): N;       // 'exp', 'log', 'max', 'select', …
  name(v: N, n: string): N;             // a name for the listing
}
```

There are two implementations, and the new design keeps both:

- `Sym`, where `N` is an IR value. The law becomes part of the compiled program.
- `NUMBERS` (`devices.ts:245`), where `N` is `number`. The law is simply evaluated. `slopesAt` uses it to get the slopes at rest for the frequency analysis.

### 3.5 `flows`: the contract of a law

```ts
/** a current, and how fast it grows with u and with w;
    null where it does not depend on one */
export type Flow<N> = [i: N, du: N | null, dw: N | null];

export function flows<N>(
  kind: string,                 // 'Q' | 'J' | 'T' | 'P'
  s: Arith<N>,
  par: (name: string) => N,     // the value of a parameter, usually a knob
  u: N, w: N,                   // the two voltages at the guess
  nm = ''                       // suffix for names in listings
): Flow<N>[];                   // a → b,  g → b,  and maybe g → a
```

`null` is information: it says that a term does not exist, so nothing is stamped for it. Keep it apart from a slope that is 0 at the moment.

### 3.6 From a flow to the equations

The stamp (`netlist.ts:733–847`) replaces each current with its tangent plane at the guess `(u0, w0)`:

```text
i(u, w) ≈ i0 + du·(u − u0) + dw·(w − w0)
        = start + du·u + dw·w          with start = i0 − du·u0 − dw·w0
```

With `u = v(g) − v(b)` and `w = v(g) − v(a)`, a current that flows `from → to` adds these entries:

| Equation of | column `g` | column `b` | column `a` | right side |
| --- | --- | --- | --- | --- |
| `from` | `+du +dw` | `−du` | `−dw` | `−start` |
| `to` | `−du −dw` | `+du` | `+dw` | `+start` |

Three more facts about the stamp matter later:

- **`p: true`** (a PNP transistor, a P-channel JFET) is handled by the stamp, which turns the voltages and currents around (`turn`). A law never sees it.
- **Limited steps.** A full Newton step can land far outside the useful range. `climb` limits the steps of junctions, `knee` those of tubes. They are chosen by kind and are not part of a law.
- **Trial settings.** `PLACES` (`devices.ts:270`) lists twelve typical pairs `(u, w)` per kind, for judging pivots.

### 3.7 One JFET from end to end

Take a JFET with its gate at the input, 4.7 kΩ from the drain to 9 V and 1 kΩ from the source to ground. In the netlist it is part number 4:

```js
{ kind: 'J', a: drain, b: source, g: input,
  v: { Idss: 3e-3, Vp: -1.5, la: 0.01, Is: 1e-14 } }
```

1. `check` (`netlist.ts:369`) looks up `VALUES.J` and refuses the part if one of its four numbers is missing.
2. `timeKernel` creates two guesses, `u0_J4` and `w0_J4`.
3. `flows('J', s, par, u0, w0, 'J4')` returns three currents with their slopes, as IR values.
4. `line` stamps each of them; `solve` eliminates the unknowns.
5. The optimizer shares and simplifies. The listing of the compiled try contains lines like these (from the prototype, with all values folded in):

```text
t1    = max(u0_J4 + 1.5, 0)
t2    = max(w0_J4 + 1.5, 0)
t3    = 0.00133333 * (t1 * t1 - t2 * t2)
t4    = u0_J4 - w0_J4
t5    = 1 + 0.01 * abs(t4)
t6    = t3 * (0.01 * (t4 < 0 ? -1 : 1))
gm_J4 = 0.00133333 * (2 * t1) * t5 + t6 + 1e-12
```

At `u = −0.5` and `w = −5` this JFET's main current is 1.3933 mA, its slope with `u` is 2.8000 mS and its slope with `w` is −0.0133 mS. Section 6 derives these numbers.

## 4. What is wrong with the current form

**The formulas cannot be compared with their source.** A reviewer has the square law or Koren's paper on one side and nested calls on the other. The tests contain the same JFET in nine lines of plain JavaScript (`test/reference.ts:51`), which shows how short the law is.

**Physics and calculus are mixed.** In the triode, `ir`, `ur`, `ikp`, `sz`, `d` and `at` are intermediate results of a derivative simplified on paper. Nothing in the code says which formula they come from.

**Changing a law means redoing the calculus.** A term added to a current needs matching changes in up to two slopes. If one is forgotten, most circuits still converge, only more slowly, and the frequency analysis is wrong.

**A device is spread over several places.** To add one you change:

- the type `Kind` in `net.ts` and the list `KINDS` in `netlist.ts`;
- an interface for its parameters and an entry in `VALUES` in `devices.ts`;
- a branch in `flows`, and an entry in `PLACES`;
- the `case` labels of both kernels and, for a tube, `tube()` in `netlist.ts`;
- the independent law in `test/reference.ts`. This duplication is intended (D5 in section 10).

**What is good and must survive.** One law serves symbols and numbers. The derivatives are correct: the tests compare them with a simulator that measures slopes by differences. And the form gives full control over how each expression is computed, which section 7 has to give back where it matters.

## 5. The language

### 5.1 Two surfaces, one tree

The request behind this ticket asked what a Scheme-like syntax and what a dedicated language would look like. The prototype has both. They differ only in the parser and produce the same tree (`scripts/laws/compare.ts` checks that for the JFET).

The JFET's formulas in Scheme syntax:

```scheme
(device J (drain source gate)
  (param Idss "current at 0 V")
  (param Vp "pinch-off voltage")
  (param la "slope with the drain voltage")
  (param Is "gate leakage")

  (define (half v) (expt (pos (- v Vp)) 2))      ; zero below pinch-off
  (define (junction v) (* Is (- (exp (/ v VT)) 1)))

  (current drain source
    (* (/ Idss (expt Vp 2))
       (- (half (V gate source)) (half (V gate drain)))
       (+ 1 (* la (abs (V drain source))))))
  (current gate source (junction (V gate source)))
  (current gate drain (junction (V gate drain))))
```

The infix version is in section 1. Compared:

| | Scheme syntax | Infix syntax |
| --- | --- | --- |
| Parser in the prototype | about 35 lines | about 70 lines |
| Precedence rules to learn | none | the usual ones |
| Sums and products of many terms | good: `(* a b c)` | good |
| Compared with a formula in a paper | has to be reordered in the head | reads the same |
| Editor support | any Lisp mode | none without extra work |
| Room to grow | macros | new grammar rules |

**Recommendation: infix.** Laws are formulas copied from papers and data sheets, and are checked against them. `(- (* a b) c)` has the same nesting as `s.sub(s.mul(a, b), c)`; it removes the noise but not the reordering. Macros, the strongest argument for Scheme, have nothing to do in a language with one-line functions. The decision is cheap to change, because everything after the parser is shared.

### 5.2 Elements

| Form | Meaning |
| --- | --- |
| `device J "JFET" (drain, source, gate) { … }` | a device; its ends in the order `a`, `b`, `g` |
| `param Vp "pinch-off voltage"` | a number from the netlist, a knob by default. The text appears in errors and controls |
| `V(x, y)` | the voltage at `x` minus the voltage at `y` |
| `name = expr` | a named value. The name also appears in listings |
| `name(x) = expr` | a function of one argument, expanded where it is used |
| `I(x, y) = expr` | the current that flows through the device from `x` to `y` |
| `VT`, `pi` | constants; `VT = 0.025693` V, from `net.ts` |
| `# …` | a comment |

`V(...)` and `I(...)` are borrowed from Verilog-A, the usual language for device models in circuit simulators, whose compilers derive slopes too.

### 5.3 Grammar

```text
file    = { device } .
device  = "device" NAME STRING "(" NAME "," NAME "," NAME ")" "{" { item } "}" .
item    = "param" NAME STRING
        | "I" "(" NAME "," NAME ")" "=" expr
        | NAME "(" NAME ")" "=" expr
        | NAME "=" expr .
expr    = "if" expr "then" expr "else" expr | sum [ ( "<" | "<=" ) sum ] .
sum     = product { ( "+" | "-" ) product } .
product = unary { ( "*" | "/" ) unary } .
unary   = "-" unary | power .
power   = atom [ "^" unary ] .
atom    = NUMBER | NAME | NAME "(" expr { "," expr } ")" | "(" expr ")" .
```

Line breaks have no meaning. After a complete expression only an operator can continue it, and a new item always starts with a name, so the parser knows where an item ends. That is why the main current in section 1 can continue on a line that starts with `*`.

### 5.4 Functions

| Function | Value | Slope factor |
| --- | --- | --- |
| `exp(x)` | eˣ | the same value again |
| `log(x)` | ln x | 1 / x |
| `sqrt(x)` | √x | 0.5 / √x |
| `abs(x)` | \|x\| | −1 below 0, otherwise 1 |
| `pos(x)` | max(x, 0) | 1 above 0, otherwise 0 |
| `x^2` | x · x | 2x |
| `x^n` | exp(n · ln max(x, 10⁻³⁰)) | n · xⁿ / x |
| `softplus(x)` | ln(1 + eˣ), without overflow | 1 / (1 + e⁻ˣ) |
| `level(x)` | x / √(1 + x²) | 1 / √(1 + x²)³ |

`softplus` and `level` could be written with the others. They are built in because their derived slopes would be worse than the known ones: longer, and for large `x` a difference of nearly equal numbers. Section 7.2 returns to this.

### 5.5 What is refused

A law is checked when it is parsed, and every message has a line and a column. Refuse:

- a name or a function that is not defined, or is defined twice, or is used before its definition;
- a wrong number of arguments;
- `V(x, y)` or `I(x, y)` with something that is not an end of the device;
- a current between ends other than `(a, b)`, `(g, b)` and `(g, a)`, which are the ones the stamp knows, or a device without a main current;
- a parameter that nothing uses;
- an exponent that depends on a voltage.

## 6. Deriving slopes

### 6.1 Carry the slopes along

The method is *forward-mode automatic differentiation*. While the tree is evaluated, each intermediate result is a triple instead of a single value:

```ts
interface Dual<N> {
  v: N;             // the value
  du: N | null;     // its slope with u; null: does not depend on u
  dw: N | null;     // its slope with w
}
```

The leaves are known. `V(g, b)` is `{ v: u, du: 1, dw: null }` and `V(g, a)` is `{ v: w, du: null, dw: 1 }`. A constant or a parameter has two nulls. Each operation has a rule for making its result's slopes from its arguments' slopes:

```text
a + b      du = a.du + b.du
a − b      du = a.du − b.du
a · b      du = a.du · b.v + a.v · b.du
a / b      q = a.v / b.v;  du = (a.du − q · b.du) / b.v
f(a)       du = f′(a.v) · a.du              f′ from the table in 5.4
if c …     du = c ? a.du : b.du
```

The same for `dw`. There are two inputs and up to three outputs, and most subexpressions depend on one input only, so carrying slopes forward is a good fit. Reverse mode, as used in machine learning, pays off with many inputs and one output.

### 6.2 By hand, once

The JFET's main current at `u = −0.5`, `w = −5`, with `Idss = 0.003`, `Vp = −1.5` and `la = 0.01`:

| Expression | value | du | dw |
| --- | ---: | ---: | ---: |
| `V(gate, source)` | −0.5 | 1 | null |
| `half(V(gate, source))` = pos(1.0)² | 1.0 | 2.0 | null |
| `V(gate, drain)` | −5 | null | 1 |
| `half(V(gate, drain))` = pos(−3.5)² | 0 | null | 0 |
| difference of the halves | 1.0 | 2.0 | 0 |
| × `Idss / Vp^2` = 0.0013333 | 0.0013333 | 0.0026667 | 0 |
| `V(drain, source)` = u − w | 4.5 | 1 | −1 |
| `1 + la * abs(…)` | 1.045 | 0.01 | −0.01 |
| product | **0.0013933** | **0.0028000** | **−0.0000133** |

The last row for `du` is `0.0026667 · 1.045 + 0.0013333 · 0.01 = 0.0028000`. The hand-written law gives the same three numbers.

In the fourth row `dw` is `0` and not `null`: the JFET is cut off on that side at this guess, but it depends on `w` elsewhere.

### 6.3 What gets built

The same walk on symbols, for a reduced device with `A = pos(V(gate, source) - Vp)` and `I(drain, source) = B * A^2`. This is real output of the prototype, with `Arith` implemented on text:

```text
t0 = u - Vp
t1 = max(t0, 0)          # A
t2 = lt(0, t0)
t3 = select(t2, 1, 0)    # the slope of pos; not used by A^2, removed later
t4 = t1 * t1
t5 = 2 * t1
t6 = B * t4              # the current
t7 = B * t5
t8 = t7 + 1e-12          # its slope with u
```

`t2` and `t3` show a special case. The slope of `pos(x)²` is `2·pos(x)·x′` on both sides of zero, because `pos(x)` is zero there itself. So the square does not need the choice, and dead-code elimination removes it.

### 6.4 The algorithm

```text
derive(law, s, par, u, w, nm) -> Flow[]:
    env = { VT, pi }
    volts = { (g,b): dual(u, 1, null), (g,a): dual(w, null, 1) }
    volts[(a,b)] = volts[(g,b)] − volts[(g,a)]

    eval(e, env):
        number        -> dual(s.k(e), null, null)
        name          -> env[e], or dual(par(e), null, null) for a parameter
        V(x, y)       -> volts[(x, y)]
        own function  -> eval(body, env + { argument: eval(arg, env) })
        operator, f   -> the rule in 6.1

    for each  name = expr  in order:
        env[name] = eval(expr, env);  s.name(value, name + '_' + nm)
    for each  I(from, to) = expr:
        d = eval(expr, env)
        add the trace of slope (7.3)
        emit [d.v, d.du, d.dw]
```

Because it only calls `Arith`, it works for symbols and for numbers.

## 7. Where a derived slope needs care

### 7.1 `null` and `0` are different

With `Sym`, a slope is an object, so `if (x && y)` seems a good test for "both exist". With `NUMBERS`, a slope of `0` is falsy and the term disappears. The first version of the prototype had this mistake. All tests over time passed and three tests over frequency failed, by up to 3.5 %, because only the frequency analysis runs laws on numbers. Always write `x === null`, and test the rules on both implementations.

### 7.2 Correct formulas can still lose digits

The derivative of `x / √(1 + x²)` by the quotient rule is `r − x²·r³`. For large `x` both terms are nearly equal and their difference has few correct digits. `1 / √(1 + x²)³` is the same number without the subtraction. The derivation cannot find that by itself. The rule for the language:

- If a function's slope is known in a better form, make it a built-in with that slope.
- Built-ins live in one table in TypeScript. Each has a test against differences.
- The language has no syntax for a hand-written slope. That would bring back what we are removing.

The reverse happens too. With the plate of a triode below its cathode, the true slope is 0. The derived law gives exactly 0, and the hand-simplified one leaves −3.3·10⁻¹⁶.

### 7.3 The trace of slope

Far below cutoff a device's slope is zero, and a node that hangs on it alone has no equation. Simulators add a tiny conductance. Here it is 10⁻¹² S, written into each slope by hand today (`leak` in `devices.ts`). It is a numerical aid and not physics, so it moves into `derive`, which adds it to every current: `+1e-12` to the slope that carries it.

This changes one detail. Today the main currents of Q and J have no trace. With the uniform rule they do. Over time this cannot change a converged answer (section 2.2). Over frequency it is a resistor of 10¹² Ω, far below the tests' limits.

### 7.4 Divide outside the loop

`x / VT` in a try costs a division each time, while `x * (1 / VT)` costs a multiplication, because `1 / VT` is computed once. The hand-written laws do this everywhere. `derive` does it whenever the divisor does not depend on a voltage, which it knows from the two nulls.

### 7.5 Compute each slope factor once

`f′(a)` is the same for `du` and `dw`. Compute it once and multiply it by each incoming slope. The first version built a separate `select` per direction for `abs` and `pos`. Sharing them saved 3 to 12 operations per try in the examples with JFETs and tubes.

## 8. Interfaces

### 8.1 The new module `src/laws.ts`

```ts
export interface At { line: number; col: number }

export type Expr =
  | { op: 'num'; value: number; at: At }
  | { op: 'name'; name: string; at: At }
  | { op: 'call'; f: string; args: Expr[]; at: At };   // operators too: '+', '^', 'if'

export interface Param { name: string; what: string }

export interface Law {
  kind: string;                               // 'J'
  title: string;                              // 'JFET'
  pins: [a: string, b: string, g: string];
  params: Param[];
  items: Item[];                              // functions, names and currents, in order
}

/** parse and check; throws LawError with line and column */
export function parseLaws(text: string): Law[];

/** the currents of a law and their slopes, in any arithmetic */
export function flowsOf<N>(
  law: Law, s: Arith<N>, par: (name: string) => N, u: N, w: N, nm?: string
): [main: Flow<N>, gb: Flow<N> | null, ga: Flow<N> | null];

export class LawError extends Error { line: number; col: number }
```

The result has a fixed length with `null` for a missing current. Today the position in an array of two or three says which current is which.

`src/laws/devices.ts` exports the text of the four laws as one template string, and `devices.ts` keeps `LAWS`, a table by kind. The text is a TypeScript module and not a separate file because the compiler also runs in browsers and workers, where there is no file to read.

### 8.2 The three uses that an API here has to show

[`packages/toolkit/docs/api-design.md`](../../../../../../packages/toolkit/docs/api-design.md) asks for a minimal caller, a composed extension and passive inspection.

*Minimal caller.* Nothing changes for someone with a netlist:

```js
const g = compiler({ net, opts: { probe: ['out'] } }); // with a 'J' in the net
```

*Extension.* A page brings its own device (phase 5, optional):

```js
const laws = parseLaws(`
device M "MOSFET" (drain, source, gate) {
  param k  "size of the current"
  param Vt "threshold"
  on(v) = pos(v - Vt)^2
  I(drain, source) = k * (on(V(gate, source)) - on(V(gate, drain)))
}`);
compiler({ net, opts: { probe: ['out'], laws } });
```

*Passive inspection.* A page builds its controls without compiling anything:

```js
laws[0].params; // [{ name: 'k', what: 'size of the current' }, …]
```

### 8.3 Who calls what afterwards

```text
 laws/devices.ts (text) ──parseLaws──▶ LAWS: kind → Law
                                          │
        ┌───────────────┬─────────────────┼──────────────────┐
        ▼               ▼                 ▼                  ▼
  check()         par() labels      stamp in timeKernel   slopesAt()
  law.params      law.params        flowsOf(Sym)          flowsOf(NUMBERS)
  netlist.ts:369  netlist.ts:739    netlist.ts:821        devices.ts:260
                                                             │
                                                             ▼
                                                    slopesOf, run.ts:40
```

## 9. What the prototype shows

The prototype is in this ticket: `scripts/laws/law.ts` (both parsers and `derive`), `laws-infix.ts` (all four devices) and `laws-scheme.ts` (the JFET). `scripts/01-try-laws.sh` copies `apps/circuit`, replaces `flows` with the derived laws, and runs everything below. The repository is not touched.

**The app's own tests.** All 102 tests pass with the derived laws, with the toolkit's checks off and on (`sources/04-tests.txt`). They include the 24 circuits over time and over frequency against the reference simulator, 250 random circuits and 60 random stages over time, 100 of each for a small signal, and the bit-for-bit comparison of the targets that run without a browser.

**Against the hand-written laws**, on plain numbers, 100,000 random pairs `(u, w)` per device (`sources/01-compare.txt`). Differences are relative; below 10⁻⁹ they are taken relative to 10⁻⁹:

| Device | Currents | Slopes of the control's currents | Slopes of the main current |
| --- | ---: | ---: | --- |
| Transistor | equal | 4·10⁻¹⁶ | 10⁻³: the trace of 10⁻¹² S over 10⁻⁹ (7.3) |
| JFET | 2·10⁻¹⁶ | 3·10⁻¹⁶ | the same |
| Triode | 8·10⁻¹⁴ | 2·10⁻¹⁵ | 3·10⁻⁷: where the true slope is 0 (7.2) |
| Pentode | 4·10⁻¹² | 2·10⁻¹⁵ | 10⁻¹² |

**Size and convergence** (`sources/02-size-hand.txt`, `03-size-derived.txt`). Operations in the loop of tries, bytes of WebAssembly, and tries per sample:

| Circuit | by hand | derived | | bytes by hand | bytes derived | tries, both |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| a transistor that clips in its own feedback | 192 | 196 | +2 % | 4190 | 4220 | 3.408 |
| a fuzz of two germanium transistors | 208 | 215 | +3 % | 4374 | 4433 | 2.282 |
| a pair with a mirror | 363 | 378 | +4 % | 7052 | 7171 | 3.177 |
| a field-effect transistor as a resistor | 97 | 104 | +7 % | 2075 | 2141 | 2.000 |
| two field-effect stages | 220 | 233 | +6 % | 3924 | 4055 | 3.432 |
| a signal across all three, in both directions | 308 | 335 | +9 % | 7183 | 7415 | 3.428 |
| two triodes in a row | 259 | 290 | +12 % | 7490 | 7759 | 3.595 |
| two pentodes in turn | 207 | 227 | +10 % | 7041 | 7329 | 4.127 |

- **The number of tries is the same** to three decimals in all eight circuits, so the slopes are as good for Newton's method.
- **The loop has 2 to 12 % more operations.** Transistors cost the least and triodes the most, because the triode's slopes were simplified the most on paper.
- Speed was not measured. In this repository timed runs belong on the machine `uu`, not on a laptop.

What the prototype does not have: columns in error messages, most of the checks in 5.5, and `<=`.

## 10. Decisions

**D1. Derive the slopes instead of writing them.** *Status: proposed.* A different notation alone would leave the derivatives, which are a large part of the code and the part that is hard to check. The cost is the 2 to 12 % above. The alternative, a notation with hand-written slopes, keeps full control and every risk from section 4.

**D2. Infix as the only surface.** *Status: proposed, the reader's choice.* Reasons in 5.1. Shipping both would mean two ways to write the same law and two parsers to test.

**D3. A parser of our own, about 100 lines.** *Status: proposed.* The alternative is JavaScript syntax through acorn, which `front.ts` already uses for audio kernels. The JFET as such a kernel:

```js
function half(v, Vp) { 'use kernel'; return Math.max(v - Vp, 0) ** 2; }
function J(u, w, Idss, Vp, la, Is) {
  'use kernel';
  return [
    Idss / Vp ** 2 * (half(u, Vp) - half(w, Vp)) * (1 + la * Math.abs(u - w)),
    Is * (Math.exp(u / VT) - 1),
    Is * (Math.exp(w / VT) - 1),
  ];
}
```

It has real advantages: highlighting in every editor, almost no grammar to document, and a law that also runs as plain JavaScript. Against it:

- The ends, the parameter texts and the names of the currents have no place in a function. They would stay in tables, where they are today.
- The expression code in `front.ts` builds IR directly and is tied to state, knobs and early returns. To carry slopes and to run on numbers, it would first have to be split and written against `Arith`.

If the team prefers not to own a grammar, this is the fallback. Section 6 applies to it unchanged.

**D4. Not a chaining API** such as `u.sub(Vp).pos().sq().mul(B)`. *Status: proposed.* No parser is needed, and slopes can be derived behind it. But it reads left to right without precedence, so sums of products still need nested calls.

**D5. The reference simulator keeps its own laws.** *Status: required.* `test/reference.ts` shares no code with `src/`. If it read the same text, a wrong formula would agree with itself.

**D6. A follow-up to PR #140, not a condition for it.** *Status: proposed.* The PR's laws are correct as far as its tests and this comparison can tell. They are also the best test for this change: the prototype was checked against them.

## 11. Implementation plan

Start by reading, in this order: `apps/circuit/README.md`, `src/example.ts` (run it with `npm run -s example -w apps/circuit`), `src/devices.ts`, then `src/netlist.ts:733–847`. Then run the prototype: `ttmp/…/CTK-CIRCUIT-002…/scripts/01-try-laws.sh`.

**Phase 1: parser and checks.**
- Add `src/laws.ts` with the types of 8.1, a tokenizer with line and column, `parseLaws` and the checks of 5.5.
- Add `test/laws.test.ts`: precedence (`-x^2`, `a - b - c`, `2^-1`), an item that continues on the next line, and one case per refusal with its position.

**Phase 2: derivation.**
- Add `flowsOf` and the table of functions. Take the rules from the prototype, not its code style.
- Test every rule and built-in against central differences, with `NUMBERS`.
- Test one small law with an `Arith` on text, as in 6.3, so that a change in what is built is visible.
- Test the `null` cases: a law that ignores `w`, and a slope that is 0 at the tested point.

**Phase 3: switch over.**
- Add `src/laws/devices.ts` with the four laws.
- In `netlist.ts` use `law.params` in `check` and in `par`, and `flowsOf` in the stamp, which now skips a current that is `null`. In `devices.ts` use `flowsOf` in `slopesAt`, with a slope of 0 for a missing current.
- Delete `flows`, `VALUES`, the four parameter interfaces and `leak` in the same commit. `AGENTS.md` asks for no parallel old path.
- `Arith`, `NUMBERS` and `PLACES` stay.

**Phase 4: size, if wanted.**
- Compare the listings of the triode stage, derived and by hand, and look for identities that the optimizer misses. A rule in `passes.ts` helps every circuit; a special case in `derive` helps one device.
- Rules must keep exact results, as the comment at the top of `passes.ts` demands.

**Phase 5: devices from outside (optional, a decision of its own).**
- `opts.laws`, with the text of a law in the key from `structure()`. Otherwise two different laws of the same kind share one compiled kernel.
- A way to state trial settings and the limiter for Newton steps in the law, instead of `PLACES` and `tube()` by kind.
- `slopesOf` and `startOf` take the laws too.

**With each phase:** the README's section "Transistors, JFETs and tubes", a dated addition to the design document of CTK-CIRCUIT-001, the expected number of tests in `.gate.d/10-suites-packages.ts:59` (102 today), and the diary of this ticket.

## 12. Testing

| Question | Test |
| --- | --- |
| Does the text mean what it says? | trees and refusals in `test/laws.test.ts` |
| Are the slopes right? | every built-in and all four laws against central differences, on numbers |
| Are symbols and numbers the same law? | the existing tests over frequency (`circuits.test.ts:148`, `compile.test.ts:149`) |
| Is the physics right? | 24 circuits and the random stages against `test/reference.ts`, unchanged |
| Do the targets agree? | the existing comparisons, bit for bit |

A difference test needs some care. Use a step of about 10⁻⁶ of the voltage's size, compare against a limit that allows for rounding, and stay away from the corners of `abs`, `pos` and `if`, where the two sides have different slopes.

The *gate* is this repository's shared test scheduler. Its [user guide](../../../../../../tools/gate/docs/user-guide.md), chapters 1 and 8, comes before a first request. As `AGENTS.md` says, generated code may change in any way as long as programs stay correct. Size and speed are reported and not gated.

```bash
npm test -w apps/circuit                              # types, then every test, checks off and on
npm run gate -- test --base <where your branch began> # while working
npm run gate -- plan checkpoint --base origin/main    # which suites does the change reach?
npm run gate -- checkpoint --base origin/main --suites <those suites>   # before the pull request
```

This change stays inside `apps/circuit`, so a checkpoint narrowed to the suites it reaches is the right final verdict. It runs on x86-64 and AArch64.

## 13. Risks and open questions

**Risks**

- *A derived slope with few correct digits* in a law we have not seen. The difference tests find it, and a built-in function with a known slope fixes it.
- *A language that grows.* Loops, state, capacitances and temperature will be asked for. The boundary: a law is a set of currents as functions of the present voltages. What needs memory belongs to the netlist, as capacitors do now.
- *32-bit targets.* Shaders receive slopes as knobs computed in 64 bits, so the derivation does not run in 32 bits today. That changes if a nonlinear kernel is ever compiled for `f32x4`.

**To decide**

1. Infix, Scheme or JavaScript syntax (D2, D3)? This blocks phase 1 only; the recommendation is infix.
2. Are 2 to 12 % more operations per try acceptable, or should phase 4 come before phase 3 is merged? A timed run on `uu` would answer what it costs.
3. Are devices from outside wanted (phase 5)? It does not affect phases 1 to 4.

## 14. Reference

**Terms**

| Term | Meaning here |
| --- | --- |
| guess | the voltage at which a nonlinear part is replaced with a line |
| kernel | the compiled program for one circuit |
| knob | a number that can change without compiling again |
| law | the currents of a device as functions of its voltages |
| plane kernel | a kernel for the frequency analysis |
| slope | a partial derivative of a current, in siemens (amperes per volt) |
| stamp | to write a part's contribution into the equations |
| try | one iteration of Newton's method |

**Where to look**

| What | Where |
| --- | --- |
| the laws and their derivatives | `apps/circuit/src/devices.ts:97–233` |
| the JFET shown in section 1 | `apps/circuit/src/devices.ts:130–153` |
| `Arith`, `Flow`, `NUMBERS` | `apps/circuit/src/devices.ts:76`, `:91`, `:245` |
| the builder `Sym` | `apps/circuit/src/netlist.ts:58` |
| elimination and the choice of pivots | `apps/circuit/src/netlist.ts:235` |
| the stamp of a three-terminal part | `apps/circuit/src/netlist.ts:733` |
| the same part over frequency | `apps/circuit/src/netlist.ts:1162` |
| the operations of the IR | `apps/circuit/src/ir.ts` |
| the reference laws, without slopes | `apps/circuit/test/reference.ts:44` |
| a small hand-written parser with precedence | `apps/tensor/src/parser.ts` |
| an S-expression reader with positions | `apps/scheme/src/reader.ts` |
| the reasons behind `apps/circuit` | `ttmp/2026/12/23/CTK-CIRCUIT-001…/design-doc/01-a-netlist-becomes-straight-line-code.md` |
