---
Title: A guide to four representations of a React SSR optimization
Ticket: CTK-JS-030
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/keys.rtq
      Note: Key ordering and shadowing
    - Path: repo://apps/js/src/whole.ts
      Note: Program lowering
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:27:35.711569682-05:00
WhatFor: ""
WhenToUse: ""
---

# A guide to four representations of a React SSR optimization

## 1. Follow a property name through the compiler

React server-side rendering (SSR) executes components and writes an HTML string before the browser receives the page. A property such as `id` can be copied from component configuration into props and examined again when the renderer emits an attribute. The cost we study occurs before the HTML escapes or the output buffer grows. Each JavaScript `for…in` loop requests an ordered sequence of property names.

Consider a small input with an observable answer.

```js
const props = { id: "p", title: "Tea" }
let out = ""
for (const key in props) out += key + "=" + props[key] + " "
console.log(out)  // id=p title=Tea
```

A key is the name, such as `"title"`. The property value is `"Tea"`. Enumeration obtains names. Accessing a value may call a getter, so our transformation leaves the read at its original position. If the first iteration deletes `title`, the second iteration must still consult the receiver before producing that name. A receiver is the object on which the operation was requested.

An intermediate representation (IR) is a set of operations and rules for connecting their results. An operation has inputs, optional attributes such as the name of a builtin, and a result. A basic block contains operations executed in order up to a control transfer. The toolkit uses static single assignment (SSA). Each value has one definition. When control paths meet, a block parameter can receive different values from different incoming edges.

```text
JavaScript for (k in props)
       |
       v   capture, importProgram, translate
Ign    keys = for_in_keys(props)
       |
       v   speculateWhole
TJS    keys = runtime_call(props) {builtin=ForInEnumerate}
       |
       v   compileWhole, RuntimeModule
Mid    keys = call(props) {func=index, ty=tagged machine type}
       |
       v   optimize, legalize, select native instructions
CPU    call to compiled runtime code, or its inlined body
```

Ign represents the semantics of the bytecode imported from V8. TJS is the typed JavaScript representation. A tagged value encodes a JavaScript value such as a small integer or a heap reference. Mid is the common machine-oriented IR. There a function number only has meaning in a particular module's function table. Never carry that number from one compilation into the next.

## 2. Find the decision point

Open `apps/js/src/translate.ts:276–287`. The translator puts the key list and its length into registers, carries the position around the loop and emits `for_in_next`. In `apps/js/src/whole.ts:928–932` these operations become runtime calls and comparisons. The main experiment changes the producer of the list. The length, next-key operation, increment and body keep their existing implementation.

A profile records what the training program did. During speculation the compiler may use a guard, a runtime test of an assumption, and a bailout, a transfer to a generic continuation if that test fails. Here the generic operation already exists as a callable function. A local branch can invoke it with the original receiver. No reconstruction of a JavaScript frame is required.

The native build compiles the runtime together with the program. The runtime language in `apps/js/runtime/*.rtq` defines typed builtins, which become Mid functions. An allocation can cause garbage collection. Live heap references must be visible to the collector. Keep the new operation effectful and lower to a call before `keepRoots` arranges this protection.

## 3. Derive a smaller algorithm

Properties may belong to the receiver or an object in its prototype chain. An enumerable property contributes its name. A non-enumerable property is hidden, yet it suppresses a property of the same name higher in that chain. Numeric indices precede other strings. Symbols are excluded. The current runtime builds both a visited list and a result list. It can avoid maintaining the former when the only possible names come from the receiver.

```text
enumerate(x)
    if x is a supported object:
        p = current prototype of x
        if p is null:
            return own enumerable strings of x
        if p is a supported object and prototype(p) is null:
            if own enumerable strings of p is empty:
                return own enumerable strings of x
    return ForInEnumerate(x)
```

Use `OwnPropertyKeys(o, KeysStrings() | KeysEnumerableOnly())` for both lists. In `runtime/keys.rtq:89–151` this handles element indices, descriptor order, dictionary order and the enumerable filter. A descriptor records a property's name and attributes. A dictionary stores properties in a mutable table. Neither storage format should be reimplemented here. Restrict the shortcut to object forms whose key discovery is unobservable in this runtime. Keep host hooks and exotic behavior outside the proof.

**Proof.** For a null prototype, there are no inherited keys. For a terminal prototype with no enumerable strings, the inherited contribution is empty, even when the receiver hides a property. In either case the generic algorithm retains exactly the receiver's enumerable strings in own-key order. The two algorithms return fresh internal lists. `ForInNext` still checks existence. If a prototype supplies any enumerable name, the generic algorithm handles shadowing. Repeat the test on every invocation because the prototype may have changed.

```text
x = {id, title}       p = {hidden, non-enumerable} -> null
own(x) = [id,title]   enumerable(p) = []
result = [id,title]

x = {id, title}       p = {lang, enumerable} -> null
enumerable(p) = [lang]
generic result = [id,title,lang]
```

A tempting alternative is to recognize the standard prototype by pointer identity alone. Programs can add an enumerable property to that very object. Reading its current keys costs work but avoids a dependency on an invalidation protocol. Another alternative is a persistent enumeration cache. That requires lifetime and mutation rules. The smaller algorithm tests the value of retaining the operation at different compiler stages with less runtime machinery.

## 4. Implement four representations of that decision

The supported experiment is a native whole-program JavaScript build of the pinned six-render source and focused JavaScript cases using the existing runtime. The policy is explicit and off by default. It applies to program enumeration sites, including cold copies. No filename or React function name establishes correctness.

| Ticket | Entry | Operation during the experiment | Exit |
|---|---|---|---|
| 031 | TJS runtime call | Dedicated tagged enumeration | TJS lowering to the guarded builtin |
| 032 | Program Mid call | A new operation in an isolated Mid definition | Ordinary direct Mid call |
| 033 | TJS region | Own IR with explicit receiver and result | Reinsert selected operation |
| 034 | Program Mid call | Direct call recognized by module identity | Retarget that call |

For 031, add a unary operation with tagged result and call effects. Preserve the original source location. Keep it visible for inspection and consume it before the backend sees Mid. For 032, construct a fresh instance of the existing Mid definition. Check the extension's operand, result and effect and make sure the pass removes every instance. For 033, extract the smallest closed region, explicitly map its input and output, optimize it in its own IR and return the chosen operation to the original block. For 034, resolve the named builtin through module metadata, check its signature and restrict the transformation to program functions. A rewrite inside the shortcut's own fallback could cause unbounded recursion.

```text
program receiver --> selected representation --> guarded helper
                                                    |    |
                                  proof succeeds <--+    +--> generic enumeration
                                         |                         |
                                         +-------- keys -----------+
                                                     |
                                             original ForInNext
```

## 5. Integration reference

- `apps/js/src/whole.ts:148–156` orders hot inlining, virtualization, access splitting, redundant load elimination and retyping. An experiment introduced after those passes avoids requiring each one to understand a new effect.
- `apps/js/src/tjs.ts:281` defines `runtime_call`. The builtin attribute identifies a runtime function. `whole.ts:1756–1764` checks the result and emits the call.
- `apps/js/src/rtq/lib.ts:85–109,786–789` owns the Mid module and constructs calls. `ModuleMeta.fnNames` maps the function index to a name. `funcTypes` gives parameters and results.
- `apps/js/src/whole.ts:1389–1407` finishes the runtime, discards unreachable blocks, prunes builtins, protects roots and removes dead functions. Select the helper before its definition can disappear.
- `packages/mid/src/verify.ts:159` checks operand and return types for the operations it understands. Pair it with `tk.std.verifySSA` for graph checks.
- `apps/js/src/stages.ts:20–25,128–171` ties a compiler value's source location to a function and bytecode offset. Preserve it when replacing a call so a later trace can locate the source site.

## 6. Review and reproduce

Start at the repository root. The scripts expect this worktree's CTK-JS-023 pinned source, profile, expected stdout, and the existing Node 22 capture binary. The second command is the full profile. Skip it when reviewing the committed tables.

```sh
T=ttmp/2026/12/12/CTK-JS-030--domain-specific-ir-for-react-ssr
node --conditions=ctk-source "$T/scripts/02-probe.mjs"
batch bash "$T/scripts/01-profile.sh"
```

Compare a normal object, a null prototype, an enumerable ancestor, a hidden shadow, a deleted key and a primitive with Node. Check key order and the number of getter calls. Verify that the new operation appeared and disappeared at the expected boundaries. A correct checksum alone could also mean that the selector matched nothing.

Read the next two studies for pass safety and the benchmark denominator. The architectural question is whether a new representation enables a transformation the direct-call implementation cannot express as clearly. Equal generated code would make integration cost and preservation of meaning the distinguishing evidence.
