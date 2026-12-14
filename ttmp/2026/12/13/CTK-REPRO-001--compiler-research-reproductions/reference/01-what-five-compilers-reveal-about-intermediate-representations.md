---
Title: What five compilers reveal about intermediate representations
Ticket: CTK-REPRO-001
Status: active
Topics:
    - tooling
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/automata/src/table.ts
      Note: Equivalence and minimization
    - Path: repo://apps/egraph/src/saturate.ts
      Note: Equality saturation
    - Path: repo://apps/halide/src/algorithm.ts
      Note: Interpretation of pixel operations
    - Path: repo://apps/minikanren/src/ground.ts
      Note: Open variables at a join
    - Path: repo://apps/scheme/src/nanopass/pipeline.ts
      Note: Verified Core boundaries
    - Path: repo://ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/scripts/04-replay.mjs
      Note: Cross-study observation protocol
    - Path: repo://ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/sources/replay.json
      Note: Measured stage counts
ExternalSources: []
Summary: "Measurements and design decisions for five compiler studies built with the public CTK library."
LastUpdated: 2026-12-13T21:18:36.318229979-05:00
WhatFor: "Learn how a choice of intermediate representation affects correctness, incremental recomputation and measured work."
WhenToUse: "When reviewing the reproductions or considering an addition to the shared toolkit."
---

# What five compilers reveal about intermediate representations

A recognizer accepts `ab` and rejects `ba`. Exchange the labels on its transitions and the answers reverse. The two machines have exactly the same reachable states, edges and traversal order. A graph algorithm given only those facts has no way to tell which language the recognizer accepts.

This small experiment identifies a central problem in compiler design. An intermediate representation records information that later transformations require. A general graph library can answer reachability questions about the two machines. A compiler that also needs to answer questions about recognition must preserve the labels somewhere. Moving all the information into one generic representation would make it harder to see which algorithms depend on which facts.

We implemented five compiler studies in **compiler-toolkit**, a TypeScript repository whose applications share a library of compiler construction operations. The studies compile regular expressions, transform the intermediate language of a working Scheme compiler, specialize relational queries, schedule an image computation, and search sets of equivalent arithmetic expressions. They make it possible to examine a concrete engineering decision in five settings. When does a representation belong in the common library, and when should it stay in the compiler that understands its semantics?

> [!summary] Three results
> - The stage graph supported all five experiments without a change to the toolkit package. It cached computations over very different kinds of intermediate data.
> - The Scheme experiment introduced 29,907 expression occurrences in the full Chibi program. Both paths reached the same count of Mid values and matched all 1,240 ordered observations.
> - Equality saturation tied the strongest greedy pass at 57 nodes on the first 17 expressions. It then beat the better of two grouping strategies on 18 of 126 sparse bilinear forms. The choice of workload determined which optimization opportunities were visible.

This report follows the implemented source from input to observation. Every study has an application, a reproducible example, a reference outside the new algorithm and at least one case on which a plausible simplification fails. The results apply to the domains described here. They do not establish general compatibility with Racket, Halide or Rust's egg library.

## 1. The experiment and its units of evidence

A compiler maps a source program to an artifact that can be executed, inspected or transformed again. A compiler for a regular language can emit a transition table. A relational compiler can emit a set of instructions that traverse alternative substitutions. Both produce executable artifacts even when no native instruction is emitted. In each case the useful question is whether the target preserves the meaning of the source.

To make that question precise, first choose an observation. For a recognizer this is a Boolean for each complete input word. For a Scheme program that can mutate objects and signal conditions, an observation can be a sequence of values and raised-condition indicators taken at specific instants. An expression optimizer can change both the operator spelling and the number of instructions, provided it preserves the arithmetic result.

If P is the source program and x is an admissible input, the ideal obligation is that observing compiled P on x gives the same result as observing P under its specified semantics. Finite tests establish this claim only for the cases exercised. A proof about a transformation can have a broader domain. The automata study supplies an example of each kind of evidence within one compilation.

| Study | Input | Executable or inspected result | Independent comparison |
|---|---|---|---|
| Automata | Regular expression over literal tokens | Deterministic transition table | Racket automata-lib |
| Nanopass | Expanded Scheme with resolved names | Checked Core passed to the existing Mid lowerer | Pinned Chibi observations |
| miniKanren | Finite relational goals | Search instructions with checked or specialized unifications | Hosted miniKanren in Racket |
| Image scheduling | Two integer pixel functions and a placement | Serial plan with explicit intermediate regions | Halide 21 and a direct nine-pixel sum |
| Equality saturation | Pure signed 32-bit expression | Extracted expression in the original toolkit IR | Rust egg cost and independent modular evaluation |

The last column answers different questions. Rust egg can corroborate an extracted cost while sharing the same incorrect equation. Independent arithmetic checks are needed to detect that error. Conversely, an arithmetic check can show that a rewritten expression still produces the right value without telling us whether the optimizer missed a cheaper candidate. Combining these two observations gives much more information than either alone.

### A fixed comparison boundary

The starting repository revision was `5490a1b`. It included a Scheme compiler that already passed the entire pinned Chibi corpus. The five implementation branches began at `532e962`, which added the research guides and preliminary probes. Those preliminary probes measured small properties of the public API. They are distinct from the application tests discussed below.

The applications are private npm workspaces. The published package is `@go-go-golems/compiler-toolkit`. TypeScript and Node resolve the toolkit through the `ctk-source` export condition during workspace development. Building against the sources in the same checkout matters for an experiment about a library. Otherwise an unreported difference between an installed release and the source being read could explain an apparent missing feature.

Four applications are new. The Scheme work extends `apps/scheme` because the experiment needs the actual expander, runtime and observation harness. The parent study, `CTK-REPRO-001`, adds a cross-application experiment that edits compiler inputs and records which stages run again. In total there are six implemented research tickets.

### A small set of common abstractions

The public library entry point is `packages/toolkit/src/index.ts`. Three abstractions recur throughout this report.

A **stage graph** names a computation and the computations on which it depends. A stage can return an ordinary TypeScript record, a function, a program or another structured result. Reading a stage evaluates the dependencies whose current values it needs. A later read reuses those results until one of the relevant versions changes.

An **operation** defines the inputs and attributes of a particular kind of value. An operation such as addition has two inputs. A pixel read in the image compiler has no value operands and has two integer attributes specifying its offset. An optional evaluation function gives a way to interpret the operation in a supplied context. The expression language can therefore be executed before lowering it to another representation.

A **graph view** exposes a collection of nodes, an entry and a successor function to traversal and dataflow algorithms. The underlying nodes keep their application-specific fields. For instance, the view of a relational query exposes both continuations of a choice to the solver, while the original instruction still records the order in which those continuations should be explored.

```mermaid
flowchart TD
  S[Source program] --> C[Compiler stage graph]
  C --> D[Domain representation]
  D --> V[Graph view]
  V --> A[Traversal or dataflow]
  A --> P[Decisions at source nodes]
  D --> L[Lowering]
  P --> L
  L --> O[Observable execution]
  R[Independent reference] --> J[Comparison]
  O --> J
```

The diagram displays two different graphs. The arrows from the source down to execution describe dependencies during compilation. A domain representation can itself contain cycles. A loop inside a state machine has no reason to create a cycle among the compiler stages that constructed the machine. The stages can stay acyclic while a solver inside one stage follows a cyclic graph to a fixed point.

The actual implementation of cached stages is short enough to inspect directly. In `packages/toolkit/src/stages.ts` a node records its value, version and the dependency versions it last observed. A stage that was computed once can be read many times. A caller that replaces a named input with `set` changes the value's version. A caller that edits an already returned object in place has bypassed that mechanism. The examples therefore treat completed stages as immutable inputs to their successors.

## 2. Compiling a language of token sequences

A regular expression specifies a set of finite words. The input language in `apps/automata` has empty language, empty word, literal token, alternation, concatenation and repetition. These six constructors suffice to express the suffix question that opened the report. The implementation represents a token as a whole string. A word is a sequence of tokens. A one-token word containing the empty string is distinct from a word containing no tokens.

The [Racket Automata manual](https://docs.racket-lang.org/automata/index.html) defines a richer language over match patterns. It describes the acceptance condition succinctly as “after consuming every element of i.” That phrase determines where the result is observed. A recognizer for words ending in `ab` must reject `aba` even though it visited an accepting state after the first two symbols.

The library example can be run from the repository root with `npm run example -w apps/automata`. The source is constructed with typed functions.

```js
import { alt, compile, lit, seq, star }
  from '@go-go-golems/ctk-automata';

const a = lit('a'), b = lit('b');
const source = seq(star(alt(a, b)), seq(a, b));
const graph = compile(source, ['a', 'b']);
const accepts = graph.get('accepts');
accepts(['a', 'a', 'b']); // true
accepts(['a', 'b', 'a']); // false
```

The source shares the objects a and b between its prefix and suffix. This is convenient for a programmer. During compilation those objects occur in different contexts. A path through the prefix must be able to repeat, whereas the suffix must lead to the final state. Compiling each object once and connecting a single shared exit to both continuations could admit paths excluded by the expression. The constructor builds a fresh fragment per occurrence and records its path in the source tree.

### From syntax to nondeterminism

A nondeterministic machine can take several different paths through a word. The word is accepted when at least one path consumes all of it and reaches a final state. The construction in `apps/automata/src/regex.ts` gives each fragment an entry and an exit. A literal consumes a token when it moves from entry to exit. An epsilon transition consumes nothing. Concatenation connects fragments with an epsilon transition. Alternation and repetition introduce choices.

The suffix expression contains four literal occurrences. Each contributes two states. Alternation contributes an entry and an exit, as does repetition. Concatenation reuses the fragment boundaries. The resulting twelve states can be counted directly from the source. Counting occurrences rather than object identities explains how two literal objects give rise to eight literal states.

For a set of states S, its epsilon closure contains every state reachable from S without reading a symbol. The closure of a set containing an entry to a repetition can include both the beginning of another repetition and the exit. A repetition of a nullable expression can even traverse a cycle without consuming any input. The implementation iterates a set and inserts newly discovered states. A state already in the set cannot cause another visit to itself.

```text
close(S):
    seen = set(S)
    for each member q of the growing set seen:
        for each epsilon edge q -> p:
            insert p in seen
    return seen

advance(S, token):
    destinations = all labeled successors on token from S
    return close(destinations)
```

To establish correctness, consider any prefix. Before a symbol is read, the initial closure represents every possible run on the empty prefix. Suppose the current set represents all runs on a prefix w. A run on w followed by a token a must take an a edge from one of these states and may then follow epsilon edges. That is exactly the definition of advance. Induction gives the set of possible final states for every input word.

### Four reachable sets and three distinct futures

A deterministic machine replaces a set of possible states with a single row number. `determinize` sorts each newly discovered set of integer IDs, builds a canonical key and allocates a row only if the key is new. This turns the unbounded number of possible prefixes into a finite number of rows. In the worst case there are exponentially many subsets. The implementation allocates the reachable ones and records them in `dfa.subsets`.

The suffix example reached four rows. Minimization reduced the number to three. To understand why another reduction is possible, ask what a continuation of the input can reveal. Different sets of implementation states may accept exactly the same remaining suffixes. Their histories differ but every future observation is equal.

The implementation in `apps/automata/src/table.ts` first computes reachability using `tk.std.depthFirst` over a view of the rows. Then it partitions reachable states according to acceptance. Inside each group, it computes a signature consisting of the destination group for each symbol in alphabet order. Different signatures require a split. It repeats until no group splits.

Each split is a deduction about the language. If two states have different acceptance flags, the empty suffix distinguishes them. If reading a takes them to groups already known to differ on a word w, then the word formed by prepending a to w distinguishes the original pair. Each proper split increases the number of groups, which is bounded by the reachable row count. At stability, states in the same group agree about acceptance and move to the same groups for every token. Induction on the length of a remaining word establishes their equivalence.

| Row | Meaning after a prefix | Read a | Read b | Accept at end |
|---|---|---|---|---|
| 0 | No relevant suffix | 1 | 0 | No |
| 1 | Last token was a | 1 | 2 | No |
| 2 | Last two tokens were ab | 1 | 0 | Yes |

Starting from row 0, `aab` visits 1, 1 and 2. The three rows are minimal. The empty suffix separates row 2 from each rejecting row. The one-token suffix b separates rows 0 and 1. This last argument establishes a lower bound. An implementation that used fewer than three deterministic states would have to conflate two prefixes that a future observation can distinguish.

```mermaid
stateDiagram-v2
  [*] --> q0
  q0 --> q0: b
  q0 --> q1: a
  q1 --> q1: a
  q1 --> q2: b
  q2 --> q1: a
  q2 --> q0: b
  note right of q2
    Accept if input ends here
  end note
```

### A witness is a useful compiler diagnostic

The comparison function `distinguish(left,right)` explores pairs of states. The starting pair represents the empty word. Each edge consumes the same token on both sides, using the actual column mapping of each table. The first pair with different acceptance flags shows that a word leading to that pair is a counterexample. Breadth-first search and a predecessor record per pair recover a shortest one.

There are at most as many pairs as the product of the row counts. If the search terminates without a mismatch, the tables agree on all words, including words longer than any in the test corpus. The return value `null` means no witness. An empty array means the initial states already differ. A caller that checked only the length of the returned array could lose the most direct possible counterexample.

We also compared six expressions against Racket's `automata-lib` at revision `6abe851b`. The fixture contains every binary word from length zero through five. There are 1 + 2 + 4 + 8 + 16 + 32 = 63 such words. Length five includes two complete repetitions of ab followed by a partial one. The six expressions supply 378 independently generated answers. Both the original deterministic table and its quotient were compared against those answers.

One test swaps the column labels without moving the cells. Another determinizes with the alphabet order reversed and moves the data accordingly. Only the first changes the language. This pair of tests demonstrates exactly which information is lost when a compiler exposes only a graph of successor IDs to a general algorithm. The graph view is sufficient for reachability, while the comparison must still read the original alphabet and labeled transitions.

### A second client that observes more than acceptance

Suppose we use the same compiler for lexical analysis. A rule for the keyword `let` and a rule for identifiers can both accept the same prefix. The client now needs the name of the winning rule and the end position. If it sees `letter2`, choosing the first accepting state of the keyword machine would emit a spurious keyword. If two accepting rows are equivalent for membership but have different actions, merging those rows would lose the distinction between the two token types.

The `lexer(rules, alphabet)` pipeline in `apps/automata/src/lexer.ts` builds one graph with an entry shared by the rules. Each rule has a distinct exit. Subset construction retains those exits. The output of a row is the first rule whose exit occurs in the row's subset. The initial partition for minimization now distinguishes output IDs as well as acceptance. The refinement loop itself is unchanged. An ordinary recognizer simply omits the output array.

The scanner keeps the most recent accepting offset while attempting to advance. A later acceptance always supersedes an earlier one because it represents a longer match. Rule priority resolves ties at a single offset. If an attempted continuation fails, scanning resumes from the last accepted offset. A nullable rule is rejected during determinization because a match must advance. Half-open spans refer to the indices of the supplied token array.

The scanner test verifies the quotient directly. For every original row, the output must agree with the output of its quotient row. For every symbol, mapping the successor to its class must give the same result as following the quotient transition. Together these properties imply equal outputs after every prefix by induction on prefix length. A test of acceptance alone would miss a changed token classification.

A separate generated test in `test/lexer.test.ts` enumerates all expression trees through two constructor levels. Four leaves give 4 + 4 + 2 × 4² = 40 expressions at depth at most one. Substituting 40 for the child count gives 3,244 at depth at most two. Every parent can now occur with every possible immediate child kind. A tree at this depth has at most four leaves. Comparing the generated machines with anchored JavaScript regular expressions on all 31 binary words through length four gives 100,564 finite comparisons. The independent product search checks the quotient of every generated DFA. A final family member must remember the eighth symbol from the end and retains all 256 bit histories.

The column table is still dense, the alphabet is finite and the scanner retains its input for backtracking to a token boundary. Repeated failed lookahead can cause quadratic scanning time even though each table step takes constant time. The experiment establishes a reusable lexer for explicit token alphabets. It leaves arbitrary Racket predicates and bounded-memory streaming open.

## 3. Nanopass inside a production Scheme compiler

The automata study could choose every representation from the beginning. The Scheme study starts with a working compiler and a much larger constraint. The checked-in implementation matches the 1,240 observations of a pinned Chibi R7RS-small program. An architectural experiment that immediately discarded the existing frontend, runtime and corpus would make it difficult to tell whether a changed result came from the new representation or an unrelated difference in language support.

The [Nanopass paper by Sarkar, Waddell and Dybvig](https://www.cs.tufts.edu/comp/150FP/archive/kent-dybvig/nanopass.pdf) describes organizing a compiler into passes between closely related languages. The [Racket framework](https://docs.racket-lang.org/nanopass/index.html) supports explicit grammars, grammar extensions and pass definitions. The method is useful when a programmer can state what a transformation has made true and can rely on that fact in its successors.

CTK's version uses one existing TypeScript union for the grammar of expanded Scheme. Each successful check produces a value indexed by a stage name. A transformation has an input and output type such as `Checked<'L1'>` and `Checked<'L2'>`. The tags tell TypeScript which transformation may be called next. The verifier establishes what those tags mean. This is an experiment in progressive restrictions of one language. It does not implement Racket's macro facility for generating transformations across arbitrary grammars.

### The control and the new route

Consider the Scheme expression below. The inner procedure captures x and adds its parameter y. Applying the procedure to 2 gives 42.

```scheme
(import (scheme base))
(let ((x 40))
  ((lambda (y) (+ x y)) 2))
```

The reader produces **datums**, structured representations of the source forms. The expander resolves the names, expands macros and supplies the library code required by the program. The result is a representation called Core. Core separates the main expression from a table of procedure bodies. A lambda expression inside another expression holds the number of its procedure. Visiting the main expression recursively does not visit the bodies in that table.

Looking at the example after expansion illustrates the amount of information that a transformation must retain. The program has 58 procedures at the inspected revision. Procedure 0 takes parameter y and captures both x and a library binding called `%wide-+`. The latter is held in a cell. A cell is a storage location. Copying its present contents into a new binding could disconnect the procedure from subsequent updates of that location.

The production compiler has a facility for captured continuations. A continuation describes the computation to perform when a procedure produces its result. If the source program can capture this return path, `apps/scheme/src/continuations.ts` converts it into a value that can be saved and invoked. The entry to the new pipeline lies after this conditional conversion. Both routes therefore see the same decisions about continuation conversion. An experiment comparing two different calling conventions would need to start earlier.

```mermaid
flowchart TD
  I[Program and module map] --> R[Read and expand]
  R --> C[Resolved Core]
  C --> Direct[Production path]
  C --> A[L0 check scopes and identities]
  A --> B[L1 normalize sequences]
  B --> D[L2 name complex predicates]
  D --> E[L3 name operator and operands]
  Direct --> L[Existing Mid lowering]
  E --> L
  L --> VM[New instance and Scheme services]
  VM --> O[Observe values and conditions in order]
  O --> J[Compare with pinned Chibi events]
```

The two APIs are `compile` and `compileNanopass` from `@go-go-golems/ctk-scheme`. They return the ordinary compiler result, including the program and the operations for instantiating and running it. The latter also exposes the stage graph. Both call the same emission function. The graph can be inspected without evaluating a Scheme program by using `experiment(source)`.

### L0 checks the relationship between the tables

A binding records a unique integer ID, its source name, its owner, a location and whether it requires a cell. Every resolved occurrence refers to the actual binding object. Two records that happen to have the same fields are insufficient. The existing lowerer uses binding objects as keys in maps. If a transformation copied a binding declaration but reused the original occurrence, the lowerer could no longer look up the corresponding value.

The verifier in `apps/scheme/src/nanopass/languages.ts` checks that the binding object at an occurrence is the canonical object at that ID in the program table. It checks lexical membership when an expression reads or assigns a name. Assignment additionally requires a cell. A lambda must refer to an existing procedure, and the procedure's free variables must be available at the closure creation site. The procedure body is checked separately with its own parameter, rest and capture scope.

One rule is specific to the production runtime. When continuation capture is active, certain outer recursive locations are kept in fixed memory slots for the invocation. A procedure can use those locations without copying each one into a closure. A verifier that required every outer reference to appear in the closure's explicit free set would reject a valid program. To understand this exception, compare the root selection in `continuations.ts` with the memory layout at the start of `lower.ts`. It illustrates how a representation can carry invariants that are distributed across several pieces of production code.

### L1 separates sequencing from expression nesting

A Scheme `begin` evaluates its children in order and returns the last result. Flattening an immediately nested sequence preserves that order. For example, evaluating `(begin a (begin b c) d)` visits a, b, c and d. A one-element sequence can be replaced by its only child.

Flattening has a boundary. Moving a computation out of a conditional can cause it to execute when its branch is not selected. Moving an expression across a binding can alter which variable it reads. The implementation descends into each child first and only splices sequences into their direct sequence parents. The verifier then rejects a nested immediate sequence or a singleton in that position.

The resulting stage had the same number of expression occurrences as the input on the full Chibi program. That is a useful negative result. A pass can establish a condition already satisfied by a particular corpus. The dedicated tests construct individual cases that violate it. Those tests establish something the full program alone cannot reveal.

### L2 makes the predicate's evaluation point visible

An atomic expression in this implementation is a literal, a constant or a resolved read. It does not contain another computation that must be scheduled. A complex predicate can be named using a fresh binding, leaving an atomic read in the conditional.

```scheme
;; Before
(if (p x) (f x) (g x))

;; After, using a fresh binding
(let ((t (p x)))
  (if t (f x) (g x)))
```

Only the predicate moves. The conditional still evaluates exactly one branch. The test uses the production compiler's Scheme truth operation, for which zero is true. Replacing it with a JavaScript Boolean test would alter the language.

L2 introduced 43 bindings on the pinned input. Each new binding appears in a let and a read. This predicts an increase of 86 expression occurrences. The measured count rose from 50,996 to 51,082. The correspondence between a local transformation and an aggregate count is a useful diagnostic. A significant unexplained residual would suggest that another production was being rewritten or that the visitor counted occurrences differently.

### L3 preserves reads of mutable variables

Naming the operands of a call seems mechanically similar to naming the predicate. There is an additional issue. Evaluating an operand can change what another operand denotes. Even a variable read classified as atomic can have an observation time that matters.

```scheme
(import (scheme base))
(let ((x 1))
  (cons x (begin (set! x 2) x)))
```

For the left-to-right evaluation order of the existing CTK lowerer, the first operand reads 1. The second assigns 2 and reads it. The expected pair on this implementation is `(1 . 2)`. A transformation that hoisted only the second operand and left the first read at the call site would construct `(2 . 2)`. The experiment preserves the baseline compiler's order. This example does not impose an operand-order requirement on all Scheme implementations.

The implementation uses `freeze` in `apps/scheme/src/nanopass/passes.ts`. For an ordinary call, it takes the operator followed by its operands. For a primitive operation it takes only the operands. Each part is the initializer of a new nonrecursive binding. The body reconstructs the original call with atomic reads and preserves fields such as `spread` and the indication of a small-number fast path.

```text
freeze(values, finish):
    make a fresh binding for each value in order
    pair each binding with its original computation
    body = finish(the ordered reads of these bindings)
    return a nonrecursive group of initializers and body
```

The implementation uses one group of initializers per operation. The initial guide described one nested let per part. CTK's existing nonrecursive group evaluates initializers in order, and these fresh names cannot be referenced by the original right-hand sides. Grouping preserves the needed order without adding one level of tree nesting per argument. The call itself stays in the tail position of the group's body. A call in tail position can transfer directly to the next procedure without retaining a return for the current one.

The walker in `walk.ts` starts from a copy of the binding array, retains old binding identities, appends newly owned bindings and rebuilds the procedure bodies separately. It traverses original children before invoking the transformation. If the visitor immediately reprocessed the generated call, the same rule would insert another set of temporary bindings indefinitely.

### Counting the cost of making order explicit

The following measurements refer to the complete pinned Chibi input including the harness and supporting library code. The counter visits expression occurrences in the main expression and each procedure body. An occurrence is a position reached by the traversal. It is not a measurement of allocated bytes.

| Language | Expression occurrences | Binding records | Increment in expressions |
|---|---:|---:|---:|
| L0 | 50,996 | 16,796 | initial |
| L1 | 50,996 | 16,796 | 0 |
| L2 | 51,082 | 16,839 | 86 |
| L3 | 80,903 | 37,723 | 29,821 |

L3 adds 20,884 binding records and the same number of reads. The remaining 8,937 expression occurrences are binding groups. The total increase from L0 to L3 is 29,907 occurrences, approximately 58.65 percent. The binding table increases by 20,927 records. This cost is visible before a single Mid instruction has run.

Both routes subsequently produced 4,927 procedures and 173,798 Mid values on the measured program. The lowerer has a direct reason to remove much of this representational difference. A fresh unboxed binding can store the already computed Mid value in the compiler's environment map. A later read retrieves that same value. Neither operation requires a new runtime location simply because the earlier IR made the evaluation order more explicit.

Equal counts are a useful constraint on the explanation. They cannot establish identical instructions or prove equal compilation or execution times. In particular, rebuilding and checking tens of thousands of expressions is work performed during compilation. Measuring it requires a separate experiment.

### One program, many observations

The independent reference is [Chibi's pinned R7RS test program](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm). The repository stores an ordered list of expected observations. There are 1,106 enclosing forms and 1,240 events. Some forms produce more than one event. Treating these counts as interchangeable would make the comparison unsound.

Take the sequence of events labeled `1099.1` through `1099.6`. The program observes a list, subsequently mutates its tail, and observes the changed structure. One observation decodes as `(a b c)`, another as `(a . 4)`. If the observer saved only a raw machine word and decoded at program exit, both reads could refer to the same later memory. Correct observation requires decoding while the callback still sees the memory of the current event.

`apps/scheme/test/chibi/whole.ts` accepts a compilation function. It constructs the same library harness for each route, instantiates the compiled program, invokes main once and checks each decoded observation and its condition status against the next independent reference. It also checks the final number of events. The two routes each matched 1,240 observations in order. The comparison measures this precise corpus. It gives no basis for assigning a percentage to the Scheme standard.

For the production baseline and how its events are captured, see [[PROJECT REPORT - CTK-SCHEME-005 - Compiling all 1,240 Chibi observations as one Scheme program]]. The distinctive result of this experiment is that a second, explicitly checked representation can be inserted before the same lowerer while keeping that observation protocol intact.

### The cost of the intermediate languages

The structural change raises a performance question. Gate request `r5653` ran the complete Chibi program on CPU 15 of uu with Node 24.18.0, using a fresh process for each row. The paths alternate which one goes first within a pair. The compiler interval starts immediately before calling `compile` or `compileNanopass` and ends on its return. The second interval includes the VM invocation and the comparison of each observation as it happens. Neither includes process startup, fixture loading, VM creation or counting the emitted values.

| Order | Route | Compile in ms | Invoke and observe in ms |
|---:|---|---:|---:|
| 1 | Direct | 2,586.6 | 16,927.2 |
| 2 | Checked | 3,310.6 | 16,540.9 |
| 3 | Checked | 2,938.0 | 15,415.6 |
| 4 | Direct | 3,183.0 | 19,040.3 |

The checked compiler took 724.0 ms longer in the first pair and 245.0 ms less in the second. Invocation with observation was shorter for the checked route in both pairs, but the size of the difference varied from 386.3 to 3,624.7 ms. All four invocations matched all 1,240 events.

The clock readings were 3,796 and 3,759 MHz at the two endpoints. The other CPUs sharing the cache group recorded between 3.5% and 10.4% activity. Two observations per route with that variation cannot resolve a stable speed difference. In particular, the increase in the number of expressions before lowering does not predict a proportional change in compilation time. The exact samples and host state are in `CTK-NANOPASS-001/sources/scheme-np-bd4c984.jsonl` and its companion `.state.txt`. The timed section took 83 seconds. Most of the roughly 52 minutes between submission and completion were spent waiting for the host.

### Making the evaluation point observable

Conformance alone leaves a specific question about L3. Would the test suite notice if an operand were read twice, or if a compiler evaluated an operator after the operands? Additional cases in `apps/scheme/test/nanopass.test.ts` generate three positions with three choices at each position. One reads a cell. One writes the cell and replaces the function in the operator binding. One increments the cell through a closure. Three positions allow an effect between two reads. Enumerating all 27 triples also includes repeated effects. A small host computation derives the expected argument values and final cell for each triple.

Two further cases concern lifetime. Sibling closures must observe the same cell after the factory returns, while a second factory invocation must allocate a distinct cell. Another test captures a continuation during the middle operand of a call and invokes it twice. The computation before capture must occur once. The computation after it must occur three times. The expected list `(1 3 (1 12 3))` exposes both counts and the values consumed by the final call.

These tests distinguish several plausible ordering bugs that an expression count cannot detect. They compare both routes on the same Mid engine. Executing that engine on two CPU architectures leaves a common risk in the shared lowerer and host services. Independently generated native code would answer a further question.

## 4. Specializing relational search without changing its answers

The Scheme compiler computes a value by executing a program. A relational language describes the relationships among possible values. Evaluating a query can produce no solution, one solution, or several solutions. An implementation has to represent the partial information that it knows at each step and how that information changes as it chooses a branch.

The design here is inspired by the [hosted miniKanren compiler of Ballantyne, Gamburg and Hemann](https://mballantyne.net/publications/icfp2024.pdf). The published system brings together language extensions, a host language and an optimizer. The CTK application isolates one optimization in a finite language. It can omit a particular runtime traversal when a compiler analysis proves that the traversal cannot find a cycle.

### Terms and goals

A logic variable denotes an unknown term. A term can also be an integer, a symbol, an empty list or a pair. A pair contains two other terms, conventionally called its head and tail. A list is a sequence of pairs ending in the empty list. The implementation uses BigInt for integer terms. One of the independent cases includes 9,007,199,254,740,993, an integer that JavaScript's ordinary Number type cannot represent exactly.

A **substitution** associates variable identities with terms. If the substitution binds x to red and q to a one-element list containing x, then the observable value of q is a list containing red. The runtime does not need to copy that list every time the substitution is extended. Looking up the current binding of x suffices.

A **goal** represents a constraint. Equality attempts to make two terms equal by extending the substitution. Conjunction applies successive constraints to the solutions found so far. Disjunction tries alternatives with the same incoming substitution. A fresh binder introduces new logic variable identities. A named relation can be expanded with arguments and new local binders. Calls must form an acyclic relation dependency graph. A recursive relation would require a separately specified search and suspension discipline.

Here is the source from the application example in abbreviated TypeScript. Each spelling in `names` declares a variable whose value will be reported.

```ts
const q = v('q'), x = v('x');
const graph = compile({
  names: ['q'],
  body: fresh(['x'],
    either(eq(x, 'red'), eq(x, 'blue')),
    eq(q, list(x)),
    eq(x, 'red')),
});
```

Starting with no bindings, the left branch binds x to red and the right branch binds x to blue. The next goal makes q the list containing x. The final equality succeeds only in the left branch. The observable answer is `(red)`. The two branches share the instructions following the choice, yet those instructions execute with different substitutions.

```mermaid
flowchart TD
  Start[Fresh x] --> C[Choice]
  C --> R[Unify x with red]
  C --> B[Unify x with blue]
  R --> J[Unify q with list of x]
  B --> J
  J --> K[Unify x with red]
  K -->|success| A[Reify q]
  K -->|failure| F[Discard this path]
```

`apps/minikanren/src/compile.ts` constructs a graph of instructions. To compile a conjunction, it works backward from the instruction that follows it. Each compiled goal takes the next successful instruction as an argument. To compile a disjunction, the compiler uses the same continuation for all its arms. The join in the diagram is encoded by shared instruction identity. There is no need for a special join instruction.

The executor in `execute.ts` holds pairs of program counters and substitutions on a stack. A choice pushes alternatives in reverse order so the first source alternative is processed first. The substitution itself is a persistent chain. Extending one branch adds a record pointing to the previous head, leaving the other branch's view unchanged. The price of inexpensive forks is a potentially longer search through binding records during lookup.

### What the occurs check establishes

Following the bindings of a variable until reaching an unbound variable or a nonvariable is called walking the term. Two equal atoms unify immediately. Two identical logic variables impose no additional constraint. When one remaining term is an unbound variable, the runtime can bind it to the other term if that binding preserves the finite-tree interpretation.

For example, consider the equality `x == (x . ())`. Substituting the proposed value for x would require the finite pair to contain itself at a greater depth. No finite term satisfies that equation. An **occurs check** traverses the proposed value before extending the substitution. It follows existing bindings along the way, because y may already be an alias for x.

The distinction between identity and occurrence is important. The equality `x == x` succeeds immediately. It creates no binding. Trying to bind x to itself and then asking whether x occurs in the proposed value would incorrectly reject this unconstrained goal.

Pair unification first unifies the heads, then uses that result to unify the tails. The goal `(x . x) == (red . blue)` therefore fails. Its head comparison binds x to red. Its tail comparison encounters red and blue. Running both child comparisons against the original substitution would accept inconsistent bindings.

### Proving that a traversal is unnecessary

A term is **ground** when substituting all existing bindings leaves no logic variable in it. A ground value cannot contain a variable that is about to be bound. If either side of a unification is known ground, every new binding required by that operation is to a ground subtree. A cycle involving an unbound variable is impossible. The runtime can omit the occurs check for that instruction.

What a compiler needs at a join is a fact that holds for every successful incoming path. A variable bound on one branch and unconstrained on another cannot be assumed ground there. The design guide used intersection of sets of definitely ground variables. The implementation uses the equivalent complement, the set of variables that may still be open. This choice lets it reuse `tk.lattice.sets` and its union operation directly.

Let U be the finite set of variable IDs in a compiled query. Let G be the definitely ground set and O the possibly open set, with O = U minus G. At a join with predecessors p and q, the intersection of their ground sets has a complement equal to the union of their open sets. This is the reason for the direction of the join operation. A choice of set representation has turned a new analysis into a client of an existing solver.

```text
entry open set = all variables
incoming open set = union of predecessor open sets

if variables(left) and incoming have no common member:
    left is ground
otherwise if variables(right) and incoming have no common member:
    right is ground

if a ground side is known:
    remove the variables of both terms on success
otherwise:
    retain the incoming set
```

`apps/minikanren/src/ground.ts` computes this fact using `tk.std.dataflow`. Transfer is about a successful continuation. A failed unification has no continuation on that path. The pass then inspects the incoming set at each reachable equality and records which side justified the specialization. It would be unsound to justify the decision using the information that the equality itself produced.

The solver's work bound is the number of instructions for this particular application. There is a reason for the bound. The compiler expands nonrecursive calls and constructs an acyclic instruction graph. The solver's forward order processes predecessors before successors in this graph. Extending the language to recursive relations would invalidate that argument and require revisiting both the bound and the runtime search.

In toolkit checks mode the executor reifies the chosen side against the actual substitution and verifies that it is ground before relying on the annotation. The check uses a copy of the counters so validation work does not inflate the reported dynamic unification counts. This is a useful way to test the connection between an abstract fact and the concrete state at which the program uses it.

### Change one arm and observe the join

For the red-or-blue query, both branches establish that x is ground. When the program reaches the goal that binds q, the list containing x is also ground. The following table records the results of the parent replay. The work columns count attempted new bindings, calls to the occurs check, nodes visited by those checks and substitution records inspected.

| Query and policy | Answers | Attempts | Checks | Visits | Lookups |
|---|---:|---:|---:|---:|---:|
| Red or blue, checked | 1 | 4 | 4 | 8 | 11 |
| Red or blue, specialized | 1 | 4 | 0 | 0 | 9 |
| Red or unconstrained, checked | 2 | 4 | 4 | 8 | 11 |
| Red or unconstrained, specialized | 2 | 4 | 2 | 6 | 11 |

In the second query, replace the right branch by success without binding x. In that branch, q first becomes a list containing a variable. The final equality can bind that variable to red. Both paths now yield the same value for q. The correct result contains the same answer twice. Deduplicating the answers would change the semantics.

The changed branch also affects the specialized code executed by the left branch. The two branches reach the same instruction with different facts. A single policy there must be conservative enough for both. That is why the number of dynamic checks rises even though the left branch's own assignment has not changed.

A separate controlled series compares lists whose tails are ground with lists whose tails are open. A list with n pairs and atomic heads contains n pairs, n heads and one terminal tail. A complete occurs traversal visits 2n+1 nodes. At lengths zero through three the measured counts were 1, 3, 5 and 7. Ground inputs reduced these visits to zero. The open-tail cases kept every visit while the compiler still performed its analysis. This is a case where specialization adds compilation work and removes no traversal at execution time.

The independent [hosted miniKanren implementation](https://github.com/michaelballantyne/hosted-minikanren/tree/867755c61acd064a07dfcfd0849b01a70f315bed) supplied fourteen query results. The Racket runtime interleaves a nested choice differently from this implementation's finite depth-first enumeration. The comparison sorts complete answers, retaining duplicates, to establish multiset equality with Racket. The CTK comparison between checked and specialized instructions additionally requires identical order. A client that requested only the first answer would need a stronger agreement with Racket's enumeration policy. Such a client lies outside this experiment.

### Choosing physical indexes for an on-call roster

The finite compiler has a second use for groundness. A relation can describe a table of facts, such as which engineers are qualified for a service. A lookup whose service argument is already bound can restrict the rows before attempting to unify the engineer. An unbound service argument might match any service, so using only the bucket for one service would lose valid answers.

In `apps/minikanren/src/ground.ts` the compiler visits each scan instruction and collects the columns proven ground at its entry. The table and ordered set of columns uniquely identify a reusable index. The implementation in `src/tables.ts` stores successive column values in nested maps. Each terminal bucket retains the original order and multiplicity of rows. A scan with no bound columns still scans the table. Success against an atomic row establishes groundness for subsequent instructions.

The calendar in `examples/on-call.json` assigns one of six engineers each day. Four services recur in a weekly pattern. A selected engineer must have the required skill, be available that day and differ from the engineers on the previous two days. In `examples/roster.ts` the compiler expands an assignment relation into a qualification lookup followed by an availability check. Each new binding supplies known arguments to the subsequent rest checks. Three physical indexes serve all 82 instructions of the three-week program, including repeated use of the same relation.

| Days | Complete schedules | Rows inspected by scans | Rows inspected with indexes |
|---:|---:|---:|---:|
| 7 | 136 | 39,480 | 1,451 |
| 14 | 12,864 | 6,250,875 | 158,131 |
| 21 | 23,808 | 27,942,936 | 528,979 |

The ticket's `scripts/07-roster-reference.py` obtains independent enumerations from hosted miniKanren and a direct Python search. The tests compare counts and SHA-256 digests of canonicalized complete results. In the longest case, the specialized execution made 505,172 probes and examined about one candidate row for every 53 examined by the baseline. Both made 199,809 binding attempts. The index reduced the work of finding candidate rows without pruning actual solutions.

The table measures candidate inspection. Constructing the indexes takes time and memory, probes cost work, and this implementation retains all answers. Even a perfect lookup algorithm would still need to return 23,808 schedules. This finite enumeration leaves recursive relations, suspension, fairness and the order of a requested answer prefix unresolved.

## 5. Scheduling an image computation

A pixel computation has two different kinds of dependence. The mathematical definition specifies which values a particular output requires. The schedule determines at what points those values exist and whether later outputs reuse them. An optimization that changes the second relation must still satisfy the first.

[Halide's lesson on multi-stage pipelines](https://halide-lang.org/docs/tutorial/lesson_08_scheduling_2.html) compares using a producer at each read with materializing it at a chosen scope. CTK already has a tensor language and CUDA scheduling machinery in `apps/tensor`. Its launch variants and contraction loops solve a more specialized problem than the lifetime of an intermediate serial image. We therefore used the toolkit's operation builder to define the pixel expressions and a small domain-specific plan for serial producer regions.

### One function for each direction

The input is an unsigned eight-bit grayscale image. For an output with width W and height H, the input has width W+2 and height H+2. Each output covers a complete three-by-three neighborhood. All indexing is zero based. This choice specifies the valid interior and removes any ambiguity about how to handle missing pixels at the boundary.

Let I denote the input, P a horizontal sum and F the final value. The entire algorithm consists of two definitions.

```text
P(x,y) = I(x,y) + I(x+1,y) + I(x+2,y)
F(x,y) = P(x,y) + P(x,y+1) + P(x,y+2)
```

The largest horizontal value is 765 and the largest final value is 2,295. Both fit in an unsigned sixteen-bit element. The Halide reference widens the input before addition. Storing the intermediate in an eight-bit element would lose information even though the final destination is wide enough. The all-255 fixture detects this error in the smallest input that can produce an output.

For a five-by-five input whose row-major values are 1 through 25, the following three arrays show the entire computation. The intermediate is displayed even for schedules that do not allocate it.

```text
   input I              producer P        result F

 1  2  3  4  5          6   9  12
 6  7  8  9 10         21  24  27        63  72  81
11 12 13 14 15         36  39  42       108 117 126
16 17 18 19 20         51  54  57       153 162 171
21 22 23 24 25         66  69  72
```

The first output needs 6, 21 and 36. The first output in the next row needs 21, 36 and 51. The shared values 21 and 36 give the schedule a choice. Computing them twice saves storage. Computing them once requires keeping them until the later consumer reads them.

### One expression language and two contexts

The pixel IR in `apps/halide/src/algorithm.ts` has three operations. Scaling multiplies a value by a fixed coefficient. Addition is pure. A read carries integer offsets and obtains its value from the read function supplied during evaluation. The same expression language describes both stages.

```ts
const Pixel = tk.ir('pixel')
  .op('read', {
    attrs: { dx: 'int', dy: 'int' },
    eval: (_, {dx,dy}, read: Load) => read(dx,dy),
  })
  .op('scale', { args: 1, attrs: { factor: 'i32' },
    eval: ([x], {factor}) => x*factor })
  .op('add', { args: 2, eval: ([a,b]) => a+b });
```

For P the read function retrieves an input pixel at the appropriate global coordinate. For F the read function either computes P at the required coordinate or loads its already computed value from scratch storage. The mathematical expression for F stays unchanged. Selecting a schedule changes this binding and the loops that prepare the storage.

The typed builder takes a single object for the two offsets. The runtime accepted positional values in an early version, and the demonstration produced the expected pixels. The TypeScript compiler rejected that call. The implementation uses `b.read({dx,dy})` throughout. This discrepancy is a concrete reason to run both the executable examples and the workspace typecheck when assessing a typed compiler library.

### Computing the region a producer must supply

A rectangle is represented by four endpoints, with the upper endpoints excluded. Reading at offset (dx,dy) shifts both endpoints on each axis. The region needed by an addition is the bounding rectangle of the regions needed by its two children. The recursive function `inferRegion` follows the operation structure. In this stencil, the shifted intervals overlap or touch, so the bound exactly covers the required coordinates.

Begin with an output strip of h rows starting at y0. The consumer's three reads require the producer rows from y0 through y0+h+1 inclusive. In half-open notation this is `[y0,y0+h+2)`. The producer's horizontal reads extend the input two columns farther to the right. Applying the same analysis first to the consumer and then to the producer gives the required input dimensions.

```mermaid
flowchart TD
  I[Pixel definitions] --> D[Required rectangles]
  S[Output dimensions] --> D
  D --> L[Serial lowering]
  I --> L
  P[Placement] --> L
  L --> A[Strip descriptions]
  A --> X[Executor]
  B[Input buffer] --> X
  X --> V[Output and work counters]
```

The compiler emits a generator of strip descriptions. Each contains a consumer rectangle and either a producer rectangle or an indication that reads are inline. A fully materialized root schedule is one strip spanning the whole output height. This design implements the materialized schedules using the same producer and consumer loops. It avoids adding a general statement language for a problem that already has a fixed loop nesting order.

### Derive the work before running the code

In the inline case there are three producer evaluations for each output. Work is therefore 3WH, and the intermediate consumes no scratch elements. At root, there are W(H+2) producer elements, and the entire intermediate remains live until consumption.

For strips of B rows let K be the ceiling of H/B. The actual strip heights sum to H. Each strip independently computes two more producer rows than its output height, so total producer work is W(H+2K). The maximum simultaneous storage is W times the sum of two and the smaller of B and H. The difference between strip and root work is 2W(K−1). Each internal strip boundary causes exactly two full-width rows of repeated computation.

| Placement for W=H=3 | Producer evaluations | Peak scratch elements | Peak scratch bytes |
|---|---:|---:|---:|
| Inline | 27 | 0 | 0 |
| Root | 15 | 15 | 30 |
| Strips of two rows | 21 | 12 | 24 |

The strip schedule saves six bytes of logical intermediate storage relative to root in this example, at the price of six additional producer evaluations. The first strip computes rows zero through three. The last strip computes rows two through four. The scratch allocation has room for four rows. Global producer rows two, three and four map to slots two, three and zero by taking the remainder modulo four. Using the unadjusted global index for row four would exceed the allocation.

The measured counter for peak scratch is the maximum number of live intermediate elements required by the algorithm. Node's allocator may retain buffers after the program stops referencing them. The counter therefore does not measure the resident memory size of the process. The number of producer evaluations is likewise a work count. It does not include all execution costs, especially the overhead of interpreting the operation graph in this prototype.

The independent Halide 21 fixture contains an increasing square image, the maximum-value case, a corner impulse and a nonsquare increasing image. Every output is compared with the Halide image and a direct sum over each nine-element input region. The tests exercise every strip height from one through one more than the output height, as well as root and inline placement. They verify the work formulas for each case and check reuse of an existing plan with a different invocation buffer. That last observation tests a design boundary. A cached plan must never retain pixels from a previous run.

### Extending the algorithm and its storage lifetime

The fixed sum exercises placement but says little about whether a caller can specify a second algorithm. The third parameter of `compile(shape, schedule, kernel)` now accepts two arrays of signed 32-bit coefficients. Horizontal tap i reads column x+i. Vertical tap j reads row y+j. A balanced tree adds the scaled terms. The compiler retains zero taps in the declared domain. There is no implicit padding or normalization. A length M horizontal filter and length N vertical filter need an input of width W+M−1 and height H+N−1.

Suppose every input has absolute value at most A. A stage with coefficients c has absolute output bounded by A times the sum of the absolute values of c. The same bound applies to every partial sum. The compiler checks this bound first with A = 255 and then with the proven horizontal bound. It conservatively rejects any stage whose bound exceeds the positive signed 32-bit maximum. It selects unsigned 16-bit storage for a proven nonnegative stage bounded by 65,535, and signed 32-bit storage otherwise. The decision is made separately for intermediate and final data.

A horizontal Sobel derivative uses coefficients [−1, 0, 1] followed by vertical smoothing with [1, 2, 1]. The intermediate can be negative. Casting it to an unsigned 16-bit value would wrap a negative edge before smoothing. The compiler now handles this derivative and the transposed derivative with the same scheduling code.

The `rolling` schedule exploits the last use of each intermediate row. Consumption of row y needs producer rows y through y+N−1. After the consumer finishes, producer row y is dead. Producer row y+N can therefore occupy its slot, since both have the same remainder modulo N. The first iteration fills the complete window. Every later iteration computes one new row. The schedule achieves the root computation count W(H+N−1) with WN scratch elements. For the original three-by-three example this means 15 producer evaluations and nine elements, fewer elements than the two-row strip.

The larger derivative test uses a width of 255 and height of 256. A two-pixel halo makes the input stride 257, shifting a repeating byte ramp by one position per row. All phases of that ramp occur. The direct two-dimensional formula checks all 65,280 outputs after repeated buffer wraparound. The plan computes 65,790 producer values and reserves 765 scratch elements. Independent Halide fixtures in `test/kernels.json` also cover the identity, both derivatives, a binomial filter, asymmetric axes and a sum too large for 16 bits. This remains a serial two-stage compiler. General image graphs, automatic boundary extension and vectorized native execution would require further work.

## 6. Equality saturation and the importance of the control experiment

A rewrite rule states that some expression can be replaced by another expression under stated conditions. Applying a rule changes which subsequent rules can find a match. A compiler author must decide whether to choose an order, repeat some rules until they stop changing the expression or retain several equivalent alternatives and choose among them later.

The original toolkit design explicitly considers the third option. Example 12 of `packages/toolkit/docs/design.md` sketches a driver named `tk.std.saturate`. A public API probe at the starting revision returned `undefined` for that name. The installed greedy driver in `packages/toolkit/src/rules.ts` commits to each replacement. This left a specific experimental question. Could we reuse the toolkit's rule descriptions for equality saturation, and would it produce better results than the existing greedy machinery?

### Arithmetic and the definition of cost

The source language in `apps/egraph` contains variables, signed 32-bit constants, addition, multiplication, doubling and a one-bit left shift. Results are interpreted modulo 2 to the power 32 and then represented as signed integers. The operators are pure. Under those assumptions, the three equations in the study preserve every observable value.

```text
strength    twice(x)                 = shift(x)
factor      add(twice(x), twice(y))  = twice(add(x,y))
zero        add(x,0)                 = x
```

For example, doubling after an addition and adding two doubled integers are equal in modular arithmetic because multiplication distributes over addition. A language that traps on intermediate overflow would require a different argument. Floating-point rounding also invalidates a direct transfer of this result.

We count every node of the expression tree, including constants and variable occurrences, as one unit of cost. The expression `add(twice(x),twice(y))` costs five. The factored expression `twice(add(x,y))` costs four. A shift costs exactly the same as a doubling in this metric. Strength reduction can therefore change the future optimization opportunities without improving the current cost.

The implementation records the number of distinct emitted operations separately. Subexpressions that occur twice in the tree can share one computed value. An optimizer minimizing tree cost can disagree with one minimizing operations after sharing. Nothing in these measurements establishes a speedup on a particular machine.

### A choice that changes the available rules

Start with the expression of cost five. Replacing both doublings with shifts keeps the same cost. The factoring rule can no longer match, because it asks for two children with operator `twice`. If the compiler instead applies factoring before strength reduction, it reaches cost four.

```mermaid
flowchart TD
  Start["add(twice(x), twice(y)) = 5"]
  Start -->|strength first| A["add(shift(x), shift(y)) = 5"]
  Start -->|factor first| B["twice(add(x,y)) = 4"]
  B --> C["shift(add(x,y)) = 4"]
```

The preliminary probe counted the shifts on the two paths. It found two on the first and one on the second. Both programs returned 42 for x equal to 20 and y equal to 1. This establishes a phase-ordering effect. It also supplies an inexpensive solution on that example. Using the better of the two greedy orders is sufficient.

### Retaining equivalent alternatives

An equivalence class, or e-class, contains expressions known to have the same value for all inputs in the domain. An e-node contains an operator, any literal or parameter payload, and the identities of its child classes. Representing the children by classes allows a single parent to stand for combinations of the alternatives in its children.

An e-graph is the collection of these classes together with the information required to maintain equivalence under application of the language's operators. The [egg paper by Willsey and colleagues](https://arxiv.org/abs/2004.03082) describes how to restore the consistency of that representation efficiently. The CTK experiment uses a full scan to establish the invariant and leaves optimized incremental rebuilding to a later study.

For the simple factoring example the following symbolic class names show the essential relationships. These names are chosen for exposition. The implementation assigns numeric IDs.

```text
A = param(x)
B = param(y)
C = twice(A) | shift(A)
D = twice(B) | shift(B)
E = add(A,B)
F = add(C,D) | twice(E) | shift(E)
```

The root F still contains the original addition. C and D both contain a doubling as well as a shift. The matcher can therefore find the factored form without having to reverse any previous replacement. The new alternative can in turn expose another match. Repeatedly searching for these consequences until no new equivalence is discovered is called equality saturation.

### Sharing rule definitions without guessing what a callback means

A toolkit rule's replacement function is ordinary JavaScript. It may inspect a matched value, query an analysis or construct a new expression. One cannot in general deduce an equation over equivalence classes from such a function. The solution in `apps/egraph/src/rules.ts` is to describe the right-hand side using a small vocabulary of pure constructors and bindings for expressions and literal attributes.

```ts
interface Constructors<T> {
  mul(x: T, y: T): T;
  const(value: number): T;
  add(x: T, y: T): T;
  twice(x: T): T;
  shift(x: T): T;
}
type Recipe = <T>(
  env: (name: string) => T,
  b: Constructors<T>,
  literal: (name: string) => number
) => T;
```

For the greedy compiler T is a toolkit value. For equality saturation T is a class ID. The factoring recipe asks the supplied builder to add the values bound to x and y and then to double that result. The recipe never needs to know what an ID or a toolkit value represents internally.

The left-hand side uses the toolkit's existing pattern parser. The application obtains the parsed form through `ruleNamed(name).pattern` and matches that form against class members. The matching algorithm is different because a concrete value has one defining operator while a class may have many. The parser and the equation remain shared. This identifies a precise boundary for reuse. Patterns and constructor-only recipes can cross the boundary. Arbitrary replacement callbacks have no such guarantee.

### Why rebuilding is necessary

Suppose the graph already contains `shift(A)` and `shift(B)`. Initially A and B have different representatives. After an equality merges them, both parents denote the same operation on equivalent children. That conclusion follows from the meaning of the operation even if no rewrite explicitly mentions the parents. This closure of equality under application is called congruence.

The implementation in `classes.ts` maintains a forest of class representatives. Looking up a class follows parent links and shortens the path. A canonical key consists of an operator, its optional payload and the current representatives of its children. An insertion that encounters an existing key can reuse a known node.

A union can make a previously stored key stale. To rebuild, the implementation discards the old memo table and scans all nodes with their current child representatives. If two keys agree but the owners still differ, it merges the owners. A merge late in the scan can invalidate a key processed earlier in the same scan. A further scan is therefore necessary.

```text
repeat:
    discard old memo keys
    changed = false
    for node in insertion order:
        k = key with current child representatives
        if memo contains k:
            merge the two owners when different
            set changed if a merge succeeded
        otherwise:
            record this owner in memo
until changed is false
group the remaining keys by representative
```

Every productive scan reduces the number of classes in the finite set of nodes being rebuilt. No nodes are added during this scan. A final pass without a merge establishes uniqueness of canonical nodes across classes. The tests deliberately create two levels of parents so that a one-pass implementation can miss an implication.

A search round reads the clean classes, collects matching actions, constructs the right-hand sides and only then unions their results with the matched roots. Building all right-hand sides before applying the unions keeps insertion consistent with the current memo table. Rebuilding restores the invariants needed for the next search.

### Extracting a finite expression from a cyclic representation

The equation `add(x,0) = x` can make an e-class contain an addition whose first operand points back to the same class. Recursively choosing the first member of every class could fail to terminate. The class also contains a finite term because it was constructed from a finite source expression. Extraction must find such a term even when cycles are present.

The cost computation in `extract.ts` starts without a finite cost for any class. With the default unit weights, a leaf is immediately eligible with cost one. A parent is eligible when every child has a finite cost. Its candidate cost is one plus the sum of those child costs. Repeated relaxation of these choices propagates finite derivations from leaves to roots.

Every selected child costs strictly less than its parent because operator costs are positive. Following a chain of selected children must therefore terminate. Equal-cost alternatives are resolved by a deterministic key. The emitter memoizes already emitted classes so the returned toolkit representation can share computed values. The cost still refers to the expanded tree.

The parent experiment also tried a match budget of zero. With no permitted matches, extraction returned the original cost seven for the input with a hidden factor described below. The unrestricted search returned four. The budgeted result is labeled `limited` and the unrestricted result `saturated`. Recording this distinction prevents an interrupted search from being mistaken for a proof that no further improvement exists.

### What changed when we strengthened the comparison

The experiment compared seventeen inputs against [Rust egg 0.9.5](https://docs.rs/egg/0.9.5/egg/). The pinned generator is under the e-graph ticket in `scripts/02-egg`, including its Cargo lockfile. The complete per-expression table is in `sources/comparison.tsv`. The following totals count tree nodes summed over the seventeen inputs. The greedy strategies are all implemented with the existing toolkit.

| Strategy | Total tree nodes | Cases where CTK saturation was cheaper |
|---|---:|---:|
| Input | 87 | 11 |
| Strength then factor then zero | 75 | 10 |
| Factor then strength then zero | 59 | 2 |
| Zero then factor then strength then zero | 58 | 1 |
| Joint zero and factor simplification, then strength | 57 | 0 |
| CTK equality saturation | 57 | — |
| Rust egg | 57 | 0 |

To see why the first two controls miss an opportunity, consider `add(twice(x),add(twice(y),0))`. The right child initially has the wrong operator for factoring. Eliminating addition of zero exposes `twice(y)`. If factoring has already completed, the opportunity can remain unavailable. Moving elimination of zero earlier in the pipeline recovers it.

The next input shows the opposite dependence.

```text
add(
    add(twice(twice(x)), twice(0)),
    twice(twice(y))
)
```

Factoring the inner addition first creates `twice(add(twice(x),0))`. Factoring again at the outer level exposes another context where removing zero can reveal two doublings. If the optimizer runs zero simplification only before factoring and after strength reduction, the last simplification comes too late. The fixed ordering with early cleanup reaches six nodes on this example. The saturation and joint simplification strategies reach five.

The successful greedy strategy groups the relevant transformations in one pass.

```ts
const simplify = tk.pass('simplify')
  .rules(zero.rules, factor.rules);

const result = input.clone()
  .apply(tk.seq(simplify, strength.pass, tk.std.dce));
```

The greedy driver revisits the combined rules until none fires. For this restricted pair, both successful rewrites reduce tree size. One removes an addition and a constant. The other removes a repeated doubling. Strength reduction runs after this simplification has finished. It therefore cannot hide a doubling that was still needed for factoring.

The seventeen saturation runs started with 81 distinct interned nodes representing 87 tree occurrences. They allocated 151 nodes in total, made 66 successful unions and left 85 classes. Search examined 199 matches over 46 rounds. The distinction between tree occurrences and interned nodes is visible even before the optimizer runs. Subexpressions that appear several times can have one canonical entry.

Both implementations of saturation agreed on the minimum costs found for the fixtures. The joint greedy strategy tied those costs case by case. A separate arithmetic comparison used 233 assignments and a BigInt calculation reduced to signed 32 bits. A deliberate change to shift by two instead of one caused two tests per mode to fail. That fault check matters because an optimizer and a reference extractor could agree about the size of a semantically incorrect expression.

The appropriate conclusion is limited. This experiment implemented the equality machinery and found an inexpensive alternative with the same measured cost for this set of identities. It gives no evidence that a general e-graph driver should be added to the shared toolkit immediately. A stronger case would require a workload where the best available simple ordering loses, or a new client whose problem depends directly on preserving multiple equivalent derivations.

### A workload where the order really matters

A sparse bilinear form sums a set of products drawn from two vectors. Associate the row variables a, b, c with one vector and the column variables x, y, z with the other. A selected matrix entry (a,x) contributes the product ax. Consider the four entries ax + ay + bx + by. The original tree contains eight leaves, four multiplications and three additions, giving a cost of 15. Grouping by row gives a(x+y) + b(x+y), with cost 11. Factoring the common right operand gives (a+b)(x+y), with cost seven. Both directions of factoring matter.

The implementation in `apps/egraph/examples/bilinear.ts` supplies equations for row and column factoring. It also gives the equality search rules that commute and reassociate addition. A destructive swap applied to a fixed point could alternate indefinitely. The e-graph can retain both orders in one class and detect when another application adds no new information. The ordinary greedy control receives the size-reducing rules. A stronger independent control groups all terms by row or all by column and takes the cheaper result.

The corpus chooses four entries out of a three-by-three binary matrix. Four entries are the smallest complete two-by-two rectangle. The additional row and column admit partial rectangles and isolated entries. There are 126 choices. For every choice, the test checks all nine pairs of basis vectors and five rotations of signed boundary inputs. It compares each of the original, greedy, unit-cost and weighted programs with independent BigInt arithmetic reduced modulo 2³².

A small dynamic program computes the exact minimum among disjoint rectangle partitions. A rectangle with r rows and c columns can be expressed as a product of two sums. If each row leaf costs w and each column leaf and operation costs one, the cost is (w+1)r + 2c − 1. This counts all leaves, r−1 and c−1 additions, and the final multiplication. An incomplete rectangle has no such direct representation. Its legal decompositions are obtained by splitting the selected entries into two nonempty parts.

```text
cost(S):
    start with the rectangle cost if S is full, otherwise infinity
    for each unordered split of S into nonempty A and B:
        consider cost(A) + 1 + cost(B)
    memoize and return the smallest candidate
```

| Method | Total unit cost over 126 forms |
|---|---:|
| Original expressions | 1,890 |
| Greedy local factoring | 1,698 |
| Better of full row and full column grouping | 1,476 |
| Equality saturation followed by extraction | 1,422 |
| Independent rectangle minimum | 1,422 |

Saturation improved 99 expressions over the local greedy control and 18 over the stronger grouping control. This gain required 53,244 matches and 11,136 allocated nodes across the corpus. For four-entry supports the exact partition solver is itself an attractive solution. Its search space depends on subsets of products, and its recurrence assumes this specific algebra. The e-graph can accept new equations and costs without embedding that recurrence in the compiler.

Changing a cost need not repeat saturation. Suppose a row input must be recomputed from two leaves and one addition. Give it weight three. Rescoring the original choices now costs 2,172. Running `extract(input, search, rowWeight)` on the same classes costs 2,124 and improves 24 cases. Both cost models matched the partition minimum on each input. This agreement is specific to the tested supports, rule set and additive costs. It proves neither global arithmetic optimality nor a runtime speedup. It does establish a use for preserving alternatives even after a first extraction.

## 7. A common experiment across all five compilers

The earlier measurements use different units. Adding the number of logic-variable lookups to the number of image-buffer elements would have no sensible interpretation. To evaluate a common facility, we need a question whose meaning stays the same across the applications.

The common facility used most consistently is `tk.graph`. Each application constructs a graph of named computations, but the names, values and dependency structures differ. The parent experiment measures what happens when a caller reads an existing result and then changes one input or invalidates one intermediate result. The unit of work is one execution of a named stage function.

The measurement is in `CTK-REPRO-001/scripts/04-replay.mjs` and its recorded result is `sources/replay.json`. The script uses the public application packages and deliberately records the cold, warm and edited counts separately.

```js
function measure(g, observe, change) {
  const counts = () =>
    Object.fromEntries(g.names.map(n => [n, g.runs(n)]));
  const initial = observe(g);
  const cold = counts();
  observe(g);
  const warm = counts();
  change(g);
  const changed = observe(g);
  const edited = counts();
  return { initial, changed, cold, warm, edited };
}
```

A repeat observation caused no additional stage computations in any application. In the next step each study changed one thing. The changes were chosen to make the unaffected work identifiable.

| Study | Changed input or invalidated result | Computations repeated | Work retained |
|---|---|---|---|
| Automata | Reverse alphabet order | dfa, minimized, accepts | Source and epsilon NFA |
| Nanopass | Invalidate L2 | L2 and L3 | Forms, L0 and L1 |
| miniKanren | Leave one branch unconstrained | checked and specialized | Same pipeline definitions, new plans |
| Image scheduling | Change root to two-row strips | plan | Algorithm, shape and domain |
| Equality search | Permit zero matches | search and result | Parsed expression and joint greedy result |

The counts do not include a call to `set` as a computation of the changed input. The caller supplies the value directly. They also do not include work performed outside the graph. In the image case the observer executes the compiled plan on each call. In Scheme it invokes the existing lowerer on the selected Core. The observation can do real work even if every stage count stays constant.

### What the changes reveal

The alphabet edit is a useful example of a dependency that changes representation while leaving meaning intact. The DFA table uses the new column order and the recognizer must be reconstructed with the new symbol index. The epsilon NFA stores edges by token and can be reused. The word `aab` is still accepted. A dependency directly from the alphabet order to NFA construction would have performed extra work without affecting the result.

The Scheme edit is a separate case. It explicitly invalidates L2 without changing the source. This tests whether the graph can recompute a late pipeline suffix from a valid earlier result. In the small program with x and y, the expression counts were 1,824, 1,824, 1,912 and 3,408 across L0 through L3. They were unchanged on the second derivation. The recorded Mid count was 7,910 in each observation. This is a smaller source program than the Chibi input, so the counts differ from the corpus table in section 3.

In the relational case, changing the query affects both lowerings. There is no claim that the current graph can incrementally update a single goal inside the plan. It recomputes the complete checked plan and its specialization. The two answers instead of one are a useful confirmation that the edited input was actually consumed.

In the image case, changing the schedule modifies only the plan, while execution can issue a different number of reads. In the equality case, the budget is a dependency of search and extraction. It has no effect on the expression parser or the separate greedy control. A caller can therefore examine alternatives for a fixed input without confounding every observation with reparsing.

### A counterexample to an overly broad interpretation of caching

Suppose a client obtains a schedule object, changes its row count in place and asks the graph for the plan again. No stage dependency has received a new version. The graph cannot promise to detect a mutation that occurred outside its interface. A similar problem arises if a pass rewrites a module returned by an earlier cached stage and a second consumer expects the original.

Two existing repository practices handle these cases. Supply new inputs through `set`. Clone a mutable program before applying a destructive sequence of rewrites, as the greedy controls do in `apps/egraph/src/rules.ts` and the query planner does in `apps/query/src/compile.ts`. The Scheme implementation chooses a more selective form of copying. It rebuilds expressions while preserving canonical binding identities. A generic deep copy would be the wrong instruction to give all three clients.

The stage graph works here because its contract is small. It tracks values and dependencies. The application owns the meaning of equality, the copying policy and the granularity of its stages. If a future application requires incremental repair inside a stage, the relevant question is which smaller unit can be independently recomputed while preserving its invariants.

## 8. What belongs in the common library

An engineering claim about composability should identify concrete places where code was reused. A project that passes an opaque object through a stage graph has demonstrated useful dependency management. It has not thereby demonstrated that the toolkit's built-in representation can express the object's domain semantics.

The five implementations use different portions of the toolkit. This is the measured version of the coverage matrix that motivated the project.

| Facility | Evidence in the implementations | Limit of that evidence |
|---|---|---|
| Stage dependencies and invalidation | All five applications, with cold, warm and edited counts | Mutations outside the graph remain the caller's responsibility |
| Generic graph traversal | Automata reachability and reachable miniKanren instructions | Transition labels and branch order stay in the application |
| Dataflow and a set lattice | Possibly open variables at a unification site | Acyclic, first-order relation expansion |
| Typed operations and contextual evaluation | Relative pixel reads and integer expression execution | Execution order for loops belongs to the plan |
| Typed language boundaries | Checked Scheme stages over one Core union | No general grammar transformation generator |
| Rewriting and alternatives | Shared patterns, constructor recipes and greedy controls | Equality classes, matching and extraction are local |
| Source explanations | Occurrence paths, binding locations, goal sites and equality reasons | No unified proof object across the five domains |

One result deserves particular attention. The common library required no source change for these studies. This is evidence that the existing extension points allowed the implementations to be built. It is also evidence that some sophisticated operations remain application code. It would be misleading to describe the toolkit as already providing a complete Nanopass system or a built-in equality-saturation engine.

### How much code remained specific to each application

Git reports 1,408 added lines and two deleted lines across TypeScript files under the application source directories. To repeat this count, run `git diff --numstat 532e962 6b9ca84 -- 'apps/*/src/*.ts'` from the repository root. This convention includes comments, blank lines and two small demonstration files under `src`. It excludes test files, reference data and the surrounding experimental apparatus. The number measures the amount of code to inspect under this convention. It says little about engineering time.

| Application | Added lines | Local vocabulary | Where traversal repeats |
|---|---:|---|---|
| Automata | 273 | Six regular expression constructors | Each refinement scans the reachable rows until no block splits. |
| Scheme | 188 | Three rewrites over the existing Core forms | The full route makes three rewriting passes and four verification passes after expansion. |
| miniKanren | 381 | Five goal forms including relation calls | The compiler collects variables, solves facts, then visits reachable instructions to attach proofs. |
| Image filters | 161 | Three pixel operations, read, scale and add | Region inference revisits the consumer for every materialized strip. |
| Equality saturation | 405 | Five defined operations including constants | Each search round scans the classes. Rebuilding can require multiple scans within a round. |

No public symbol was added to the toolkit. The Scheme case illustrates why the number of passes deserves separate attention. The verifier walks a language instance to establish facts about it. The subsequent rewrite consumes those facts and constructs the next instance. A combined traversal could reduce visits but would also need to account for every node introduced by a replacement. Here the separate traversal makes the postcondition independently inspectable, which was a central purpose of the study.

### When one representation would obscure the problem

A Scheme expression refers to bindings whose identity must remain stable as new names are introduced. A deterministic recognizer stores one ordered row per state. A class of equal expressions can contain an edge back to itself without implying that an execution should repeat. These three facts give very different interpretations to a node reference.

A single general node type could store all of this as attributes, but the functions consuming the attributes would still need to know the meaning of binding ownership, alphabet columns and cyclic alternatives. The compiler would have moved its real invariants farther from the operations that rely on them. Typed domain structures and explicit translations currently keep those invariants visible.

Conversely, the solver for possibly open variables needs no knowledge of symbols, pairs or query answer syntax. Its input is a graph and a set operation. Replacing the shared dataflow solver with a custom traversal would duplicate the existing choice of order, worklist handling and instrumentation. This is a place where an existing library abstraction does real semantic work for a new client.

### Two candidates for future shared work

The first candidate is a reusable description of pure equations. The e-graph experiment and the existing greedy implementation already consume two interpretations of a constructor recipe. A second independent use might be rewriting scalar expressions in the tensor compiler, but its numerical contract makes many algebraic simplifications unsafe. The next experiment should identify an actual rule valid in both settings and specify its conditions before proposing a new public rule format.

The second candidate is an explanation of how a set of source elements contributes to one compiled result. A minimized state has a group of deterministic states, each with a set of original NFA states. An extracted arithmetic term has one chosen representative and a history of equalities. Both need multiple predecessors, but they need different kinds of evidence. Automata can explain a quotient by partitions and distinguishing suffixes. An arithmetic compiler must justify an equation on its arithmetic domain. A shared graph for displaying these relations could be useful. A shared proof representation would require a much stronger common contract.

The best next decision for this revision is to retain both implementations locally. There is already evidence for sharing the lower-level graph, pattern and stage operations. The next proposal should start with a transformation that two applications cannot express cleanly through those operations.

## 9. Reproducing the results

Start from the integrated research branch `ctk-repro/integration` in `compiler-toolkit`. The six ticket directories are under `ttmp/2026/12/13/`. The parent is `CTK-REPRO-001--compiler-research-reproductions`. The commit `532e962` contains the initial research plan on top of the Scheme baseline at `5490a1b`. The integrated stage experiment first appears at `47d9de7`.

### Observe a change in a single process

In a fresh checkout with Node 22.18 or later, install the workspaces from the repository root. The source condition lets each application import the toolkit from the same revision. The replay uses the public package names, so the workspace links must exist even when the packages contain only TypeScript.

```sh
npm install
study=ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions
node --conditions=ctk-source "$study/scripts/04-replay.mjs"
```

Open `sources/replay.json` in that ticket alongside the new output. Choose the `halide` object first. Check the output pixels under `initial` and `changed`. Next read the two counts for producer evaluations. Finally compare `cold`, `warm` and `edited`. Equal pixels establish agreement on this image. Different counts establish a change in the work done by the interpreter. The final three objects identify which compiler computations were necessary to produce the second plan. Each observation answers a separate question.

Four small drivers print a view of one compiler's output at a time.

```sh
npm run example -w apps/automata
npm run example -w apps/minikanren
npm run example -w apps/halide
npm run demo -w apps/egraph
```

For Scheme, begin with `apps/scheme/src/nanopass/pipeline.ts` and `apps/scheme/test/nanopass.test.ts`. Follow a call to `compileNanopass` through the checked languages, then follow `compile` for the same source. Both routes reach the existing lowering code. The common observer makes it possible to change the compiler under study without changing the meaning of a successful comparison.

### Inspect the independent inputs

The workspaces keep executable fixtures close to the tests. The scripts that require external research software live in the corresponding tickets. A normal run reads the checked-in data. To investigate a discrepancy, first establish whether the pinned generator still supplies the recorded result, then trace the smallest input on which CTK disagrees.

| Ticket | First artifact to inspect | What to check |
|---|---|---|
| CTK-AUTOMATA-001 | `scripts/02-reference.rkt` | The same token sequence reaches both recognizers. |
| CTK-NANOPASS-001 | `sources/chibi-results.txt` | The observer consumed the complete ordered event sequence. |
| CTK-MK-001 | `scripts/03-fixtures.rkt` | Reified names are comparable and duplicate answers retain their multiplicities. |
| CTK-HALIDE-001 | `scripts/02-reference.py` | Width and height describe the output. Both input dimensions include the extra two pixels. |
| CTK-EGRAPH-001 | `sources/comparison.tsv` | Compare costs per expression before summing. The input column and each control use the same tree metric. |

### Read a verification result

The repository's Gate scheduler distinguishes a suite, an item and a test case. A suite can contribute several items on a host. An item can execute a file containing multiple assertions in a particular check mode. For example, the Scheme workspace has 83 tests per mode, including the case that checks the entire Chibi sequence. A line reporting 83 tests and a line reporting 1,240 observations can therefore describe the same successful run.

From the research branch, the following commands show the planned dependency coverage and request the working verification run. The base excludes the original design material. Adding four workspaces changes the workspace list, so the complete run also includes checks for applications outside the five studies.

```sh
npm run gate -- plan test --base 532e962
npm run gate -- test --base 532e962
```

The original combined working request `r5606` passed 183 items. A focused checkpoint `r5663` passed 75. Both preceded the expanded workloads. A separate local run of Gate's own tests failed two timing assertions, one on CPU sampling and one on forecast latency. Repeating that suite in isolation passed all 29 items, with 285 passing tests and five skips. The thresholds remained unchanged. The observations are consistent with sensitivity to host load, although a passing repetition alone cannot establish the cause.

The five expanded application suites passed in focused local x64 Gate runs with checks disabled and enabled. Each mode ran nine automata tests, 83 Scheme tests, 31 relational tests, seven image tests and 16 equality tests, a total of 146. The second shared checkpoint `r5676` covers the revised code in `6b9ca84`. Its scope includes the tests and typechecks for all five changed applications and Gate itself. No source under `packages/` changed. This distinction is important when reading a verdict. The broad test describes the earlier revision. The later checkpoint selects the affected applications explicitly. The parent ticket includes `scripts/06-jobs.sql` to inspect individual jobs and separate execution from queue time. A job serving two requests appears twice under the same job ID. Count the job once if measuring total machine use. The expanded checkpoint passed all 95 items, with 94 run and one already proven. Both x64 and Arm64 passed 146 application tests in each mode. All six x64 typechecks passed. Gate itself recorded 285 passing tests and five skips. The entire checkpoint took 64 minutes 42 seconds. Its last Arm Scheme job spent 3,702.793 seconds in the queue and 179.755 seconds running. The queue accounts for most of the time a developer waited for this result.

The following files give the shortest path from a numerical claim in this chapter to its inputs.

| Observation | Reproduction path within its ticket |
|---|---|
| Independent box and weighted filter outputs | `CTK-HALIDE-001/scripts/02-reference.py` and `scripts/03-kernels.py` |
| On-call schedule counts and work | `CTK-MK-001/scripts/07-roster-reference.py`, `sources/roster-reference.txt` and `sources/roster.csv` |
| Per-support optimality checks and search work | `CTK-EGRAPH-001/scripts/05-bilinear.mjs` and `sources/bilinear.tsv` |
| Scheme compile and invocation intervals | `CTK-NANOPASS-001/scripts/02-measure.sh` and `scripts/03-measure.mjs` |
| Alphabet and minimization experiments | `CTK-AUTOMATA-001/scripts/02-reference.rkt` and the workspace's `test/lexer.test.ts` |

### What to test next

The next tests should attack assumptions that the current comparisons share. For a lexer, a long input with repeated failed lookahead would measure rescanning. For Scheme, running the same ordered observer through an independent native lowering would separate errors in the common Mid path from errors in the language transformations. For relational search, an answer prefix with a recursive branch would require an explicit scheduling contract before any comparison could be meaningful. For image scheduling, a second consumer would change the last use of each row. For expression optimization, an objective that charges a shared computation once would invalidate the tree recurrence.

The resulting design recommendation is specific. Keep the stage graph, graph views, dataflow solver, operation builders and pattern parser shared. Preserve the domain facts that make each compiler correct in its application. A new common facility becomes justified when two implementations need the same operation under the same assumptions and can demonstrate the agreement on a failing example. The difference between a recognizer and a lexer shows why both parts of that test matter. They share subset construction and partition refinement. They differ in precisely what an observer can distinguish.
