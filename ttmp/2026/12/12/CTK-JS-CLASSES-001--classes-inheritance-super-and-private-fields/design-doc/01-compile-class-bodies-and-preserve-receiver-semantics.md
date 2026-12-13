---
Title: Compile class bodies and preserve receiver semantics
Ticket: CTK-JS-CLASSES-001
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Expression, statement and super refusals
    - Path: repo://apps/js/src/front/scopes.ts
      Note: Class declarations and private environments
    - Path: repo://ttmp/2026/12/12/CTK-JS-CLASSES-001--classes-inheritance-super-and-private-fields/scripts/01-host.mjs
      Note: Reference behavior in native JavaScript
ExternalSources: []
Summary: Support JavaScript classes with lexical private names, inheritance and receiver-correct super operations.
LastUpdated: 2026-12-12T19:39:23.299613697-05:00
WhatFor: Plan classes, inheritance, super and private fields for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-CLASSES-001.
---

# Compile class bodies and preserve receiver semantics

## Application case

An application model may extend a host class, initialize private state and call an inherited formatter. Support class declarations and expressions, constructors, methods, accessors, public and private fields, static members, computed keys, inheritance and `super` in the CTK host path.

```js
class Item extends Label {
  #id
  constructor(id) {
    super()
    this.#id = id
  }
  label() { return super.label() + this.#id }
  static owns(value) { return #id in value }
}
```

`front/scopes.ts` already declares class names. Its expression walk currently visits the superclass and skips the body. `front/generate.ts` refuses classes, `super` and private names in multiple paths. `HostRuntime.construct` already accepts a new target and uses `Reflect.construct`.

## Design

Compile each method and initializer with the ordinary function generator. Attach a serializable class description to the program with references to compiled functions and declaration positions. Evaluate that description each time the class expression executes. Two evaluations of the same source must not share private identity.

```text
class evaluation
  evaluate heritage, create constructor and prototype
  create a lexical environment for private names
  evaluate keys and install methods and accessors
  execute static initialization in source order

construction
  base       initialize fields before constructor body
  derived    bind result of super(), initialize fields
```

- Extend scope analysis for the inner class name, strict methods, private references and arrows capturing `this` or `super`. Preserve the method's home object separately from the call receiver.
- Lower `super.x` with the prototype of the home object as the lookup start and the current receiver for accessors and calls. Use the existing host construct operation for `super(...)` with the actual new target. Preserve the uninitialized receiver in a derived constructor until construction succeeds.
- Use host property descriptors for non-enumerable methods and accessors. Define fields as own properties. Reuse existing own-property operations where applicable. Keep private storage in per-class host weak collections captured by the class environment. String keys or public symbols would expose the fields to reflection.
- A source transform to constructor functions is the smallest alternative. It still needs correct descriptors, private identity and derived receiver handling. Keeping method bodies in CTK preserves their locations and invocation counts.

## Review example

Instantiate a derived class, borrow an inherited method and use a getter reading the receiver. Compare an object made with `Object.create(Item.prototype)` against a real instance. Exercise a base constructor returning a different object, static and instance initialization order, and an inherited field setter. Use React class rendering as a downstream check once the language behavior works.

## Host observation

Run `node scripts/01-host.mjs` from this ticket. On Node v24.18.0 the [example](../scripts/01-host.mjs) gave the following result.

```text
row7 true true false
```

A prototype lookalike passed instanceof but failed the private brand check. The derived method called the base with the real receiver. This is the reference behavior for a future CTK test.

## Later

- Decorators need a separate syntax and evaluation contract.
- Native object layout and optimized private access depend on measured host behavior.
