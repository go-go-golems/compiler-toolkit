---
Title: From type inference to specialized executable functions
Ticket: CTK-HM-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "From type inference to specialized executable functions."
LastUpdated: 2026-12-14T18:03:55.515440014-05:00
WhatFor: "Guide implementation, experiments and code review."
WhenToUse: "Before changing the compiler or its verification workflow."
---

# From type inference to specialized executable functions

## The result to build

A programmer should be able to use one unannotated function at unrelated types. The compiler must explain why each call is legal, expose the inferred program and execute a version with concrete types. These are separate outputs. Asking for types should never allocate a runtime closure or generate a specialized function.

```text
let id = fun x -> x in
let f = fun y -> id (id y) in
(f 21, (f true, f 22))
```

The result is `(21, (true, 22))`. The inferred scheme for each of `id` and `f` is “for every a, a to a”. The result type is `Int * (Bool * Int)`. At runtime there are two useful versions of each definition. A change in which values we pass to `f` need not change the number of versions.

The starting points are [Damas and Milner on principal type schemes](https://steshaw.org/hm/milner-damas.pdf) and the repository's `packages/toolkit/docs/api-design.md`. A principal scheme describes all legal specializations of an expression. Monomorphization chooses the versions a particular program actually uses. Keep these obligations separate in the implementation.

## Supported language

The proposed workspace is `apps/hm`. Accept closed, pure expressions with lexical scope, rank-one let polymorphism, functions as values, products and monomorphic recursion inside a recursive definition. An outer let can generalize the completed recursive function. The syntax below fixes the initial examples and the first implementation contract.

```text
expr = let name = expr in expr
     | let rec name = fun name -> expr in expr
     | fun name -> expr
     | if expr then expr else expr
     | comparison
comparison = sum [ "==" sum ]
sum  = application { "+" application }
application = atom { atom }
atom = signedInteger | true | false | name
     | "(" expr ")" | "(" expr "," expr ")"
     | fst atom | snd atom
```

Application and addition associate left. Both primitive arithmetic operands and equality operands are signed i32 values. Addition wraps to i32, comparison returns Bool. The width follows the existing Typed and Mid integer operations. Evaluate left to right by value. Only the selected conditional arm runs. Function values capture their defining environment. Recursion may diverge. Inference must still terminate for a finite syntax tree.

Expose inferred schemes for polymorphic results such as `fun x -> x`. The first executable entry has a closed ground result built from integers, booleans and products. Provide a concrete type request for polymorphic entry functions. Reject a non-ground executable request at specialization with “choose a concrete entry type”. A specialized body may still contain an unconstrained internal type, for example an ignored identity function. Consistently instantiate remaining unconstrained variables with Int after inference for that private body. In this pure parametric language no operation can inspect an unconstrained type. Preserve the original scheme for inspection.

## From text to artifacts

```text
source -> syntax -> resolved -> inferred -> core
                                   |        |
                               schemes      +--- entry type
                                               |
                                         instances
                                               |
                                      closure program
                                               |
                                      execution(input)
```

The tokenizer retains spans. The resolver replaces variable occurrences with binder IDs, unique within one resolved tree. Resolve a let initializer in the old scope and the body in the extended scope. Recursive names are also visible in their own function. Two binders spelled `x` stay distinct. Compare `apps/typed/src/frontend/parser.ts` for parser organization and `apps/scheme/src/` for lexical bindings. Reusing Typed syntax or its already concrete type rules would conflate two different languages.

Proposed files under `apps/hm/src/` follow the dependencies.

- `parse.ts` and `resolve.ts` produce immutable syntax and binding tables. Give each use its own ID for later type evidence.
- `types.ts` contains monotypes, schemes, substitutions and free-variable operations. `infer.ts` owns the fresh supply per analysis.
- `core.ts` materializes resolved types and explicit instantiations. `specialize.ts` demands concrete versions and verifies the result.
- `closures.ts` defines capture layouts. `execute.ts` runs the closed functions. `index.ts` declares the graph and public types.

Use ordinary TypeScript records for these internal trees. Type binders have lexical scope and are inspected before control flow exists. Forcing them into block SSA would add dominance and phi rules that do not participate in inference. Follow `packages/toolkit/src/stages.ts` for artifact dependencies and use the existing toolkit IR when introducing a control-flow target.

## Implement inference

A monotype is a variable, Int, Bool, a pair or an arrow. A scheme holds quantified variables and a monotype. An environment maps binder IDs to schemes. A substitution maps unification variables to types. Its action on a scheme excludes quantified variables. Use globally fresh IDs within an analysis to prevent capture.

Start with explicit substitutions. A mutable union-find can speed up repeated lookups, but would need a separate freeze operation to prevent later unifications changing a cached explanation. Profile substitution traversal before replacing it. The miniKanren implementation in `apps/minikanren/src/unify.ts` demonstrates walking substitutions. Its search branches, logical terms and groundness proofs have different ownership. Keep this solver local.

### Unification

```text
unify(a,b,reason):
    a,b = apply(current,a), apply(current,b)
    if structurally equal: return
    if either side is a variable v:
        let t be the other side
        if v occurs in t: report "infinite type"
        current = compose({v -> t}, current)
        return
    if constructors differ: report "incompatible types"
    for corresponding child types:
        unify(leftChild,rightChild,reason)
```

Composition means applying the older substitution first. A binding `a -> b` followed by `b -> Bool` must resolve `a` to Bool. The occurs check traverses the substituted type. For `fun x -> x x` the application requires `a = a -> b`. Report the application's source range and explain both uses.

### Inference with a threaded substitution

Use a single current substitution inside one inference invocation. Normalize on lookup and before generalization. This is an implementation of the substitution discipline in Algorithm W.

```text
infer(variable, env):
    replace quantified variables by fresh ones
    record replacement map at this use
    return instantiated body type

infer(fun x -> body, env):
    a = fresh()
    b = infer(body, env[x := mono(a)])
    return apply(current, arrow(a,b))

infer(call f x, env):
    a = infer(f,env)
    b = infer(x,env)
    c = fresh()
    unify(a,arrow(b,c),call span)
    return apply(current,c)

infer(let x = rhs in body, env):
    t = infer(rhs,env)
    E = apply(current,env)
    T = apply(current,t)
    q = free(T) minus free(E)
    record scheme(q,T) for x
    return infer(body,E[x := scheme(q,T)])
```

For a recursive function, extend the environment with the function's fresh monotype while checking its definition. Unify the placeholder with the inferred arrow. Generalize against the normalized outer environment. The recursive uses must all agree on that one instance. For a conditional, unify the test with Bool and the two branch types with each other. A projection introduces two fresh component types and constrains the operand to their product.

A decisive test is `fun x -> let k = fun y -> x in (k true, k 0)`. Only the type of `y` can be quantified in `k`. Both components must have the enclosing type of `x`. Generalizing every variable in the initializer would allow the same captured value to receive contradictory types.

## Elaboration and specialization

After solving the whole tree, apply the final substitution to every annotation and instantiation witness. Write explicit type abstraction on generalized definitions and explicit type application at each use. The example becomes the following schematic Core.

```text
id = forall a. lambda (x:a). x
f  = forall b. lambda (y:b). id[b] (id[b] y)
result = (f[Int] 21, (f[Bool] true, f[Int] 22))
```

A Core verifier checks that substituting each occurrence's argument vector into the definition's scheme yields the annotated type. This catches stale annotations independently of runtime output. Compare canonical quantified types by first occurrence, so arbitrary fresh numbers do not enter fixtures.

```text
demand(definition, concreteArguments, owner):
    key = (owner, binderID, structural type vector)
    if key is interned: return its handle
    reserve handle before visiting recursive calls
    enqueue body with its type substitution
    return handle

while work remains:
    specialize body under its substitution
    rewrite polymorphic references through demand
    fill the reserved handle
verify every handle is filled and types are closed
```

The owner identifies the enclosing specialization for local definitions. Distinguish code identity from a closure value. Two calls to `makeAdder` can share an implementation and retain different captured integers. Allocate a fresh environment on each evaluation of a lambda that captures values. Resolve recursive self references through the reserved function and current environment. For generalized non-value initializers preserve strict evaluation, including unused divergent bindings. Keep a shared runtime value for non-lambda initializers using a uniform boxed representation and typed use sites. Specialize syntactic function bodies at their demanded types. Do not substitute an arbitrary initializer at every use. Report which bindings use the uniform representation so the scope of code specialization is inspectable.

### Measured example

The ticket probe models the three calls in the opening example. Expanding each call independently visits nine bodies, including two identity calls inside each `f`. Interning produced four bodies and three hits. This measures the request graph only. It cannot predict emitted code size or compilation time.

## Proposed API and first integration

```ts
const g = hm.compiler(source)
const types = g.get('schemes')
const core = g.get('core')
const output = g.stages().get('instances')
const descriptions = g.stages().describe()
const program = g.get('closures')
const result = hm.run(program)
```

Build `hm.compiler` with `tk.graph`. Mark selectable stages through `.output(label).doc(...)`. A documentation callback should read frozen node evidence and explain the inferred type at the selected use. Calling `describe` must not force inference. Make entry specialization a graph input. Changing it should leave the resolved tree, general schemes and Core cached.

Use a private npm workspace linked to the toolkit through its package name. Expose the same graph to CLI and tests. Begin with a direct closure evaluator so higher-order inputs have a defined execution model. For the closed scalar fragment, a later native emitter can use `mid.program()`, `declare`, `define` and `finish` from `packages/mid/src/program.ts`. A complete native closure ABI requires an allocation policy and indirect-call signatures. The evaluator lets us measure the inference and specialization contract first.

## Verification plan

1. Test shadowing, nested let, capture and repeated inference with independent fresh supplies. Compare schemes modulo renaming. A lambda-bound identity used at Bool and Int must fail, whereas let-bound identity succeeds.
2. For each accepted use, independently check its elaborated type equation. Include chained substitutions, projection from a function result, recursion and self-application.
3. Execute the opening program and a pair of captured adders with distinct environments. Request the same type twice and check handle sharing. Verify that a recursive instance refers to itself without unbounded cloning.
4. Compare results on ground terminating examples with manually derived values. Use generated well-typed terms with a structural size parameter and retain minimized failing terms. Report exhausted evaluation budgets separately.
5. Report solver traversals, instances requested and emitted, maximum environment width and graph recomputation. Separate checks for correct results from any claim about faster compilation.

## Later

- Polymorphic recursion needs explicit annotation and a different checking contract.
- Effects require a generalization policy that accounts for mutable storage.
- Native higher-order execution requires closure layout, lifetime and calling-convention decisions.
