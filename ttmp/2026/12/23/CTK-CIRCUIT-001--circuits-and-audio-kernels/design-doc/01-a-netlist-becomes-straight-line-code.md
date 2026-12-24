---
Title: A netlist becomes straight-line code
Ticket: CTK-CIRCUIT-001
Status: review
Topics:
    - frontend
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/src/netlist.ts
      Note: Stamps, order of elimination, pivots
    - Path: repo://apps/circuit/src/levels.ts
      Note: Where each value runs
    - Path: repo://apps/circuit/src/lower.ts
      Note: One emitter for one, two and four lanes
    - Path: repo://apps/circuit/src/algebra.ts
      Note: exp, log and sin over an abstract arithmetic
ExternalSources: []
Summary: Why the simulator runs once on symbols, why values are placed by rate and not by annotation, and why the kernel brings its own exponential.
LastUpdated: 2026-12-24T04:52:55.468254000Z
WhatFor: The reasons behind apps/circuit
WhenToUse: Before changing the front end, the levels or the lowering
---

# A netlist becomes straight-line code

## Summary

`apps/circuit` runs a circuit simulator's algorithm once, on symbols, and keeps the arithmetic. The result is one block of values without control flow. Each value is placed by how often it can change, and one emitter writes it for five targets.

## The problem

A simulator writes one equation per node, then solves the system for every sample, and for a circuit with diodes several times per sample. Almost all of that work has the same outcome every time: which entries are zero, which unknown is eliminated next, which row to pivot on. In a page, a dense solver in JavaScript takes a third of a second for a second of sound through a pedal with thirteen unknowns. A knob that moves or a map with one solution per pixel asks for hundreds of those.

## Decisions

**Run the elimination on symbols instead of writing a sparse solver.** The wiring is known when compiling, so every loop over parts, rows and columns runs then. What is left has no index and no branch, which is what a shader, a SIMD lane and a worklet want. The price is code that grows with the circuit: about 4 KB for thirteen unknowns.

**Choose the order of elimination by rate.** An operation inside Newton's loop runs about three times per sample, one at the knob level once per block. So the cost of a pivot is the number of pairs it touches, weighted by the rate of the fastest member. That leaves the diodes' voltages for last, and it finds by itself the small system that a person derives by hand.

**Check pivots at compile time, by samples.** A numeric solver compares magnitudes as it goes. Here each entry carries its value at twelve settings, and a pivot has to be large within its row or its column at all of them. That is evidence, not proof: a circuit can be made that is singular at a thirteenth setting. The tests turn every knob to both ends for this reason. The slopes of a small signal are the hardest case, because they run over eleven decades, and they are tried over all of them.

**Place values by the rate of their leaves, without annotations.** An IR with one block makes this a single walk. A value that Newton's loop does not need for its own exit moves behind the loop.

**Bring `exp`, `log` and `sin` along.** They are written once over an abstract arithmetic. The interpreter runs it on numbers, the printer on text, the lowering on a Mid builder. So all targets perform the same operations in the same order, which makes the tests exact: a difference of one bit is a bug. It also gives SIMD lanes an exponential, which WebAssembly has no instruction for.

**Let a lane that is done repeat itself.** With two circuits in two lanes, one can need more tries than the other. The finished lane keeps its guess, so its last try repeats and it ends with the bits of a scalar run.

**Make resistor currents unknowns for 32-bit targets.** As a conductance, 1 Ω beside 1 MΩ takes the digits of its neighbour. On a tone control with three knobs the error of 32-bit lanes was 3 % before this and 5 parts in a million after, with the same number of operations.

**Give a part with three ends two voltages and up to three currents.** The voltages are those from the control to the other two ends. In them, a transistor, a JFET and a tube have the same shape: a main current, and a current from the control to each end. One stamp serves them all, and a new device is a function that returns currents and slopes.

**Give each curve a rule for its steps.** Newton's method goes in circles where a curve bends sharply within one step. A junction takes the diode's rule on each of its two voltages. A tube conducts well a few volts above its cathode and not at all below it, so a step may quarter the plate voltage and not more, and it stops once at 1 mV on the way below 0 V. While triodes took the plain step, 104 of 2,000 random stages had samples for which 80 tries were not enough. Now none has.

**Write the laws of the devices once, over an arithmetic.** On symbols they become part of the loop. On numbers they give the slopes that a plane kernel needs. The reference simulator in the tests has its own version of the laws, without slopes: it measures them by differences.

## Alternatives

- *Generate code per part and call a solver.* Smaller code and no compile-time search, but a call and a loop for every try, and nothing for shaders.
- *Compile through apps/js.* Its subset is JavaScript as programs use it. A kernel needs less (no objects, no calls) and more (rates, lanes), so `front.ts` is a small checked subset of its own.

## Open

- A device has one set of trial settings for its pivots, chosen where such parts work: at rest, hard on, hard off and turned around. A part with unusual numbers may need others.
- Pivot checks at twelve settings can be too strict for circuits near instability. None of the examples is refused.

## 2026-12-24: laws as text

The last two decisions on devices changed with [CTK-CIRCUIT-003](../../../24/CTK-CIRCUIT-003--device-laws-in-two-syntaxes-with-derived-slopes/design-doc/01-one-tree-two-syntaxes-three-slopes.md). A new device is a text and no longer a function that returns currents and slopes: the slopes are derived. The trial settings for pivots and the rule for the steps are part of that text, and a part can bring a law of its own.
