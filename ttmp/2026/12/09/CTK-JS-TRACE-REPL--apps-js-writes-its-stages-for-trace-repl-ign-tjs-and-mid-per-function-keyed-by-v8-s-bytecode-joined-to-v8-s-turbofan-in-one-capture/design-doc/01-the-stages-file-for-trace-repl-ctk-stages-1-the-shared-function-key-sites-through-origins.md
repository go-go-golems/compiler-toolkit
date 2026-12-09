---
Title: 'The stages file for trace-repl: ctk-stages/1, the shared function key, sites through origins'
Ticket: CTK-JS-TRACE-REPL
Status: active
Topics:
    - compiler
    - javascript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/program.ts
      Note: BytecodeFunction.key, the function key shared with trace-repl
    - Path: repo://apps/js/src/stages.ts
      Note: the writer of ctk-stages/1
    - Path: repo://apps/js/test/stages.test.ts
      Note: the keys pinned against trace-repl, sites, refusals
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: root-stack stores and reloads have the call as their origin
    - Path: repo://packages/mid/src/opt/inline.ts
      Note: an inlined builtin's copy has the call as its origin
ExternalSources: []
Summary: 'The file apps/js writes for trace-repl (ctk-stages/1): every function of a program after each step of the whole-program compiler, keyed by the same function key and bytecode offsets trace-repl gives V8''s records of the same program.'
LastUpdated: 2026-12-09T16:01:16.983476892-05:00
WhatFor: ""
WhenToUse: ""
---

# The stages file for trace-repl: ctk-stages/1, the shared function key, sites through origins

trace-repl reads what V8 did to a JavaScript program: TurboFan's graph after each phase, the feedback each instruction
collected, the inline caches and the deopts (trace-repl's TRACE-002, design-doc 01 §2 and §5). It keys every one of those
records by the bytecode instruction it belongs to. apps/js compiles the same bytecode, so each of our ops also belongs to
one instruction. This document defines the file apps/js writes so that trace-repl can put the two side by side: for
each instruction, V8's feedback and TurboFan's operation next to the op we made of it (TRACE-002 design-doc 01 §6).

The file is written by `npm run js -- stages <program.js> -o FILE` (src/stages.ts). trace-repl reads it; nothing in
compiler-toolkit reads it back.

## 1. Two keys that both tools can compute

A record joins only if both tools name the same instruction the same way. Neither tool's own names work:

- apps/js names a function by its `id` (`point`, `f3` for an anonymous one, `point#2` on a clash, program.ts), which
  depends on how the importer walks constant pools.
- V8 names a function by the address of its SharedFunctionInfo, which changes on every run.

Both tools hold the bytecode V8 printed, byte for byte. The **function key** is built from it:

```
key  = name + "#" + first 12 hex digits of sha256(the function's instruction bytes, concatenated in offset order)
       + ".1", ".2", …  only when a name and a digest repeat, in the order of each function's first source position
site = key + "@" + bytecode offset
```

`point#55160ecf8fad@21` is the instruction `Mul r1, [3]` (`zi * zi`) in `point` of mandel-900.js. The top level has
no name, so its key is `#496eb512800b`. trace-repl computes the same three keys from its own capture of the program
(`a.variant("mandel").function(n).id` on its `pkg/v8/testdata/capture-v8`); test/stages.test.ts pins them. The key is
`BytecodeFunction.key` (program.ts); the rank is the order trace-repl already uses (it sorts by source start).

## 2. The format

One JSON document per program:

| field | what |
|---|---|
| `format` | `"ctk-stages/1"` |
| `v8` | the V8 whose bytecode the importer reads (`V8_VERSION`, bytecodes.ts) |
| `program` | the program's file name, its SHA-256 and size (null when only a listing was given) |
| `listing` | the SHA-256 and size of the listing the program was imported from |
| `functions` | `{key, id, name, top, compiled, instructions}` for each function of the program, the top level (`top`) first; `instructions` are its bytecode instructions, `{offset, text}`, as V8 prints them: the sites |
| `stages` | `{seq, track, name, fn, ops}`: one function after one step |
| `events` | `{kind: "refused", type, fn, site, reason}`: a function the whole-program compiler does not compile |

A **track** is one IR, the way trace-repl's LLVM domain keeps `middle` and `backend` apart:

| track | stages, in order | what it is |
|---|---|---|
| `ign` | `translate` | the bytecode as SSA, one op per instruction or less (translate.ts) |
| `tjs` | `speculate-whole` | the speculating IR of the whole-program compiler (whole.ts `speculateWhole`) |
| `mid` | `lower`, then each of mid's passes that changed the function (`inline`, `simplify`, `gvn`, …) | the module `compileWhole` made, root stack included, then `optimizeMid` |

mid's stages come from the toolkit's `trace` instrument (`tk.instruments.trace`), which records a function after every
step that changed it. Only the program's own functions (`<id>#call`) are recorded, not the runtime's builtins.

An **op** is `{id, ref, op, block, args, attrs, label, site}`. For `point@21`, one op in each IR, from the mandel fixture:

```json
ign  {"id": 13,  "ref": "%14", "op": "mul", "block": "b13", "args": ["%13", "%13"], "attrs": {"slot": 3},
      "label": "%14 = mul %13, %13, slot=3", "site": "point#55160ecf8fad@21"}
tjs  {"id": 16,  "ref": "%18", "op": "generic_binary", "block": "b13", "args": ["%9", "%9"], "attrs": {"operator": "mul"},
      "label": "%18 = generic_binary mul %9, %9", "site": "point#55160ecf8fad@21"}
mid  {"id": 102, "ref": "%39", "op": "call", "block": "ok2", "args": ["%93", "%93"], "attrs": {"func": 63, "ty": "i64"},
      "label": "%39 = call GenericMultiply(%93, %93)", "site": "point#55160ecf8fad@21"}
```

`slot` is V8's feedback slot (`[3]`), the same number trace-repl's feedback records carry. TurboFan made `Float64Mul` of
this instruction (TRACE-002 design-doc 01 §2.7: `Float64Mul #77 <- … <- bytecode@21`); we call a generic builtin. That row is the work list apps/js's
speculation is for.

## 3. Sites through origins

translate.ts gives every ign op its instruction (`b.loc(`${f.id}@${offset}`, …)`). The lowerings to tjs and mid copy
`loc` onto what they build, and a pass that rewrites a value names the value it replaces as its `origin`. An op's site
is therefore the first `loc` found from the op back through its origins, breadth first, that names an instruction of
the program (a runtime builtin's own `loc` does not).

Two places made ops with neither, and this ticket gives them an origin (metadata only: no pass reads origins, only the
toolkit's `trace()` and this file):

- **mid's inliner** (`packages/mid/src/opt/inline.ts`): the copy of a callee keeps the callee's `loc`, so an inlined
  JavaScript function keeps its own instructions. A runtime builtin has no `loc`; its copy now has the call as its origin,
  so it is charged to the instruction that called it. In mandel's `point`, the `GenericAdd` at `@24` is inlined: 16 ops
  at `@24` before, 143 after.
- **the root stack** (`packages/mid/src/opt/gcroots.ts`, precise mode): the stores before a call and the reloads after
  it now have the call as their origin (a reload also has the value it reloads). In `point`, 144 of 267 ops of the
  lowered mid are these stores and reloads.

With both, 92% of `point`'s ops have a site after inlining (1036 of 1122; 65 before the change), 93% after `gvn`. What remains without one is
mostly `arg`, constants and the root stack's entry check.

## 4. Refusals

`speculateWhole` refuses a function it cannot compile and names the op it stopped at. The `Refusal` now keeps that op's
`loc` (`WholeSpeculation.rejectedAt`, `WholeProgram.rejectedAt`), so the event has a site: in corpus/bits.js,
`ops@0` is refused with `… is not compiled yet`. A function translate.ts skips is a `refused` event of type `translate`
with no site. A refused function has an ign stage and no tjs or mid.

## 5. What is not recorded, and open questions

- **Size.** mandel-900.js writes 1.47 MB: mid after inlining holds 1000 ops per function, each with its label. trace-repl
  stores the file in its capture as it does TurboFan's JSON files, which are larger.
- **Only the whole-program compiler.** The tiered compiler's versions (`f#int32`, `f#entry`, tier.ts) and the backends'
  output (Wasm, native code) are not recorded. A `codegen` track, like trace-repl's for TurboFan's schedule and code, is a
  later step.
- **The same key for profiles.** CTK-JS-012 plans a profile format keyed by function and bytecode offset. If it uses
  this key, its profiles join trace-repl's records the same way.

## 6. The reader: trace-repl's ctk domain

trace-repl (branch `trace-002/v8-design`, ec524ef and b59e9b1) reads this file as its `ctk` domain. `trace-repl
capture program.js --domain ctk --ctk-js <this checkout>/apps/js --into CAPTURE` runs the `stages` command and adds
the file to a capture of the same program under V8; `trace-repl help trace-repl-ctk` documents the queries. On
mandel-900.js, the join of V8's sites, TurboFan's last phase and our mid after lowering gives, for `point`:

| offset | instruction | V8's feedback | TurboFan | ours |
|---|---|---|---|---|
| 15 | `Mul r0, [2]` | Number | (none: the same product as offset 37) | `GenericMultiply` |
| 21 | `Mul r1, [3]` | Number | `Float64Mul #77` | `GenericMultiply` |
| 24 | `Add r4, [1]` | Number | `Float64Add #78` | `GenericAdd` |
| 43 | `Mul r1, [8]` | Number | (none: the same product as offset 21) | `GenericMultiply` |
| 61 | `Mul r4, [10]` (`2 * zr`) | Number | `Float64Add #73` | `GenericMultiply` |
| 82 | `Inc [12]` | SignedSmall | `Int32Add #59` | `GenericIncrement` |

(six of its thirteen rows; trace-repl's `examples/ctk/02-worklist.js` prints all of them.) Every arithmetic
instruction had `Number` or `SignedSmall` feedback, and TurboFan made a machine operation of each, or none where it
found a common subexpression. We call a generic builtin at every one. These rows are the reference answers for
speculating from recorded feedback (`speculate.ts`'s step 9).
