---
Title: Optimizing expressions with equality saturation
Ticket: CTK-EGRAPH-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/docs/design.md
      Note: Example 12 describes the proposed saturation driver
    - Path: repo://packages/toolkit/src/index.ts
      Note: Public pass and rule interfaces
    - Path: repo://packages/toolkit/src/rules.ts
      Note: Greedy replacement baseline
    - Path: repo://packages/toolkit/src/std/graph.ts
      Note: Cycle diagnostics
    - Path: repo://ttmp/2026/12/13/CTK-EGRAPH-001--equality-saturation-and-extraction/scripts/01-probe.mjs
      Note: Reproducible design experiment
ExternalSources:
    - https://arxiv.org/abs/2004.03082
    - https://egraphs-good.github.io/egg/egg/tutorials/_01_background/index.html
    - https://egraphs-good.github.io/egg/egg/tutorials/index.html
Summary: "Can a global equivalence search expose a cheaper term than greedy rewriting?"
LastUpdated: 2026-12-13T20:43:38.825666968-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Optimizing expressions with equality saturation

**CTK-EGRAPH-001 · child of CTK-REPRO-001 · design for a bounded algebraic optimizer**

Consider `add(twice(x), twice(y))`. One optimization implements each doubling with a shift. Another factors the common doubling out of the addition. Applying the first optimization immediately can erase the shape required by the second. This is a phase-ordering problem. The research question is whether retaining equivalent alternatives until the end can justify the extra work of searching them.

## 1. Reproduce the problem on the public API

The proposed input is a finite, pure expression tree built from named signed 32-bit parameters, signed 32-bit constants, addition, doubling and a shift left by one. Evaluate every arithmetic operation modulo 2 to the power 32 and interpret the result as signed. Addition in the probe uses `(x+y)|0`, doubling uses `Math.imul(x,2)` and a shift uses `x<<1`. For these operands the JavaScript addition before truncation is exact. There are no floating-point values, effects or trapping operations in this language.

The ticket's `scripts/01-probe.mjs` builds a function using `tk.ir`, `tk.frag.cfg` and `tk.frag.ssa`. It clones the original module for each order, applies `tk.pass(...).rules(...)` with `tk.seq`, removes dead values with `tk.std.dce`, and reads the result with `mod.run`. Run it from the root using `node --conditions=ctk-source PATH`, replacing PATH with the script path.

| Measured order | Remaining shifts | f(20,1) |
|---|---|---|
| Replace doubling first, then factor | 2 | 42 |
| Factor first, then replace doubling | 1 | 42 |

The two orders share a rule set. In `packages/toolkit/src/rules.ts:270-293` the greedy loop finds a replacement and calls `replaceWith`. Later matches see the changed function. If an optimizer has already replaced both `twice` nodes with shifts, a rule matching two `twice` children no longer applies.

```text
          add(twice(x),twice(y))
            /                 \
        strength             factor
          /                     \
add(shift(x),shift(y))      twice(add(x,y))
                                 |
                              strength
                                 v
                            shift(add(x,y))
```

The measured fact is that the representation changes with order. It does not establish a hardware speedup. It also identifies a strong simple alternative. For this example the better greedy order already succeeds. The new implementation must be compared with **both** orders.

## 2. What an e-graph represents

An equivalence class, or e-class, groups expressions known to have equal values for every input in the domain. An e-node stores an operator and the IDs of the classes of its operands. A parameter node includes the parameter's identity, and a literal includes its value. Two variable nodes that happen to receive the same argument in one execution are still different symbols.

An e-graph records these classes and their members. The essential invariant is congruence. If x and y are equivalent, applying the same pure function to either gives equivalent results. After learning that two child classes are equal, the implementation must also reconcile parents that now describe the same operation.

Use the following example as an inspection fixture. The numbers are illustrative IDs. A class may occur as a child of many nodes. Each comma-separated alternative after the equals sign is a member of the same class.

```text
C0 = param(x)
C1 = param(y)
C2 = twice(C0), shift(C0)
C3 = twice(C1), shift(C1)
C4 = add(C0,C1)
C5 = add(C2,C3), twice(C4), shift(C4)
root = C5
```

C5 represents the original expression and the factored alternative at the same time. C2 and C3 also admit shifts. A matcher inspecting C5 can choose the doubling members of its children even after the shifts have been discovered. This is the property the greedy representation loses.

Read [Willsey et al., egg](https://arxiv.org/abs/2004.03082) for rebuilding and e-class analyses and the [egg background tutorial](https://egraphs-good.github.io/egg/egg/tutorials/_01_background/index.html) for the data structure. This project reproduces delayed restoration of congruence with a simple complete scan. It makes no claim to reproduce egg's optimized worklist performance.

## 3. Data ownership and API

Use `apps/egraph` as a private experiment. Preserve toolkit values as the input and output language. Own the equivalence structure inside a single compilation stage. A CTK value has one defining operation and a list of uses. A class has several alternatives and can contain cycles. Encoding equivalence by overwriting one value would lose precisely the choices under study.

```text
input toolkit function (unchanged)
        | import reachable pure expression
        v
 e-graph: parents[], nodes[], owner[], memo
        | match -> add -> union -> rebuild
        v
 clean classes + equality reasons
        | compute cheapest finite tree
        v
 fresh toolkit function + source mapping
```

Use `tk.graph` for stage dependencies and `tk.stage` for named manual work. The local interface below is proposed. Class IDs are numeric handles. They remain usable after a merge by following their representative with `find`.

- `add(op,payload,children) -> Id` first replaces child IDs by their representatives. Look up the full tuple in a memo table. If absent, allocate a class and record the node's owner. Use a collision-free structural key such as serialization of tagged tuples, with parameter indices and constant values explicit.
- `find(id) -> Id` follows parent links in a disjoint-set forest. Compress paths during lookup. `union(a,b,reason) -> changed` links representatives, records the rule or congruence explanation and returns whether the partition changed.
- `rebuild()` restores a unique owner for every canonical node. `match(cleanGraph,pattern)` reads only a restored graph. `extract(root,cost)` returns a finite expression and the chosen node per participating class.

Example 12 of `packages/toolkit/docs/design.md:530-550` proposes `tk.std.saturate` as a second driver for toolkit rules. At this revision a public import reported `typeof tk.std.saturate` as `undefined`. The proposal has an important open question. A rule's `.to` function receives a concrete builder and may perform arbitrary JavaScript computations. It cannot generally be interpreted as an equation over class IDs. Reuse the parsed left-hand pattern in `ruleNamed(name).pattern` where it matches this subset, and supply explicit right-hand constructors for the three equalities. Do not replay arbitrary callbacks against fabricated values.

The greedy matcher in `packages/toolkit/src/rules.ts:113-155` matches a concrete value. Reusing it as an equivalence matcher would inspect only one member of each class. The three initial rules can be matched by direct iteration over class members, avoiding a second pattern parser. Keep the existing rule API for the greedy control.

## 4. Restore congruence before another search

Suppose two parents store `shift(A)` and `shift(B)`. A subsequent union makes A and B equal. Their existing memo keys may temporarily differ. Rebuilding must merge the parents even if no user rule mentions a shift. This merge can in turn make two grandparents identical.

```text
rebuild():
    repeat:
        memo = empty map
        merged = false
        for each node n with original owner c:
            k = (op, payload, map(find, n.children))
            if k already in memo:
                if union(c, memo[k], reason = congruence):
                    merged = true
            else:
                memo[k] = find(c)
    until no merge occurred
    group unique canonical nodes by final representative
```

A union can invalidate keys earlier in the scan. The final pass without a union establishes that the table is consistent. Each productive pass reduces the number of distinct classes in this fixed set of nodes. A full scan is simple to audit. A parent-use worklist becomes worthwhile if the count of revisited unaffected parents dominates the measured work.

### Search in rounds

The initial rules generate `shift(x)` from `twice(x)`, `twice(add(x,y))` from `add(twice(x),twice(y))` and `x` from `add(x,0)`. Each identity follows from modular arithmetic. A rule proposes an equality with the matched root. The implementation retains the original member. Generating candidates in one direction controls growth even though the resulting equivalence relation is symmetric.

```text
root = importBottomUp(expression)
rebuild()
repeat:
    actions = all matches on the clean graph
    remember node count and successful union count
    for action in actions:
        rhs = build(action.template, action.bindings)
        union(action.root, rhs, action.reason)
    rebuild()
    if neither count increased: return saturated
    if agreed resource budget exhausted: return limited
```

Deduplicate actions by rule, root and representative bindings within a round. Register added nodes by canonical key. Count genuinely new nodes and successful merges, not the number of matches. Matching an identity already known does not advance the search. Always finish rebuilding an admitted batch before extraction. Check admission against the experiment's available memory and work budget, including a bound on candidate creation. If the next batch cannot fit, extract from the last clean graph and report the limit. Derive concrete budgets from observed fixture growth and host capacity before wider runs. A limited search is evidence about the best result found so far.

## 5. Extract a finite answer even from cyclic classes

Unioning `add(x,0)` with x produces a class that can reference itself. Recursively descending through the first member could loop forever. Instead initialize every class cost to infinity and propagate costs from known finite children. Count one for every node in the expanded output tree, including leaves. This unit is the number of syntax nodes, not an assumed processor latency.

```text
repeat until no cost decreases:
    for each class c and member n:
        if every child has finite cost:
            candidate = 1 + sum(cost[child] for child in n)
            if candidate < cost[c]:
                cost[c] = candidate
                choice[c] = n
emit chosen members from find(root)
```

A leaf has no children and costs one. Each selected parent then costs strictly more than any selected child. Following choices must terminate. On ties retain the first member in a stable structural ordering. The original finite input gives the root at least one finite derivation. The example has cost five for `add(shift(x),shift(y))` and four for `shift(add(x,y))`. The unshifted `twice(add(x,y))` also costs four. Accept either minimum. Requiring a particular instruction would silently introduce a second cost model.

Count repeated children twice under this tree metric. Sharing in a final value graph can change the number of executed instructions. Record materialized operations separately and avoid claiming globally optimal code after common-subexpression sharing.

## 6. Implementation and review sequence

1. Move the probe language into the proposed `src/expr.ts` and the two orderings into `src/greedy.ts`. Import parameters by index and constants by exact signed value. Keep the original module available for differential execution.
2. Add `src/classes.ts` and `src/rebuild.ts`. Test two equal children, equal parents and equal grandparents. Check that a second rebuild leaves the canonical class membership unchanged. An auxiliary graph view can use `tk.std.scc` from `packages/toolkit/src/std/graph.ts:201` to display cycles.
3. Add `src/saturate.ts` and `src/extract.ts`. Preserve a rule name and matched source IDs for each equality. Emit a new toolkit function, with its root connected to the original expression through a separate explanation record. The toolkit's normal replacement trace alone cannot reconstruct discarded candidates.
4. In `test/` compare against independent modular evaluation using exact integer arithmetic reduced to signed 32 bits. Include zero, negative one, both signed extrema and operands crossing the wrap boundary. Compare the minimum cost on small acyclic examples with direct enumeration. Use the self-cycle fixture to check finite extraction.
5. Compare with a pinned Rust [egg](https://egraphs-good.github.io/egg/egg/tutorials/index.html) fixture using the same operators, directions and tree cost. Record node counts, merges, rounds, candidate counts, extraction cost and both greedy costs. Compare results and cost, allowing different chosen syntax and internal IDs.
6. Register workspace tests and typechecks via `.gate.d/10-suites-packages.ts`. Use `npm run gate -- test --base "$BASE"` and the checkpoint event on the implementation branch. Follow the parent measurement protocol for any speed claims.

Treat the first example as a negative control for the business case. A well-chosen greedy order reaches the same optimum. Recommend broader adoption only if a corpus demonstrates enough benefit over the best simple ordering to justify extra search, memory and explanation work.

### Later

- Add conditional identities only after a sound e-class analysis can establish their preconditions.
- Investigate shared-subexpression extraction after quantifying discrepancies between tree cost and materialized work.
- Promote equivalence infrastructure to the toolkit only after a second client, such as query-plan enumeration, needs the same congruence and extraction operations.
