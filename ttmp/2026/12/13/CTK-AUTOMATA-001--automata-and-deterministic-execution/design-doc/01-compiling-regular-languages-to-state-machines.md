---
Title: Compiling regular languages to state machines
Ticket: CTK-AUTOMATA-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/query/src/compile.ts
      Note: Stage boundary example
    - Path: repo://packages/toolkit/src/function.ts
      Note: GraphView contract
    - Path: repo://packages/toolkit/src/std/graph.ts
      Note: Depth first traversal
    - Path: repo://ttmp/2026/12/13/CTK-AUTOMATA-001--automata-and-deterministic-execution/scripts/01-probe.mjs
      Note: Reproducible design experiment
ExternalSources:
    - https://docs.racket-lang.org/automata/index.html
Summary: "Can a labeled transition system use toolkit graph algorithms without losing its alphabet?"
LastUpdated: 2026-12-13T20:43:32.857840194-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Compiling regular languages to state machines

**CTK-AUTOMATA-001 · child of CTK-REPRO-001 · proposed implementation**

Given a word such as `aab`, decide whether its last two symbols are `ab`. A recognizer reads one symbol at a time and returns a Boolean after the last symbol. A compiler can derive that recognizer from an expression describing all acceptable words. This project makes every intermediate machine inspectable and gives you an exact way to find the first word on which two machines disagree.

## 1. Read the source language as a set of words

An alphabet is a finite ordered collection of distinct symbols. A word is a finite sequence drawn from it. The empty word has length zero. A regular expression describes a set of words. For the first implementation, take an explicit alphabet and a finite tree made of these constructors. A symbol is one opaque token. Comparing whole tokens avoids assumptions about character encodings.

| Constructor | Words denoted |
|---|---|
| `empty` | No words |
| `epsilon` | Just the empty word |
| `lit(a)` | The one-symbol word containing a |
| `alt(r,s)` | Words of either expression |
| `seq(r,s)` | A word of r followed by a word of s |
| `star(r)` | Zero or more consecutive words of r |

Inputs are well-formed trees over the supplied alphabet. Acceptance is for the complete word. A match of a substring inside a longer word has no special status. The example uses `seq(star(alt(a,b)),seq(a,b))` over the alphabet `[a,b]`. The prefix can be empty or contain any number of either symbol. Thus `ab` and `aab` are accepted, while `aba` and the empty word are rejected.

Read the [Racket Automata manual, sections 1 through 5](https://docs.racket-lang.org/automata/index.html). Its `automata/re` notation has `seq`, `union`, `star`, `epsilon` and `nullset`, and the resulting machine can be queried with `machine-accepts?` from `automata/machine`. Map our literals to explicit literal patterns. The Racket language also allows patterns that bind data. Those would change the meaning of a state and are outside the finite-token experiment.

## 2. From an expression to a machine

A state summarizes what is known about a prefix. In a nondeterministic finite automaton (NFA), several states may be possible at once. An epsilon edge changes the state without consuming a symbol. An accepting run consumes the whole word and finishes at a final state. We can compute the set of all possible states without choosing one run prematurely.

```text
expression tree
   |  compose fragments with fresh states
   v
epsilon NFA ---- close and step ----> reachable subsets
                                            |
                                    number each subset
                                            v
                                    total DFA table
                                            |
                                    refine partitions
                                            v
                                    executable table
```

Build one fragment with an entry and an exit for each constructor. In the sketch below, arrows marked `eps` consume no input. The loop through r admits any positive number of repetitions and the direct edge admits zero.

```text
star(r)
  start --eps------------------------> finish
    |                                    ^
   eps                                   |
    v                                   eps
  r.entry -------- body ---------> r.exit
    ^                                 |
    +--------------- eps -------------+
```

A literal has a single labeled edge. The empty language has two disconnected states. Epsilon connects them with an epsilon edge. Concatenation connects the first exit to the next entry by epsilon. Alternation adds an entry with edges to both entries and an exit reached from either exit. Allocate new states per occurrence, even when identical subtrees use the same input object. Sharing the exit of two occurrences can create paths that the source does not contain.

A good first review is to derive `star(epsilon)` by hand. It contains a cycle with no consumed symbols. A recursive implementation that follows every edge can visit the same state forever. Use a worklist and a set that records each visited state before scheduling more work.

```text
close(seed):
    seen = set(seed)
    pending = list(seen)
    while pending is nonempty:
        q = pop(pending)
        for p in epsilonSuccessors[q]:
            if p not in seen:
                insert p into seen
                push p onto pending
    return seen

step(S, token):
    destinations = union(edges[q][token] for q in S)
    return close(destinations)
```

For example, in `seq(epsilon,lit(a))` closure must traverse the empty subexpression and concatenation edge before reading the first a. A closure taken only after consuming tokens would reject this one-letter word.

The initial set is `close({entry})`. After consuming any prefix, the set contains precisely the states reachable by a run spelling that prefix. The base case follows from the definition of closure. The inductive step accounts for one labeled edge followed by any number of epsilon edges. This invariant justifies assigning one deterministic state to each distinct set.

## 3. Work a complete example before writing the optimizer

For clarity, use the following smaller hand-built NFA for the suffix example. It denotes the same language as the fragment construction. The compiler's temporary state numbers will differ.

```text
    a,b
    +--+
    v  |
 -> q0-+ --a--> q1 --b--> [q2]
```

At q0, reading `a` keeps q0 possible and also starts a candidate suffix at q1. Only q2 accepts. A deterministic finite automaton (DFA) gives a unique state after each prefix. The three reachable subsets here are exactly the following.

| ID | Subset | on a | on b | Accept |
|---|---|---|---|---|
| 0 | q0 | 1 | 0 | no |
| 1 | q0, q1 | 1 | 2 | no |
| 2 | q0, q2 | 1 | 0 | yes |

Trace `aab` as `0 → 1 → 1 → 2`. Appending `a` moves to 1 and loses acceptance. A recognizer that returned on the first visit to 2 would accept the wrong language.

Intern subsets by a canonical key such as sorted integer members joined with a separator. The empty subset is an ordinary nonaccepting sink when reachable. Interning must assign a number and register the key before exploring successors, so self-loops terminate. Iterate only over reachable sets. With n NFA states there can still be as many as 2 to the power n different subsets. Record the observed subset count and transition count for every fixture.

```text
intern(close({start}))
while a numbered subset has no row:
    S = next subset in discovery order
    accept[id(S)] = S intersects finals
    for symbol in alphabet order:
        next[id(S),symbol] = intern(step(S,symbol))
```

## 4. Where the toolkit helps and where it loses information

Use `tk.graph('automata')` to connect source, NFA, DFA and quotient. The stage graph describes compilation dependencies. The NFA describes transitions inside one artifact. A cycle in the NFA does not imply that compilation stages depend on one another cyclically.

The local probe used `tk.view.graph` with `{nodes,entry,succ}` and `tk.std.depthFirst`. Two machines had the same successor sets and the same reverse postorder `[0,1,2]`. Switching the labels exchanged their answers for `ab` and `ba`. The deliberately unreachable fourth state was absent from both traversals. This is a useful negative result. Graph traversal recovers reachability but cannot recover a transition label discarded by the view.

Keep the following representations in the proposed private workspace `apps/automata`. The notation describes contracts, not installed exports.

```text
Nfa = { start, finals, eps[state], edges[state][symbol] }
Dfa = { alphabet, start, accept[state], next[state][column] }
compile(re, alphabet) -> { nfa, dfa, minimized }
accepts(dfa, word) -> boolean
distinguish(left, right) -> word or no witness
```

- Keep column order with the table. A symbol-to-column map is built once per recognizer. A dense table costs the number of states times the alphabet size. A sparse map is simpler for large sparse alphabets but introduces a default-edge convention in every lookup.
- Emit the minimized table and a loop that starts at `start`, reads one cell per symbol and returns `accept[state]`. This is the executable output. Generating source text would introduce an additional compiler and obscure transition costs.
- Preserve subset members and the original states in each quotient class as separate compiler metadata. Include that mapping in explanations of a failed run. There is no need to retain it in the executable.

## 5. Minimize and establish equivalence

Partition the reachable DFA states into accepting and rejecting groups, omitting empty groups. Refine each group by the vector of destination group IDs in alphabet order. Never combine groups during refinement. Stop when no group splits. Each proper split increases the number of groups and there are at most as many groups as states. Use a representative's destinations to write one row per group. The start group may have any ID.

The first partition distinguishes words of length zero. One refinement distinguishes states whose successors differ on a previously distinguished suffix. At stability, equivalent states have matching acceptance and move to equivalent states on every token. This gives a direct correctness argument. A splitter worklist could reduce work on large tables. Whole-partition refinement is easier to inspect and provides the same quotient.

Check a pair of machines over the same alphabet by breadth-first search. Track predecessor pairs and the token that led to each new pair. A mismatch at the initial pair gives an empty witness, which must be distinguishable from no witness.

```text
enqueue(left.start, right.start)
mark starting pair seen
while queue has pairs:
    p, q = dequeue()
    if left.accept[p] differs from right.accept[q]:
        return reconstruct_path(p,q)
    for token in alphabet:
        u = (left.step(p,token), right.step(q,token))
        if u unseen:
            remember predecessor and token for u
            enqueue u and mark seen
return no witness
```

This search visits at most the product of the state counts. It establishes equality for all words of the two DFAs. It cannot find a bug shared by the two earlier construction stages. Use independent Racket observations for the source language as well.

## 6. Build and review in this order

1. Read `packages/toolkit/src/function.ts:135-139` for `GraphView`, `packages/toolkit/src/std/graph.ts:14-42` for traversal and `apps/query/src/compile.ts:97-103` for cached stages. Reproduce `scripts/01-probe.mjs` from the repository root using `node --conditions=ctk-source PATH` with PATH replaced by the script path.
2. Create `src/regex.ts` and `src/nfa.ts` beneath `apps/automata`. Store a source span or tree path on each occurrence. Hand-check empty, epsilon, the nullable loop and alternation with two equal branches.
3. Add `src/determinize.ts` and `src/table.ts`. Inspect the trace above and a single literal that forces the empty sink. Report reachable subsets and cells alongside acceptance.
4. Add `src/minimize.ts` and `src/equivalent.ts`. Include a machine with duplicate reachable accepting states, and use the swapped-label example to check that witness reconstruction actually detects a change.
5. Pin the Racket package and record input and output fixtures under `test/fixtures` with the generator version. The package was not listed by the local Racket installation. Keep the reference generator separate from the offline tests.
6. Register the workspace, typecheck and test inputs in `.gate.d/10-suites-packages.ts` according to the parent guide. Run the Gate test event against the branch start, then checkpoint. Track table size before and after minimization and actual symbol lookups. Report any expansion as a result.

The milestone requires agreement with every recorded source observation, no distinguishing word for every original and minimized pair, and a valid witness for each deliberately changed pair. A small DFA need not become smaller. The three states of the suffix example are distinguishable by the empty word or the suffix `b`.

### Later

- Extend to general Racket match patterns only after defining a finite, decidable partition of the input domain.
- Compare generated Mid control flow against table execution once the semantic comparison is stable.
