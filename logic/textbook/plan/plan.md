
# Building logic engines: a textbook plan for Prolog and Datalog

·

## The book in brief

In 20 chapters the reader builds two engines, one for Prolog and one for Datalog, and then joins them. The last part covers engines that update incrementally and engines that reason about equality.

A logic program says what follows from what. An engine decides three further things: the order of search, how terms and relations sit in memory, and which index finds the next match. Each chapter changes one of those three and keeps the answers the same.

- **Reader:** a programmer who knows one language well, plus arrays, hash tables and trees. No logic, compiler or database background is assumed.
- **Engine P:** a Prolog interpreter (chapters 2–5) that becomes a compiled abstract machine with indexing, garbage collection and constraints (6–11).
- **Engine D:** a bottom-up Datalog evaluator with planned joins, chosen indexes, negation and lattices (12–15).
- **Teaching rule:** the slow version comes first. Each optimisation appears only after the reader has measured the cost it removes.
- **Safety net:** chapter 1 builds a harness that compares answer sets. Every later engine must pass it before its speed counts.

### One program runs through the whole book

```

```

The graph has a cycle, so each strategy behaves visibly differently on the query `path(a,Y)`.

 | Strategy | Chapter | What the reader sees
 | Depth-first resolution | 3 | b, c, a, d, then the same four again, without end
 | Naive bottom-up | 12 | All 12 facts, after 40 rule matches
 | Semi-naive bottom-up | 12 | All 12 facts, after 16 rule matches
 | Tabling | 16 | Four answers, then it stops
 | Semi-naive with demand for `a` | 17 | Only 4 facts, after 5 rule matches
 | Delete `edge(c,a)`, then delete and rederive | 19 | All 12 facts are withdrawn and 6 come back

These results were run for this plan: the Prolog rows in SWI-Prolog 10.1.21, the others in a short Python evaluator. A rule match is one successful match of a whole rule body.

## What the research says

The research turned up no single book that goes from unification to a modern Datalog engine. The Prolog implementation books date from around 1990, and the newer Datalog texts mostly leave implementation out.

 | Existing work | What it teaches well | What it leaves for this book
 | [Aït-Kaci, Warren’s Abstract Machine](https://lara.epfl.ch/w/_media/cc09/wambook.pdf) (1991) | The Warren Abstract Machine (WAM), derived in steps from plain unification | Memory reclamation, just-in-time indexing, tabling, constraints, Datalog
 | [Boizumault, The Implementation of Prolog](https://www.degruyterbrill.com/document/doi/10.1515/9781400863440/html) (1993) | Control, term representation, `freeze` and `dif`, the WAM | Everything after 1993, and Datalog
 | [Van Roy, The Wonder Years](https://webperso.info.ucl.ac.be/~pvr/PRL-TR-36.pdf) (1993) | Survey of a decade of sequential Prolog compilers | It is a survey, so nothing is built
 | [Körner et al., Fifty Years of Prolog and Beyond](https://arxiv.org/pdf/2201.10816) (2022) | History, current systems, alternatives to the WAM, portability | Algorithms at the level needed to write one
 | [Ketsman and Koutris, Modern Datalog Engines](https://soft.vub.ac.be/Publications/2022/vub-tr-soft-22-21.pdf) (2022) | Evaluation, data layouts, indexes, optimisation across nine systems | Exercises and code, top-down engines in depth
 | [Krötzsch, Modern Datalog](https://drops.dagstuhl.de/storage/01oasics/oasics-vol138-rw2024+rw2025/OASIcs.RW.2024-2025.7/OASIcs.RW.2024-2025.7.pdf) (2025 lecture notes) | The language today: datatypes, aggregates, semirings | Implementation methods, which it says it largely omits

Four findings shaped the chapter order.

- **The WAM is one design among several.** SWI-Prolog extends the seven-instruction ZIP machine, B-Prolog uses a tree-oriented machine, and BinProlog compiles to continuations ([Körner et al., section 2.11](https://arxiv.org/pdf/2201.10816)). The book therefore derives the WAM and later takes it apart (chapter 18).
- **Tabling no longer requires rewriting the engine.** Desouter and colleagues built it as [a library of under 600 lines](https://arxiv.org/pdf/1507.08087) on top of delimited control. That makes it a feasible student project (chapter 16).
- **Datalog performance is now a question of joins, storage and state.** Recent engines compete on [semijoin filtering and plan sharing](https://arxiv.org/pdf/2511.00865), [worst-case optimal joins](https://arxiv.org/pdf/2604.20073) and [automatic choice of physical storage](https://arxiv.org/html/2602.05651v1). They get two full chapters (13 and 14).
- **Datalog and term rewriting have merged.** [egglog](https://arxiv.org/pdf/2304.04332) runs equality saturation as an extension of Datalog, which gives the book its last chapter.

## Table of contents at a glance

Twenty chapters in five parts: a slow, complete Prolog (1–5), the Prolog machine (6–11), the Datalog engine (12–15), the place where they meet (16–18), and current frontiers (19–20).

 | # | Chapter | Central content | Preliminaries | Concepts introduced
 | 1 | What a logic engine computes | The facts a program implies, found from both directions | None | Rule, query, least model, fixpoint
 | 2 | Terms and unification | Matching two descriptions that both have unknowns | 1 | Term, substitution, most general unifier, occurs check
 | 3 | Search as a machine | Resolution as a loop over explicit state | 2 | Choice point, trail, backtracking, continuation
 | 4 | Control: cut, negation, errors | Operations on the choice-point stack | 3 | Cut barrier, negation as failure, metacall, debugger ports
 | 5 | The language surface | Reader, writer, built-ins, conformance tests | 2, 4 | Operator precedence, standard order, error terms, modules
 | 6 | Terms in memory | Tagged cells in a flat array | 2, 3 | Tag, heap, structure copying, binding direction
 | 7 | Compiling unification | Specialising unify for a known clause head | 6 | Instruction, read and write mode, argument register
 | 8 | Compiling control | Calls, frames, cut, last-call optimisation | 3, 4, 7 | Environment, permanent variable, choice-point frame
 | 9 | Finding clauses | Indexing, and programs that change themselves | 8 | Clause selection, just-in-time index, logical update view
 | 10 | Reclaiming memory | Garbage collection next to backtracking | 6, 8, 9 | Root, early reset, heap segment, term handle
 | 11 | Suspended goals and constraints | Hooks on variable binding | 8, 10 | Attributed variable, propagator, constraint store
 | 12 | Bottom-up evaluation | Rules as set operations, repeated to a fixpoint | 1, 2 | Datalog, safe rule, delta, semi-naive evaluation
 | 13 | Joins | Choosing the order and the algorithm for a rule body | 12 | Join order, semijoin, worst-case optimal join
 | 14 | Storing relations, running in parallel | Data structures that serve the chosen joins | 13 | Covering index, trie, partitioning, skew
 | 15 | Negation, aggregation, lattices | When a rule may depend on absence or on a total | 4, 12 | Stratification, well-founded model, semilattice, provenance
 | 16 | Tabling | Goal-directed search that remembers and finishes | 3, 8, 12, 15 | Subgoal table, delimited continuation, completion
 | 17 | Demand | Bottom-up evaluation limited to the question | 12, 13, 16 | Binding pattern, magic predicate
 | 18 | Specialisation | Other machines, native code, compiled Datalog | 7, 8, 13, 14 | Partial evaluation, determinism analysis, dispatch
 | 19 | Incremental evaluation | Keeping answers right as facts come and go | 12, 14, 15 | Over-deletion, weighted set, partially ordered time
 | 20 | Equality | Terms and relations in one store | 2, 13, 14, 15 | Congruence closure, e-graph, equality saturation

## Part I. One meaning, two strategies (chapters 1–5)

Part I ends with a slow but complete Prolog whose every piece of state is visible. Later parts change how it is stored and compiled, never what it answers.

### 1. What a logic engine computes

*What is the answer to a logic program, before any engine runs it?*

- Facts, rules and queries, written and read aloud
- The set of facts a program implies: the least model
- Bottom-up: apply every rule until nothing new appears
- Top-down: start from the query and work back to facts
- Same answers, different work: comparing two hand traces

**Why here.** Readers who meet Prolog’s search first often mistake the search order for the meaning. A fixed set of implied facts gives every later engine something to be tested against.

**Preliminaries.** Sets, functions and loops.

**Introduces.** Fact, rule, clause, query, ground atom, relation, least model, fixpoint, soundness, completeness.

**Build and check.** Two evaluators for variable-free rules, one per direction, and the harness that compares their answer sets.

**Likely confusion.** Reading `:-` as assignment or as a function definition. It states that the head follows from the body.

**Sources.** Van Emden and Kowalski 1976; [Krötzsch lecture notes](https://drops.dagstuhl.de/storage/01oasics/oasics-vol138-rw2024+rw2025/OASIcs.RW.2024-2025.7/OASIcs.RW.2024-2025.7.pdf); [Berkeley CS294 Datalog notes](https://inst.eecs.berkeley.edu/~cs294-260/sp24/2024-02-05-datalog).

### 2. Terms and unification

*What does it mean for two descriptions to match when both contain unknowns?*

- Terms as trees, variables as unknowns
- Substitutions and the most general unifier
- Six unifications worked by hand, two of which fail
- Binding variables in place: reference chains and dereferencing
- The occurs check: its cost, its omission, and cyclic terms
- Bound variables as union-find classes

**Why here.** In pure Prolog, unification is the only operation that moves data. Every machine in Part II exists to make it cheaper. Teaching it over trees first separates the idea from any memory encoding.

**Preliminaries.** Chapter 1; recursion over trees.

**Introduces.** Term, functor, arity, substitution, most general unifier, dereferencing, occurs check, rational tree, union-find.

**Build and check.** `unify` over tree nodes with in-place binding. Property tests confirm that both sides become equal and that argument order does not matter.

**Likely confusion.** Treating `=` as arithmetic. `X = 1+2` binds `X` to a tree with two leaves.

**Sources.** Robinson 1965; Martelli and Montanari 1982; Norvig, *Paradigms of AI Programming*, chapter 11.

### 3. Search as a machine

*How does an engine try alternatives and undo a wrong guess?*

- One resolution step: replace a goal with a clause body
- Fresh variables for every use of a clause
- The search tree and depth-first order
- Goal list, choice points and trail as explicit data
- Backtracking as restoring a recorded state
- Where depth-first search loses answers: the cyclic graph
- Sidebar: fair search with streams, as in miniKanren

**Why here.** An interpreter written with host-language recursion hides the state that later chapters manipulate. With that state explicit, chapter 8 can compile it instead of inventing it.

**Preliminaries.** In-place binding (2); stacks.

**Introduces.** Resolution, clause renaming, search tree, choice point, trail, backtracking, continuation (the goals still to run), incompleteness.

**Build and check.** A pure Prolog interpreter as one loop over explicit state, with a printed step trace for `append/3`. The `path` program must repeat its four answers.

**Likely confusion.** Thinking that failure is an error, or that backtracking re-runs earlier work. It restores a state and takes the next clause.

**Sources.** [Tarau, A Hitchhiker’s Guide to Reinventing a Prolog Machine](https://drops.dagstuhl.de/entities/document/10.4230/OASIcs.ICLP.2017.10), which derives a machine from a tiny meta-interpreter; Sterling and Shapiro, *The Art of Prolog*.

### 4. Control: cut, negation and errors

*Which constructs act on the search itself?*

- Cut: discard choice points back to a recorded mark
- If-then-else and `once/1`, and which cuts are local
- Negation as failure, and when it gives wrong answers
- `call/N` and goals built at run time
- `catch/3` and `throw/1`: unwinding to a frame
- The four-port debugger as an instrument on the machine

**Why here.** Each construct is a short operation on the choice-point stack, which the reader has just built. The debugger belongs here because its ports are that machine’s transitions.

**Preliminaries.** Choice point, trail, continuation (3).

**Introduces.** Cut barrier, determinism, negation as failure, floundering, metacall, exception frame, call/exit/redo/fail ports.

**Build and check.** All of the above in the interpreter, plus a tracer. Tests cover cut inside `call/1`, inside negation and inside a condition.

**Likely confusion.** Reading `\+ G` as “G is false”. It means that a finite search for `G` failed under the current bindings.

**Sources.** Clark 1978 on negation as failure; Byrd 1980 on the box model; ISO/IEC 13211-1.

### 5. The language surface: reader, built-ins and conformance

*What must agree before a program can move between systems?*

- Tokens and operator-precedence parsing
- `op/3`: a grammar that programs can change
- Writing terms back so that they read in again unchanged
- Text: atoms, character lists and strings
- Built-ins, standard errors and the standard order of terms
- Modules as name resolution at load time
- Conformance suites used as a specification

**Why here.** Real programs and public test suites need the full syntax. Fixing the behaviour now gives Part II something exact to preserve.

**Preliminaries.** Terms (2); exceptions (4); basic tokenising.

**Introduces.** Operator priority, quoting, standard order, instantiation and type errors, flags, modules, conformance test.

**Build and check.** Reader, writer, a core of ISO built-ins, and a runner for published conformance tables. A property test checks that writing then reading returns the same term.

**Likely confusion.** `-1`, `- 1` and `-(1)`, and the three meanings of `"abc"` across systems.

**Sources.** ISO/IEC 13211-1; [Logtalk’s conformance tests](https://logtalk.org/releasenotes.html); [ISO WG17 minutes 2025](http://www.complang.tuwien.ac.at/ulrich/iso-prolog/2025-minutes); Neumerkel’s conformity tables; [Körner et al., Part II](https://arxiv.org/pdf/2201.10816) on portability.

## Part II. The Prolog machine (chapters 6–11)

Part II compiles the interpreter in two halves, data and then control. It then adds the three things a usable system needs: indexing, garbage collection and suspension.

### 6. Terms in memory

*Where does a term live, and what does one memory cell say?*

- Profiling the Part I interpreter: allocation dominates
- Tagged cells in a flat array
- Structure copying compared with structure sharing
- Variables as self-references, and which way to bind two of them
- Lists, text and partially known strings
- Interned atoms, big integers and floats
- Unification again, over cells and with an explicit stack

**Why here.** Every compiled instruction reads or writes these cells. Settling the layout first means the next chapter introduces one new idea, not two.

**Preliminaries.** Unification (2); trail (3); integers used as array indexes, and bit fields.

**Introduces.** Cell, tag, heap (global stack), self-reference, binding direction, structure copying, structure sharing, interning, partial string.

**Build and check.** The chapter 3 interpreter moved onto a cell array, with allocation counts and times before and after.

**Likely confusion.** The Prolog heap is a stack that backtracking cuts back. It is not a general allocator’s heap.

**Sources.** [Aït-Kaci](https://lara.epfl.ch/w/_media/cc09/wambook.pdf); [Van Roy](https://webperso.info.ucl.ac.be/~pvr/PRL-TR-36.pdf); [Scryer Prolog](https://github.com/mthom/scryer-prolog), which stores character lists as packed UTF-8.

### 7. Compiling unification

*What is left to do at run time when one side is known in advance?*

- Specialising `unify` by hand for one clause head
- The caller builds, the clause head matches
- The `put`, `get` and `unify` instruction families
- Read mode and write mode
- Argument registers and register allocation
- Nested terms and the order in which to flatten them
- Reading the disassembly of your own output

**Why here.** Deriving the instructions by specialising chapter 6’s `unify` makes the WAM a result the reader reaches, not a list to memorise. The same idea returns in chapter 18 for a whole engine.

**Preliminaries.** Cells and heap (6); unification (2).

**Introduces.** Abstract machine, instruction, specialisation, read mode, write mode, argument register, temporary variable, first and later occurrence.

**Build and check.** A compiler for facts and single-goal queries. Random terms are run through compiled code and the interpreter, and results must agree.

**Likely confusion.** The names: `put` is the caller loading arguments, `get` is the clause head taking them.

**Sources.** D. H. D. Warren 1983; [Aït-Kaci](https://lara.epfl.ch/w/_media/cc09/wambook.pdf); D. S. Warren, “WAM for Everyone”, in *Declarative Logic Programming* (2018).

### 8. Compiling control

*How do goal lists and choice points become stack frames and registers?*

- `call`, `proceed` and the continuation register
- Environments, and variables that outlive a call
- Choice-point frames: `try`, `retry`, `trust`
- One stack or two
- Cut in compiled code
- Last-call optimisation, and variables that would dangle
- Metacalls, exceptions and built-ins from compiled code

**Why here.** Each WAM register is the compiled form of a field in chapter 3’s state record. A two-column table maps every old field to its new home.

**Preliminaries.** Continuation, choice point, trail (3); cut barrier (4); compiled unification (7).

**Introduces.** Environment, permanent variable, choice-point frame, cut register, last-call optimisation, unsafe variable.

**Build and check.** A complete compiled Prolog that passes chapter 5’s conformance runner. A deterministic loop must run in constant stack space.

**Likely confusion.** Being last in the body is not enough to free the frame. No choice point newer than the frame may remain.

**Sources.** [Aït-Kaci](https://lara.epfl.ch/w/_media/cc09/wambook.pdf); D. H. D. Warren 1983; Debray on register allocation.

### 9. Finding clauses: indexing and changing programs

*How does the engine avoid trying clauses that cannot match?*

- Counting choice points that should never exist
- Switching on the first argument
- Other arguments, several arguments, nested arguments
- Just-in-time indexes built from the calls actually seen
- When an index costs more than it saves
- `assert` and `retract` under the logical update view
- Indexes over changing predicates, and freeing erased clauses

**Why here.** An index does more than speed up lookup. It removes choice points, which makes last-call optimisation (8) apply and lets more memory be reclaimed (10).

**Preliminaries.** Choice-point frames, last-call optimisation (8); hash tables.

**Introduces.** Clause selection, first-argument indexing, multi-argument indexing, just-in-time indexing, dynamic predicate, logical update view, clause generation.

**Build and check.** A just-in-time indexer. The test suite reports choice points created before and after, and a large fact table is queried by its second argument.

**Likely confusion.** Adding cuts to fix leftover choice points that a better index would never create.

**Sources.** [Santos Costa, Sagonas and Lopes on demand-driven indexing](https://rd.springer.com/content/pdf/10.1007%2F978-3-540-74610-2_27.pdf); [Santos Costa on dynamic predicates](https://www.dcc.fc.up.pt/~ricroc/homepage/publications/stampa/2009-EPIA-B.pdf); [The YAP Prolog System](https://arxiv.org/pdf/1102.3896); [SWI-Prolog manual on just-in-time indexing](https://sources.debian.org/data/main/s/swi-prolog/7.2.3%2Bdfsg-6/man/Manual/jitindex.html).

### 10. Reclaiming memory

*What can be freed when a program never backtracks?*

- What backtracking already frees at no cost
- Deterministic programs that fill memory anyway
- Finding roots: registers, environments, choice points
- Reachable is not the same as needed: early reset
- Mark and slide, which keeps cell order
- Copying collection, and what losing the order breaks
- Generational and incremental collection
- Atoms, clauses, and handles held by host programs

**Why here.** The collector’s roots are the frames of chapter 8, and determinism (9) decides how much is live. The embedding interface also belongs here, because a term held by a host program is one more root.

**Preliminaries.** Heap order and trail (6); frames (8); determinism (9).

**Introduces.** Instant reclaiming, heap segment, root, liveness, early reset, mark-and-slide, segment-preserving copying, term handle.

**Build and check.** A sliding collector with a stress mode that collects at every call. The whole test suite must pass in that mode. A small embedding interface then exposes term handles.

**Likely confusion.** Expecting a standard collector to drop in. Backtracking relies on heap order, and a plain copying collector destroys it.

**Sources.** [Appleby et al. 1988](https://cacm.acm.org/?p=10940); [Vandeginste and Demoen on incremental copying](https://arxiv.org/pdf/cs/0601003); [Sagonas and Demoen on segment order](https://user.it.uu.se/~kostis/Papers/padl02.html). [Scryer Prolog](https://github.com/mthom/scryer-prolog) still lists its compacting collector as in progress, which makes it a useful live case.

### 11. Suspended goals and constraints

*What if a goal cannot run until it knows more?*

- `freeze/2`: a goal that waits for a binding
- Attributed variables: one hook inside `bind`
- `dif/2`, done correctly
- Finite domains and propagators
- The propagation queue, run to a fixpoint
- Labelling: search after propagation
- Constraint Handling Rules: rules over a store of constraints
- Reporting goals that are still suspended

**Why here.** The whole chapter needs one new hook in the engine, so it tests whether the machine is understood. Propagation to a fixpoint also prepares Part III.

**Preliminaries.** Binding (2, 6); calls from compiled code (8); the trail as a record of old values (10).

**Introduces.** Coroutining, attributed variable, wake-up, value trail, constraint store, propagator, bounds and domain consistency, labelling, residual goal.

**Build and check.** `freeze`, `dif` and a small finite-domain solver written as a Prolog library. N-queens is solved by generate-and-test and by constraints, with search nodes counted.

**Likely confusion.** Expecting propagation alone to find solutions. It narrows domains, and search finishes the job.

**Sources.** [SICStus Prolog, the first 25 years](https://arxiv.org/pdf/1011.5640); [Carlsson et al., finite domain solver](https://link.springer.com/doi/10.1007/BFb0033845); [Holzbaur and Frühwirth, compiling CHR](https://rd.springer.com/content/pdf/10.1007/10704567_7.pdf); [the K.U.Leuven CHR system](https://lirias.kuleuven.be/retrieve/33588).

## Part III. The Datalog engine (chapters 12–15)

Part III removes nested terms, mutable bindings and undo, then looks at what the engine gains. A reader who only wants Datalog can start here after chapters 1 and 2.

### 12. Bottom-up evaluation

*What becomes possible when terms cannot nest?*

- Dropping function symbols: finitely many facts, so evaluation ends
- Safe rules: every head variable is bound by the body
- Relations as sets, rules as set operations
- Naive evaluation: 40 rule matches on the running graph
- Semi-naive evaluation: 16 rule matches for the same facts
- Rules with more than one recursive goal
- The dependency graph, and evaluating its components in order

**Why here.** Part II made bindings and undo fast. Datalog needs neither, which shows which costs came from logic programming and which came from depth-first search over terms.

**Preliminaries.** Fixpoint (1); variables and matching (2); hash maps.

**Introduces.** Datalog, input and derived relations (EDB, IDB), range restriction, delta, naive evaluation, semi-naive evaluation, dependency graph, strongly connected component.

**Build and check.** A semi-naive evaluator over sets of tuples that prints its deltas each round. Its answers must equal those of chapter 1’s evaluators.

**Likely confusion.** Joining new facts only with new facts. New must also meet old, in both positions.

**Sources.** Abiteboul, Hull and Vianu, *Foundations of Databases*, chapters 12–13; [Ketsman and Koutris](https://soft.vub.ac.be/Publications/2022/vub-tr-soft-22-21.pdf), chapters 2–3; [Krötzsch, Datalog implementation slides](https://ddll.inf.tu-dresden.de/w/images/4/48/Lecture-14-datalog-implementation-4.pdf).

### 13. Joins

*In what order should a rule body be matched, and can every order be bad?*

- Nested loops with an index; hash joins
- One rule, two orders, very different costs on skewed data
- Planning without statistics, and while relations still grow
- Semijoin reduction: removing rows that cannot contribute
- The triangle rule, where every pairwise plan does too much work
- Worst-case optimal joins: Leapfrog Triejoin, one variable at a time
- Free Join: one plan space that contains both kinds

**Why here.** In Prolog the programmer’s goal order is the plan. In Datalog the engine may choose, because order cannot change the answers. This is the first chapter where that freedom pays.

**Preliminaries.** Rules as joins, deltas (12); sorting and binary search.

**Introduces.** Index nested-loop join, hash join, join order, cardinality, semijoin, output-size bound, worst-case optimal join, trie iterator.

**Build and check.** A planner with an `explain` view, a pairwise evaluator and a Leapfrog Triejoin. Both evaluators run the triangle rule on a skewed graph.

**Likely confusion.** Assuming that worst-case optimal means fastest. The [Free Join paper](https://arxiv.org/pdf/2301.10841) reports that such joins lose to binary plans on typical acyclic queries.

**Sources.** [Veldhuizen, Leapfrog Triejoin](https://arxiv.org/pdf/1210.0481); [From Binary Join to Free Join](https://par.nsf.gov/servlets/purl/10518785), which derives it step by step; [FlowLog](https://arxiv.org/pdf/2511.00865) on planning without statistics.

### 14. Storing relations and running in parallel

*Which data structure serves the joins that were chosen?*

- What a rule asks of a relation: scan a range, test, insert if new
- Sorted arrays, B-trees, hash tables and tries, measured side by side
- Covering every search with the fewest indexes
- Dense relations and equivalence relations
- Rows, columns, and merging the delta
- Parallel outer loops and concurrent insertion
- Partitioning across machines, and skew
- What changes on a GPU

**Why here.** Chapter 13 fixes the access patterns, so structures can now be judged against real demands. Parallelism belongs beside them, because concurrent insertion is a storage problem.

**Preliminaries.** Join plans, tries (13); threads and locks.

**Introduces.** Covering index, index selection, cache-conscious B-tree, dense trie, optimistic locking, hash partitioning, skew.

**Build and check.** Three storage structures behind one interface, then a parallel outer loop. The workload is a points-to analysis of a real program.

**Likely confusion.** Adding threads to repair a bad join order. Extra cores do not change how the work grows.

**Sources.** Soufflé’s [B-tree](https://davidwzhao.github.io/pdf/PPOPP2019.pdf), [Brie](https://davidwzhao.github.io/pdf/PMAM2019.pdf) and [equivalence relation](https://conferences.computer.org/pact/2019/pdfs/PACT2019-2tEkxmW1ZYI1p1wcV5R7bj/5hoeIxkKKMjP0Xn6J47PeL/753fjkqs4k8Rfgdqwmcpa.pdf); [PlayLog on choosing representations](https://arxiv.org/html/2602.05651v1); [distributed worst-case optimal Datalog](https://arxiv.org/pdf/2610.12692); [Datalog on the GPU](https://arxiv.org/html/2311.02206v2); Subotić et al. 2018 on index selection.

### 15. Negation, aggregation and lattices

*When may a rule depend on a fact being absent, or on a total?*

- Why negation breaks the fixpoint argument
- Stratified negation: finish one layer before asking about it
- Well-founded semantics: true, false and undefined
- Stable models, and what an answer-set grounder does
- Aggregates after recursion and inside it: shortest path
- Columns that hold lattice values and merge on conflict
- Provenance: storing enough to explain a fact

**Why here.** All seven topics ask one question: does adding facts ever remove a conclusion? Provenance fits here because proof height is one more value that merges by taking the minimum.

**Preliminaries.** Fixpoint and evaluation order (12); negation as failure (4). Partial orders are taught in the chapter.

**Introduces.** Monotonicity, stratification, well-founded model, stable model, grounding, semilattice, recursive aggregate, provenance, proof tree.

**Build and check.** Stratified negation, a minimum-valued column for shortest paths, and an `explain` command that prints a proof tree.

**Likely confusion.** Assuming that any aggregate is safe inside recursion. `min` can be; an ordinary `count` is not.

**Sources.** Van Gelder, Ross and Schlipf 1991; Gelfond and Lifschitz 1988; Madsen et al. on Flix 2016; [Provenance for Large-scale Datalog](https://arxiv.org/pdf/1907.05045); [Krötzsch](https://drops.dagstuhl.de/storage/01oasics/oasics-vol138-rw2024+rw2025/OASIcs.RW.2024-2025.7/OASIcs.RW.2024-2025.7.pdf) on aggregates and semirings.

## Part IV. Where the two meet (chapters 16–18)

Tabling gives Prolog a fixpoint, and demand gives Datalog a goal. After both, the reader can state precisely how far the two strategies are the same.

### 16. Tabling

*How can goal-directed search remember what it has already proved?*

- Why a memo table alone fails: a goal that calls itself
- Generators, consumers, and suspending a goal midway
- Delimited control: `reset/3` and `shift/1` capture the rest of a goal
- Tabling as a library on top of them
- Completion: knowing that no more answers can arrive
- Answer tries; matching a call by variant or by subsumption
- Keeping only the best answer; well-founded negation
- The same ideas inside the machine: SLG resolution and the SLG-WAM

**Why here.** Tabling needs continuations from Part II and deltas and components from Part III. Taught before either, it looks like caching with unexplained bookkeeping.

**Preliminaries.** Continuation (3); environments (8); deltas and strongly connected components (12); well-founded semantics and lattices (15).

**Introduces.** Subgoal table, variant call, generator, consumer, delimited continuation, completion, answer trie, answer subsumption, SLG resolution.

**Build and check.** `reset` and `shift` in the compiled engine, then a tabling library in Prolog. The running query now returns four answers and stops.

**Likely confusion.** Equating tabling with memoisation. The hard part is serving a goal whose own table is still incomplete.

**Sources.** [Tabling as a Library with Delimited Control](https://arxiv.org/pdf/1507.08087); [Abdallah’s multi-prompt version](https://arxiv.org/pdf/1708.07081); [SWI-Prolog’s tabling source](https://eu.swi-prolog.org/pldoc/doc/usr/lib/swipl/boot/tabling.pl); Chen and Warren 1996 on SLG; Swift and Warren 2012 on XSB.

### 17. Demand: making bottom-up evaluation answer a question

*How can bottom-up evaluation skip facts nobody asked about?*

- The waste: 12 facts computed when 4 were wanted
- Binding patterns: which arguments a call knows
- Passing bindings sideways through a rule body
- The magic-set transformation, first by hand and then as a program
- Supplementary relations that avoid repeated joins
- Magic facts beside subgoal tables: the same set of calls
- When demand costs more than it saves, and when it breaks stratification

**Why here.** Directly after tabling, the reader can put the magic facts and the table entries for one query next to each other. The two directions of chapter 1 turn out to visit the same subgoals.

**Preliminaries.** Semi-naive evaluation (12); join order (13); subgoal tables (16, needed only for section 6).

**Introduces.** Adornment, sideways information passing, magic predicate, supplementary predicate, demand transformation.

**Build and check.** A source-to-source pass in Engine D. On the running query, 12 facts drop to 4 and 16 rule matches drop to 5.

**Likely confusion.** Thinking that the rewritten program means something else. For the query asked, the answers are identical.

**Sources.** Bancilhon, Maier, Sagiv and Ullman 1986; Beeri and Ramakrishnan 1991; [Ketsman and Koutris](https://soft.vub.ac.be/Publications/2022/vub-tr-soft-22-21.pdf), section 5.1; Tekle and Liu 2011, comparing magic sets with subsumptive tabling.

### 18. Specialisation: other machines and native code

*How much of the engine can be computed before the program runs?*

- The WAM reconsidered: what can move or disappear
- Other designs: ZIP, tree-oriented machines, clauses compiled to continuations
- Instruction dispatch and merged instructions
- Modes, types and determinism: what analysis can guarantee
- Native code and just-in-time compilation for Prolog
- Datalog: specialising the evaluator to one program
- Interpret or compile: counting build time as well as run time
- Choosing a design: a decision table by workload

**Why here.** Specialisation needs something to specialise and a profile that justifies it. The reader now has two engines and measurements of both. One idea, partial evaluation, explains the WAM and compiled Datalog together.

**Preliminaries.** Specialised unification (7); frames (8); join plans (13); storage (14).

**Introduces.** Dispatch, merged instruction, binarisation, mode, determinism analysis, partial evaluation, Futamura projection, relational intermediate code.

**Build and check.** Either merged instructions for Engine P chosen from a profile, or generated source code from Engine D. Both report build time and run time.

**Likely confusion.** Expecting native code to be the largest gain. Indexes, join order and data structures usually change more.

**Sources.** [Körner et al., section 2.11](https://arxiv.org/pdf/2201.10816); [Van Roy](https://webperso.info.ucl.ac.be/~pvr/PRL-TR-36.pdf); [The BinProlog Experience](https://arxiv.org/pdf/1102.1178); [a tracing just-in-time compiler for Prolog](https://dl.acm.org/ft_gateway.cfm?id=1836102); Jordan, Scholz and Subotić 2016 on Soufflé; Somogyi, Henderson and Conway 1996 on Mercury.

## Part V. Current frontiers (chapters 19–20)

Both chapters extend ideas the reader already owns. Deltas extend from rounds to time, and unification extends from one search branch to a whole database.

### 19. Incremental evaluation

*What must change when one input fact changes?*

- Insertions: semi-naive evaluation simply continues
- Deletions, and why counting proofs fails on cycles
- Delete and rederive: withdraw too much, then restore
- Looking for another proof before deleting
- Changes as sets with positive and negative weights
- Change inside iteration: differential dataflow and DBSP
- Incremental tabling in Prolog
- The memory price of keeping enough state

**Why here.** Semi-naive evaluation already treats each round as a change to the last. This chapter applies the same delta across time. Recursion with deletion is where intuition fails.

**Preliminaries.** Deltas (12); storage (14); evaluation layers (15); tabling (16, needed only for section 7).

**Introduces.** Materialisation, proof counting, over-deletion, rederivation, weighted set, stream operator, partially ordered time.

**Build and check.** Delete-and-rederive in Engine D, then a small weighted-set version. After each random update, both must equal a full recomputation.

**Likely confusion.** Trusting proof counts under recursion. Add `edge(s,a)` to the running graph and delete it again: four false `path(s,_)` facts survive, each supported by the others.

**Sources.** [Motik et al., maintenance revisited](https://www.cs.ox.ac.uk/boris.motik/pubs/mnph19maintenance-revisited.pdf); [Optimised Maintenance of Datalog Materialisations](https://arxiv.org/pdf/1711.03987); [DBSP](https://arxiv.org/pdf/2203.16684); [Datalog as a higher-order DBSP program](https://ceur-ws.org/Vol-3801/paper1.pdf); [FlowLog](https://arxiv.org/pdf/2511.00865).

### 20. Equality: terms and relations in one store

*What if the engine may discover that two things are the same?*

- Equality stored as an ordinary relation grows quadratically
- Union-find as a storage structure
- Functions as relations with a key, and what to do on conflict
- Congruence: restoring consistency after a merge
- E-graphs and equality saturation
- Matching patterns by joining relations
- egglog: deltas, lattices and equality in one engine
- Extraction: choosing one good term from many
- Open problems

**Why here.** The chapter joins Prolog’s terms (2) to Datalog’s relations (12–15). Chapter 2 used union-find for variables in one branch. Here it covers every term in the database, with no undo.

**Preliminaries.** Union-find (2); joins (13); specialised storage (14); merging lattice values (15).

**Introduces.** E-class, e-node, congruence closure, functional dependency repair, rebuilding, relational pattern matching, equality saturation, extraction.

**Build and check.** Equality added to Engine D, used twice: to simplify small arithmetic expressions, and for a points-to analysis that merges pointers.

**Likely confusion.** Reading a rewrite rule as replacement. Both forms stay in the store, so saturation may never end without a limit.

**Sources.** [Better Together: Unifying Datalog and Equality Saturation](https://arxiv.org/pdf/2304.04332); [Database Theory in Action: Search-Based Program Optimization](https://drops.dagstuhl.de/storage/00lipics/lipics-vol328-icdt2025/html/LIPIcs.ICDT.2025.34/LIPIcs.ICDT.2025.34.html); [Soufflé’s equivalence relation](https://conferences.computer.org/pact/2019/pdfs/PACT2019-2tEkxmW1ZYI1p1wcV5R7bj/5hoeIxkKKMjP0Xn6J47PeL/753fjkqs4k8Rfgdqwmcpa.pdf); Willsey et al. 2021 on egg; Zhang et al. 2022 on relational pattern matching.

## Dependencies and reading paths

The Prolog and Datalog tracks share only chapters 1 and 2, so either can be read or taught first.

Labels on the arrows name the ideas each group hands on. Within a group, chapters are read in order.

 | Reader | Path | Result
 | Wants to write a Prolog | 1–12, then 16 (sections 1–6) and 18 (sections 1–5) | A compiled Prolog with constraints and tabling
 | Wants to write a Datalog engine | 1, 2, 12–15, then 17, 19, 20 | A planned, incremental engine with equality
 | Works on compilers or program analysis | 1, 2, 12–15, 18 (sections 6–8), 20 | A points-to analysis on a specialised engine
 | Teaches one 14-week term | 1–4, 6–9, 12, 13, 15–17, plus a project week | Both engines in basic form, and their meeting point

Three chapters name a preliminary that is needed for a single section only: 17 and 19 use tabling (16) once each, and 15 uses negation as failure (4).

## Sources

Linked works were found during this research and read at least in extract. Works in the second table are standard references listed from memory, so confirm their details before citing them.

### Found and linked

 | Topic | Source | Use it for | Chapters
 | Overview | [Fifty Years of Prolog and Beyond](https://arxiv.org/pdf/2201.10816) | Lineage of the main systems | 5, 18
 | Overview | [Modern Datalog Engines](https://soft.vub.ac.be/Publications/2022/vub-tr-soft-22-21.pdf) | Vocabulary for Part III | 12–15, 17
 | Overview | [Modern Datalog lecture notes](https://drops.dagstuhl.de/storage/01oasics/oasics-vol138-rw2024+rw2025/OASIcs.RW.2024-2025.7/OASIcs.RW.2024-2025.7.pdf) | Language features and exercises in Nemo | 1, 12, 15
 | Machine | [Warren’s Abstract Machine](https://lara.epfl.ch/w/_media/cc09/wambook.pdf) | The stepwise derivation | 6–8
 | Machine | [The Wonder Years](https://webperso.info.ucl.ac.be/~pvr/PRL-TR-36.pdf) | Optimisations and their reasons | 6, 8, 18
 | Machine | [Hitchhiker’s Guide](https://drops.dagstuhl.de/entities/document/10.4230/OASIcs.ICLP.2017.10) | A small design that skips the WAM | 3, 6, 18
 | Machine | [The BinProlog Experience](https://arxiv.org/pdf/1102.1178) | Continuation-passing Prolog | 18
 | Machine | [Tracing compiler for Prolog](https://dl.acm.org/ft_gateway.cfm?id=1836102) | Just-in-time compilation | 18
 | Indexing | [Demand-driven indexing](https://rd.springer.com/content/pdf/10.1007%2F978-3-540-74610-2_27.pdf) and [the dynamic-predicate follow-up](https://www.dcc.fc.up.pt/~ricroc/homepage/publications/stampa/2009-EPIA-B.pdf) | Just-in-time indexes | 9
 | Memory | [Appleby et al.](https://cacm.acm.org/?p=10940), [Vandeginste and Demoen](https://arxiv.org/pdf/cs/0601003) | Sliding and copying collectors | 10
 | Constraints | [SICStus, the first 25 years](https://arxiv.org/pdf/1011.5640) | Attributed variables in a production engine | 11
 | Constraints | [Optimizing compilation of CHR](https://arxiv.org/pdf/cs.PL/0408025) | Indexes for multi-headed rules | 11
 | Tabling | [Tabling as a Library](https://arxiv.org/pdf/1507.08087) | The chapter’s main project | 16
 | Joins | [Leapfrog Triejoin](https://arxiv.org/pdf/1210.0481), [Free Join](https://arxiv.org/pdf/2301.10841) | The two join families, then one | 13
 | Engines | [FlowLog 2025](https://arxiv.org/pdf/2511.00865) and [2026](https://arxiv.org/pdf/2607.23971) | Planning, sharing, incremental running | 13, 19
 | Storage | [B-tree](https://davidwzhao.github.io/pdf/PPOPP2019.pdf), [Brie](https://davidwzhao.github.io/pdf/PMAM2019.pdf), [PlayLog](https://arxiv.org/html/2602.05651v1) | Structures and how to choose one | 14
 | Scale | [GPU joins](https://arxiv.org/pdf/2604.20073), [distributed joins](https://arxiv.org/pdf/2610.12692) | 2026 results on parallel Datalog | 14
 | Explanation | [Provenance for Large-scale Datalog](https://arxiv.org/pdf/1907.05045) | Proof trees for large programs | 15
 | Change | [DBSP](https://arxiv.org/pdf/2203.16684), [Motik et al.](https://www.cs.ox.ac.uk/boris.motik/pubs/mnph19maintenance-revisited.pdf) | Weighted sets; deletion algorithms | 19
 | Equality | [egglog](https://arxiv.org/pdf/2304.04332) | Datalog with equality | 20

### Standard references, from memory

 | Work | Use it for | Chapters
 | Maier and Warren, *Computing with Logic* (1988) | Closest ancestor: builds engines for ever larger logic languages | 1–3, 12
 | Norvig, *Paradigms of AI Programming* (1992), chapters 11–12 | A Prolog interpreter, then a compiler, in readable Lisp | 2, 3, 7
 | Sterling and Shapiro, *The Art of Prolog* | Meta-interpreters and exercises | 3, 4
 | Abiteboul, Hull and Vianu, *Foundations of Databases* (1995) | Datalog theory with proofs | 12, 15, 17
 | Kifer and Liu (eds.), *Declarative Logic Programming* (2018) | Survey chapters on the WAM, tabling and semantics | 7, 15, 16
 | D. H. D. Warren, *An Abstract Prolog Instruction Set* (1983) | The original WAM report | 7, 8
 | Chen and Warren, *Tabled Evaluation with Delaying* (1996) | SLG resolution | 16
 | Willsey et al., *egg* (2021); Zhang et al., *Relational E-Matching* (2022) | E-graph rebuilding; matching as joins | 20
 | Nystrom, *Crafting Interpreters* (2021) | A teaching model: one language, implemented twice | Whole book

### Engines worth reading as code

 | Engine | Read it for | Chapters
 | [Scryer Prolog](https://github.com/mthom/scryer-prolog) (Rust) | A recent WAM that follows Aït-Kaci’s book | 6–11
 | SWI-Prolog (C and Prolog) | A non-WAM machine, just-in-time indexing, [tabling source](https://eu.swi-prolog.org/pldoc/doc/usr/lib/swipl/boot/tabling.pl) | 8, 9, 16
 | GNU Prolog | Compilation to native code | 18
 | XSB | Tabling inside the machine | 16
 | [Hitchhiker Prolog ports](https://github.com/CapelliC/hhprolog) (JavaScript, C++) | A complete small engine | 3, 6
 | Soufflé (C++) | Index selection, generated code | 13, 14, 18
 | Ascent (Rust) | Datalog as compile-time macros, lattices | 15, 18
 | Nemo | The engine used in the Dresden lecture notes | 12, 15
 | Differential Dataflow (Rust) | Incremental iteration | 19
 | egglog (Rust) | Equality in a Datalog engine | 20

## Scope and open decisions

Four subjects are left out so that 20 chapters are enough: higher-order logic programming (λProlog), probabilistic logic programming, parallel Prolog, and the conflict-driven search inside answer-set solvers. Chapter 15 stops at grounding.

These decisions change the manuscript most.

- **Implementation language.** Recommended: pseudocode in the text and one reference implementation. Terms are integers in a flat array, so Rust, Go, C or Zig would all work, and the host’s own collector does not hide chapter 10.
- **One codebase or two.** Recommended: two engines that share the reader, term printer and test harness. They join in chapter 16.
- **How much WAM.** Recommended: derive it fully in chapters 7 and 8. The shorter alternative follows Tarau’s design and moves the WAM to chapter 18.
- **Datalog first or Prolog first.** The order above starts with Prolog because terms and unification come early. A database course can teach Part III straight after chapter 2.
- **Target length.** Chapters 8, 13 and 16 carry the most new concepts. Each may need to be split into two sittings.

Not checked: whether each listed engine is still maintained, and whether every published benchmark can be reproduced. Performance figures in the cited papers are their authors’ own.
