---
Title: Preserve template identity and tag receivers
Ticket: CTK-JS-TEMPLATES-001
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/bytecodes.ts
      Note: Existing GetTemplateObject encoding
    - Path: repo://apps/js/src/front/generate.ts
      Note: Template expressions and receiver-aware calls
    - Path: repo://ttmp/2026/12/12/CTK-JS-TEMPLATES-001--tagged-template-literals/scripts/01-host.mjs
      Note: Reference behavior in native JavaScript
ExternalSources: []
Summary: Call template tags with stable frozen string arrays, raw text and the original substitution values.
LastUpdated: 2026-12-12T19:39:26.032575653-05:00
WhatFor: Plan tagged template literals for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-TEMPLATES-001.
---

# Preserve template identity and tag receivers

## Application case

A formatter or styling library can cache work for a literal and handle each new substitution as a JavaScript value. Support tagged templates with expression and member tags, repeated calls, raw and cooked strings and embedded expressions from the current source subset.

```js
function render(row) {
  return view.label`Name: ${row.name}`
}
```

The function receives `view` as its receiver, a frozen array of string segments with a frozen `raw` array, and the value of `row.name`. A second call to this same site sees the same array. Equal text in another literal is a different site. Ordinary interpolation would convert values to strings and discard that identity.

## Design

1. In `front/generate.ts` reuse the receiver handling in `call`. Evaluate the tag once before the substitutions. Reuse Acorn's cooked and raw fields. The untagged `template` path joins strings and rejects invalid escapes, which is inappropriate here.
2. Add a template record to `Constant` in `program.ts`. Keep one entry per site. Use the parser's null cooked segment for an invalid escape and materialize it as `undefined` at runtime. This distinction survives package JSON. The raw segment is retained.
3. Emit `GetTemplateObject`. Its opcode and constant operand already exist in `bytecodes.ts` and `verify.ts`. Verify the record type and segment counts. In `translate.ts` lower it to a host operation keyed by the function and site within this executable.
4. The host lazily constructs the frozen array with a non-enumerable `raw` property. Cache by site within the runtime using a stable compiled identity. New closures of the same function share a site. A new program installation starts with its own records.
5. Evaluate substitutions from left to right and invoke the ordinary call path. Preserve the tag's source position and the existing exception edges.

## Review example

Compare a member tag at the same site with a second identical literal. Check object identity, both frozen arrays, getter order and an object argument that must remain uncoerced. Round-trip the program through the PatchOS bytecode format with an invalid cooked escape.

## Host observation

Run `node scripts/01-host.mjs` from this ticket. On Node v24.18.0 the [example](../scripts/01-host.mjs) gave the following result.

```text
true true false true true true 2
true \unicode
```

One site reused its object, another site with identical text did not. Both arrays were frozen. An invalid escape preserved raw text and yielded an undefined cooked value. This is the reference behavior for a future CTK test.

## Later

- Formatting, localization and styling libraries are downstream consumers. No template language belongs in the compiler.
