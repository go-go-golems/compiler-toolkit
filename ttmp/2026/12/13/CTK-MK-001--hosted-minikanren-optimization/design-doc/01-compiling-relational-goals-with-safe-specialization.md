---
Title: Compiling relational goals with safe specialization
Ticket: CTK-MK-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/query/src/logical.ts
      Note: Executable relational IR example
    - Path: repo://packages/toolkit/src/function.ts
      Note: GraphView contract
    - Path: repo://packages/toolkit/src/std/dataflow.ts
      Note: Generic must analysis solver
    - Path: repo://ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/scripts/01-probe.mjs
      Note: Reproducible design experiment
ExternalSources:
    - https://mballantyne.net/publications/icfp2024.pdf
    - https://pkgs.racket-lang.org/package/hosted-minikanren
    - https://github.com/michaelballantyne/hosted-minikanren
Summary: "When can a compiler omit a cycle check without dropping or inventing a solution?"
LastUpdated: 2026-12-13T20:43:35.499179628-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Compiling relational goals with safe specialization

**CTK-MK-001 · child of CTK-REPRO-001 · optimizing a finite relational core**

Ask for a value q that is either red or blue and must also be red. A relational program describes the constraints and lets the runtime produce assignments. In a compiler for this language, an optimization can be wrong even if it returns the right first answer. It might miss a second solution, invent a cyclic value or duplicate an answer. This guide develops one optimization whose proof can be checked on each execution path.

## 1. Follow one query through the runtime

A logic variable denotes an unknown term. A term here is a variable, a symbol, an exact integer represented by a JavaScript BigInt, the empty list or a finite pair of terms. A substitution records bindings from variable identities to terms. A goal transforms an incoming substitution into zero or more successful substitutions. In the following Racket-style example, `run*` requests all solutions, `fresh` introduces a new variable, `conde` supplies alternatives, and `==` asks that two terms be made equal.

```scheme
(run* (q)
  (fresh (x)
    (conde [(== x 'red)]
           [(== x 'blue)])
    (== q (cons x '()))
    (== x 'red)))
```

The first branch binds x to red. The next goal binds q to a pair whose first element is x. The final goal succeeds on that branch. In the other branch x already denotes blue, so comparison with red fails. Reification follows bindings to display an answer. The answer is a list containing red, and the collection of answers is `((red))`.

```text
               empty substitution
                  /           \
               x=red         x=blue
                 |              |
             q=(x . ())     q=(x . ())
                 |              |
              x=red?         x=red?
                 |              |
             one answer       failure
```

A failed branch must not alter its sibling. Use a persistent chain of variable bindings with a fresh head on extension. Looking up a binding can require scanning the chain, but branching is cheap and there is no undo log to maintain. Measure the length of those scans before considering a mutable substitution and a trail of changes.

**Supported domain.** Accept finite trees of `succeed`, `fail`, equality, conjunction, ordered disjunction, fresh binders and calls to named nonrecursive relations. Inputs are closed except for declared query variables. Relation dependencies are acyclic, so calls can be expanded with fresh identities. Terms have finite-tree semantics. Demand all answers. Within this implementation, preserve left-to-right branch enumeration and duplicates before and after optimization. For independent Racket comparison use a multiset of reified answers because another search strategy can enumerate the same finite solutions in a different order.

## 2. The key runtime invariant

Unification finds bindings that make two terms equal. `walk(t,s)` follows variable links until it reaches an unbound variable or a nonvariable. It does not descend into a pair. An occurs check descends through a term, following bindings at each node, to decide whether a proposed binding would contain the variable itself. For finite terms, binding `x` to `(x . ())` has no solution. The same problem can be hidden behind aliases.

```text
unify(a, b, s, policy):
    a = walk(a,s)
    b = walk(b,s)
    if identical variable or equal atom: return s
    if either is an unbound variable:
        put that variable in v and the other term in t
        if policy is checked and occurs(v,t,s): fail
        return extend(s,v,t)
    if both are pairs:
        u = unify(a.head,b.head,s,policy)
        if that fails: fail
        return unify(a.tail,b.tail,u,policy)
    fail
```

Use the substitution from matching the heads when comparing the tails. For example, matching `(x . x)` against `(red . blue)` first binds x to red. The tail now fails. Reusing the original substitution would incorrectly accept two inconsistent values. Also compare identical variables before calling `occurs`, since `x == x` imposes no constraint.

Reification walks the resulting query term recursively. Give each unresolved variable the next display name on first encounter, reusing it at all subsequent occurrences in that answer. Reset the display-name map for each answer. This makes two substitutions comparable even when the compiler chose different fresh IDs.

## 3. Represent the language and the search separately

[Ballantyne, Gamburg and Hemann, section 5](https://mballantyne.net/publications/icfp2024.pdf) describes a hosted compiler with several optimizations. The [Racket package catalogue](https://pkgs.racket-lang.org/package/hosted-minikanren) identifies the implementation, its dependencies and test history. This design isolates the elimination of occurs checks. It uses a conservative groundness analysis, which proves fewer cases than a general analysis of unification. It does not reproduce every optimization in the paper.

Use a private workspace `apps/minikanren`. Build the surface query with typed data constructors. A textual reader would add parsing work without changing the fact we want to prove. The optional Racket fixture generator translates these constructors to a known set of forms. Never evaluate arbitrary query text as host code.

```text
Term = Var(id) | Atom(value) | Nil | Pair(head,tail)
Goal = Eq(term,term) | Both(goals) | Either(goals)
     | Fresh(ids,body) | Call(name,args) | Succeed | Fail
Plan = { entry, nodes, exits, sourceOf }
Node = Unify(a,b,next,policy) | Choice(targets)
     | Join(next) | Accept | Reject
```

`resolve(query)` allocates distinct IDs even for repeated source names. `expandCalls` substitutes the actual terms for parameters and renames every local variable of each call site. Since a static binder cannot be reentered on a path in this domain, distinct static IDs suffice. Branch-local substitutions keep assignments separate across alternatives.

Compile a goal with a known success continuation, meaning the next instruction to execute when it succeeds. A conjunction threads the next instruction through its members in reverse construction order. For disjunction, build every arm against the same join. `Reject` has no outgoing edge. A single work stack stores instruction IDs and substitutions. Push alternatives in reverse order so the first is popped first. This gives one executor for both policies.

```text
goals -> resolve -> expand -> instruction graph
                                  |
                             must analysis
                                  |
                          label Unify sites
                                  |
                 same executor + reifier -> answers
```

Use `tk.graph` for the compilation stages. Use `tk.view.graph({nodes,entry,succ})` only for the control edges of the plan. The ordered choice targets, terms, source sites and binding identities must stay in the plan. `apps/query/src/logical.ts:1-14` gives a useful precedent for executable relational operators. A SQL row join has different failure and binding semantics, so the query planner cannot serve as this runtime.

## 4. Prove a check unnecessary

A term is ground when no variable remains after substitution. A successful unification with a ground term cannot insert a cycle. If a variable needs a new binding, the corresponding subtree on the ground side contains no variable and therefore cannot contain the one being bound. A concrete atom and the empty list are ground. A pair is ground if both children are ground. A variable is known ground only when the incoming analysis proves it.

Let G contain IDs known ground on **every** path reaching an instruction. This is a must analysis. A branch that binds x and another that leaves x open cannot justify treating x as ground at their join. Combine facts by intersection. Taking the union would silently permit the unsafe branch.

```text
known(t,G):
    variable          -> id in G
    pair              -> known(head,G) and known(tail,G)
    constant or nil   -> true

transfer(eq(a,b),G):
    if known(a,G) or known(b,G):
        return G union variables(a) union variables(b)
    return G

after solving:
    for each reachable Unify instruction n:
        G = solution.in(n)
        omit check only if known(n.a,G) or known(n.b,G)
```

Facts introduced by equality hold on its successful edge. Failed unification has no successor. Use the incoming facts to decide policy. Using the outgoing facts would let the operation justify its own optimization. Untracked aliases lose opportunities but cannot authorize an unsafe omission.

Use `tk.std.dataflow(view, problem)` from `packages/toolkit/src/std/dataflow.ts:10-40,60-87`. Set `bottom()` to the universe of local variable IDs, the identity of intersection, and the entry `boundary` to an empty set. This represents reverse inclusion. `bottom()` is the value used before a predecessor contributes information. Only the entry starts with no known variables, since callers supply no groundness guarantees. Implement equality by membership, transfer by returning new sets and other instructions by identity. Solve to completion before writing policies. The local probe used a Boolean for one variable. It measured false at the join when only the left arm bound x and true when both arms did. It measures a property of the solver, not a speedup.

### A counterexample for code review

Let the left arm bind x to red and the right arm succeed without binding x. Then request `x == (x . ())`. The left arm fails by constructor mismatch. The right must fail the occurs check. A union at the join would mark x ground and allow a cyclic extension. Put this fixture beside the example in which both arms bind x. Include `x == y` followed by `y == (x . ())` to check that `occurs` follows indirect bindings.

## 5. Build the experiment

1. Implement `src/terms.ts` and `src/unify.ts`. Expose `walk`, `occurs`, `unify` and `reify` internally. Inspect the trace of a repeated variable, an alias cycle and a pair of unresolved variables.
2. In `src/compile.ts` produce the named stages and preserve each original goal ID. In `src/execute.ts` implement `run(plan,queryVariables)`. First use the checked policy everywhere. Retain duplicates from two identical choices.
3. In `src/ground.ts` solve the graph. In `src/specialize.ts` copy only changed instruction records. Retain an explanation of which operand was ground at each elided site. Compare `solution.in` against the real substitution at that site in checked-mode tests.
4. Generate a versioned set of independent reference answers from [hosted-miniKanren](https://github.com/michaelballantyne/hosted-minikanren). Pin a working revision and run its examples before relying on results. The local Racket package list did not include it, and the catalogue reported build-test issues. Keep a fixture-generation failure separate from a CTK mismatch.
5. Under `test/` compare complete ordered answers for both policies and answer multiplicities against the fixtures. Record dynamic binding attempts, actual occurs checks, term visits and substitutions examined. Skipping an atom check saves little work. A large ground pair can expose the difference. Include analysis cost in the compile-time report.

From the repository root, substitute this ticket's `scripts/01-probe.mjs` in `node --conditions=ctk-source PATH`. For the workspace, follow `.gate.d/10-suites-packages.ts` and the parent guide. Ask for `npm run gate -- test --base "$BASE"` and a milestone checkpoint. Accept the experiment when all reference answers agree, both cyclic cases fail without creating a cycle, and each omitted check can be explained by its incoming facts. Report a lack of benefit honestly if constructing facts costs more than the work saved.

### Later

- Recursive relations need suspended search and a fairness contract. The current acyclic plan cannot establish those properties.
- Hosted syntax extensions need phase and binding rules. Current constructor inputs isolate the optimizer.
- More precise alias analysis is justified only after measuring missed groundness opportunities.
