---
Title: Research program and coverage matrix
Ticket: CTK-REPRO-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/query/src/compile.ts
      Note: Stage pipeline precedent
    - Path: repo://apps/scheme/test/chibi/coverage.tsv
      Note: Stored observation baseline
    - Path: repo://packages/toolkit/src/index.ts
      Note: Public toolkit surface
    - Path: repo://ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/scripts/01-probe.mjs
      Note: Corpus inventory
ExternalSources:
    - https://docs.racket-lang.org/guide/languages.html
    - https://docs.racket-lang.org/turnstile/
    - https://docs.racket-lang.org/redex/
    - https://futhark-lang.org/
    - https://cs.brown.edu/~sk/Publications/Papers/Published/mgbcgbk-flapjax/paper.pdf
    - https://souffle-lang.github.io/
    - https://sicp.sourceacademy.org/chapters/5.5.html
Summary: "Which compiler abstractions survive a change of architecture?"
LastUpdated: 2026-12-13T20:42:53.381755508-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Research program and coverage matrix

**CTK-REPRO-001 · research plan · source revision 5490a1b**

A compiler takes a program with a defined meaning and produces another representation of that program. A compiler toolkit succeeds when its users can change how a compiler represents, transforms and executes the program while retaining a practical way to explain its meaning. Five experiments test five different points where that promise might fail.

The companion volumes are Automata, Nanopass Scheme, Hosted miniKanren, Halide and Equality Saturation. Each ticket index links back to this program. Begin with the automata ticket. It has an exact equivalence check and a small input language. Read the Scheme ticket next. It places much stronger demands on the design because a working compiler already exists and provides a demanding comparison. The other three projects can proceed independently.

## 1. What counts as a reproduction

The unit of study is one published technique and a behavior that someone else can check. A domain-specific language (DSL) supplies the operations of a particular problem. An intermediate representation (IR) makes selected properties of those operations explicit for a compiler. A pass changes one representation. A lowering translates into a representation closer to execution. An oracle is an independent source of expected observations.

For instance, the automata project asks whether a sequence of symbols ends in `ab`. The source expresses a language, an intermediate machine tracks several possible states, and the final machine tracks one state. State numbers can change during minimization. Acceptance of a word cannot. The equality-saturation project instead changes how optimization choices are stored. Its final expression must have the same integer result even when two valid implementations have different costs.

Each guide fixes its own input domain. The cross-project comparison covers only those domains, the specified reference versions and the recorded fixtures. The experiments reproduce computational ideas. Racket's reader, macro expander and module system are separate subjects, as explained in the [Racket language guide](https://docs.racket-lang.org/guide/languages.html). No result here establishes general Racket compatibility.

```text
reference language + pinned examples
               |
     independent observations
               |                       same input
               v                           |
        compare semantics <--- CTK stages and execution
               |                           |
          first mismatch             work and cost data
               +-------------+-------------+
                             v
                coverage matrix with evidence
```

An experiment can show that a toolkit facility is an awkward fit even if every example passes. Record the smallest operation that required extra machinery, the simpler route tried and the cost of keeping that code local. An unsuccessful optimization with unchanged results is useful evidence.

## 2. The research coverage matrix

Read each row as a question with a concrete next measurement. **Existing** means repository code demonstrates an adjacent capability. **Probe** means a small script measured the stated property only. **Proposed** means no reproduction result has been recorded. A complete row will link a revision, corpus, reference result, Gate verdict and discrepancy report. No child currently claims that status.

| Ticket | Existing facility and probe | Missing evidence |
|---|---|---|
| CTK-AUTOMATA-001 | Graph traversal sees three reachable nodes in both machines | Labels change acceptance. Prove the compiled language by product search. |
| CTK-NANOPASS-001 | Scheme Core exposes a lambda with two captures | Preserve observable order across a sequence of restricted grammars. |
| CTK-MK-001 | A dataflow intersection retains a fact only on agreement | Elide safe checks and keep cyclic unification unsatisfiable. |
| CTK-HALIDE-001 | A schedule edit rebuilt three plans from one domain calculation | Compare actual pixel results, producer work and scratch lifetimes. |
| CTK-EGRAPH-001 | Greedy pass order produced one or two shifts | Retain both choices, restore congruence and extract the lower cost. |

The second matrix records where to look for a reusable abstraction. **P** is the primary experiment, **S** a secondary use in the design, and **–** outside the question. The columns are automata, Nanopass, miniKanren, Halide and equality saturation in that order. These are research priorities, not pass rates.

| Capability | A | N | M | H | E |
|---|---|---|---|---|---|
| Graphs with domain-specific edges | P | – | S | S | P |
| Explicit intermediate languages | S | P | S | P | S |
| Lexical identities and scope | – | P | P | – | – |
| Fixed points and dataflow | S | – | P | – | P |
| Execution order as a choice | – | S | P | P | – |
| Cost and alternative selection | S | – | – | S | P |
| Tracing choices to source | S | P | S | S | P |
| Reuse after changing one input | – | S | – | P | S |

Update the first matrix when evidence changes. Keep the second as the record of intent. For example, if e-graph extraction needs to explain which equivalence justified a replacement, compare its evidence with the source mapping needed when two automaton states merge. Only propose shared provenance support when both need the same operation. A list of source locations alone would lose the equality proof.

### Remaining research catalogue

The following directions retain the larger program without creating a second set of implementation tickets. Each has a distinct criterion for deciding whether it adds coverage.

| Subject | One experiment | What it would teach |
|---|---|---|
| [Turnstile](https://docs.racket-lang.org/turnstile/) | Elaborate typed lambdas into an untyped core | How binding and type rules interact during expansion |
| [Redex](https://docs.racket-lang.org/redex/) | Enumerate one-step reductions of a small calculus | Whether a relation can describe several valid next states |
| [Futhark](https://futhark-lang.org/) or Accelerate | Fuse array map and reduction with shape checks | Whether a legality analysis survives parallel lowering |
| [Flapjax](https://cs.brown.edu/~sk/Publications/Papers/Published/mgbcgbk-flapjax/paper.pdf) | Apply a timestamped stream of changes to an event graph | How to preserve ordering and avoid inconsistent updates |
| [Soufflé](https://souffle-lang.github.io/) | Compile transitive closure using only newly discovered tuples each round | What recursive evaluation adds to the query planner |
| [SICP chapter 5](https://sicp.sourceacademy.org/chapters/5.5.html) | Emit the chapter's instruction sequences directly from CTK | How register needs and preservation compose across expressions |

The SICP distinction matters. `apps/scheme/README.md:3-13` already demonstrates compiling a Scheme program that contains the book's compiler and its machine. A direct CTK instruction-sequence compiler would make register allocation and sequencing inspectable as CTK stages.

## 3. Read the repository by responsibility

An intern should start with `packages/toolkit/README.md` and run through the `scale` example on paper. A function builder creates operations, a rule replaces a multiplication and a trace links the result to the original expression. Then read `packages/toolkit/docs/guide.md` sections 2, 6, 9, 13 and 15, followed by the decisions in `packages/toolkit/docs/design.md`. The latter records design history. Use the guide and public entry point for current signatures.

- `packages/toolkit/src/index.ts:28-66` exposes `tk.ir`, `tk.rules`, `tk.pass`, `tk.analysis`, `tk.lower` and `tk.graph`. An operation's `eval` gives meaning to its operands. A domain algorithm that operates on a whole graph can instead be a named stage.
- `packages/toolkit/src/stages.ts:33-83` stores dependency names, values and versions. Set a new value to tell the graph that an input changed. Mutating a cached object silently will not advance the input version.
- `apps/query/src/compile.ts:97-103` illustrates an actual application. It clones a logical module before applying rewrites, preserving the preceding stage for comparison. `apps/query/src/lower.ts:22-34,88` shows where physical operator selection becomes an executable plan.
- `apps/tensor/src/ir.ts:91-147` and `apps/tensor/src/schedule.ts:90-149` give different representations to expressions and scheduled kernels. This precedent matters when the physical order of execution can change.
- `apps/scheme/src/index.ts:11-31` exposes reading, expansion, lowering, instantiation and decoding. Mid is the shared lower-level program representation here. A relation or a cyclic set of equivalent terms need not be encoded as Mid instructions to be a useful compiler experiment.

Use npm workspaces and erasable TypeScript. Reuse existing packages through their exported names. Keep executable examples and test fixtures in the application once implemented. A ticket is the home of research material. The Gate workspace definitions in `.gate.d/10-suites-packages.ts` deliberately keep ticket folders out of ordinary test inputs.

## 4. A controlled comparison on one language

A language change introduces too many explanations for a measurement difference. Hold the front end, runtime, observation and backend fixed when comparing architectures. Nanopass is a way to organize transformations. Continuation-passing style (CPS) represents the rest of a computation as an explicit argument. Administrative normal form (ANF) names intermediate results so operations have simple operands. A compiler organized as nanopasses can produce either form.

```text
        same Scheme source and module map
                     |
                  read, expand
                     |
                resolved Core
            /          |          \
     direct lower   small passes   later CPS experiment
            |        including ANF       |
            |          |                 |
            +------ shared Mid interface-+
                       |
              same runtime and observer
```

Start with the direct and small-pass columns. Consider `(if p (f x) (g y))`. A normalization pass can assign the predicate a name, but the two calls must remain in their respective branches. Expansion already converts programs that use `%capture` in `apps/scheme/src/continuations.ts:3-25`. Tag those programs separately, since direct lowering can receive an already converted form. An always-CPS implementation would pass the same continuation to either selected call. This gives a concrete control-flow example for a future comparison. Native and Wasm comparisons belong in separate result columns when the necessary runtime services are available.

The checked-in `apps/scheme/test/chibi/coverage.tsv` contains **1,240 distinct passing observations from 1,106 enclosing forms**. The parent probe counted the rows. The repository's `apps/scheme/test/chibi/whole.ts:11-24` executes one program, decodes during the observer callback and checks sequence length. The six observations beginning at form 1099 show why running each expression in isolation is unsound. Mutating one pair changes later observations. These are historical reference results. The research pass has not yet run the corpus.

## 5. Evidence protocol and acceptance

Use one record per combination of input, compiler configuration and execution target. Prefer plain records in each ticket until a second consumer actually needs a shared reader. The following pseudocode describes the reporting contract. It does not introduce a new test runner.

```text
for fixture in pinned_manifest:
    expected = fixture.reference_observations
    for configuration in applicable_designs(fixture):
        artifact = compile(fixture.input, configuration)
        actual = observe(artifact, fresh_runtime())
        difference = first_difference(expected, actual)
        record(revision, fixture.id, configuration,
               expected.count, actual.count, difference,
               stage_counts, work_units, output_size)
        if difference exists:
            save smallest reproducer and first divergent stage
```

A complete report distinguishes an unsupported input, a missing result, an extra result and a wrong result. Preserve answer multiplicity in miniKanren. Preserve pixel coordinates in Halide. For automata retain the shortest word witnessing a difference. Compute correctness before drawing any performance conclusion.

Measure construction and optimization separately from executing a compiled artifact. Use the repository's `tools/bench/uu.sh` timing protocol for elapsed performance. Separate cold builds from reuse and keep target, input, toolchain, passes and raw samples with every claim. Compare paired runs on the same inputs and report spread. If variability hides a difference, report that outcome. Queue time belongs in a separate field. Structural counts such as table cells, predicate checks or expression nodes are deterministic and do not imply elapsed speedups.

Record engineering cost too. Count application-specific operations, repeated traversals and new public toolkit symbols. Explain the hardest transformation and include the smallest code fragment showing why a simpler existing API was insufficient. Never reward a smaller line count obtained by moving domain semantics into opaque attributes.

### How to start and how to finish

1. Read the child example, its `sources/01-reading.md` notes and `scripts/01-probe.mjs`. From the repository root, run `node --conditions=ctk-source TICKET/scripts/01-probe.mjs` after replacing `TICKET` with that ticket's directory. The recorded observations are in `sources/probe.txt`.
2. Reproduce the reference example and pin the reference revision, input and expected observation before changing compiler code. Keep optional Racket, Halide or Rust reference generation separate from offline suite execution.
3. Add the application and its Gate suite or extend the existing workspace. Read `tools/gate/docs/user-guide.md` chapters 1 and 8 and `tools/gate/docs/playbook-feature-tests.md`. Use ticket-local configuration for new work and move required suites into the shared configuration before landing.
4. Record the actual branch start as `BASE`. Use `npm run gate -- plan test --base "$BASE"`, then `npm run gate -- test --base "$BASE"`. At a milestone use `npm run gate -- checkpoint --base "$BASE"`. Record the request IDs and both check modes. Follow the repository's narrowed checkpoint rule for app-only changes.
5. Update the matrix with the measured domain, discrepancies, source revision and a clear recommendation. Keep the original hypothesis visible even when results contradict it.

### Later

- Try the CPS column after the Nanopass branch has stable observations, so a runtime change cannot confound the comparison.
- Open tickets for the remaining catalogue when a result would resolve a specific unanswered capability question.
- Add shared infrastructure only after the same missing operation has been demonstrated by two named clients. No new core API is required to start these five studies.
