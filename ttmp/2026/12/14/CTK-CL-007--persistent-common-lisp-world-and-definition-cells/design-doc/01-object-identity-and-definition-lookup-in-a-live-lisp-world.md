---
Title: Object identity and definition lookup in a live Lisp world
Ticket: CTK-CL-007
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/atoms.ts
      Note: Closed literal and identity baseline
    - Path: repo://packages/toolkit/src/collection.ts
      Note: Live ordered membership and descriptions
    - Path: repo://ttmp/2026/12/14/CTK-CL-007--persistent-common-lisp-world-and-definition-cells/sources/names.txt
      Note: Reference inventory
ExternalSources: []
Summary: Object identity and definition lookup in a live Lisp world
LastUpdated: 2026-12-14T23:20:24.637751159-05:00
WhatFor: Object identity and definition lookup in a live Lisp world
WhenToUse: Read before planning or changing this subsystem.
---

# Object identity and definition lookup in a live Lisp world

## Begin with the identity of one name

Suppose two files both contain `rate`. The reader encounters this spelling twice, at two source offsets. In a shared package it should produce the same symbol. A second package may define an unrelated symbol named RATE. An importing package may refer to the original RATE even though that symbol was created elsewhere. Later, changing the value of RATE must leave its identity intact.

This is the first requirement for interactive compilation. A *world* is the runtime state shared by reads, compilations and calls in one session. Each world owns packages, symbol metadata, global cells and an object heap. A *cell* is a location whose contents can change. A symbol used as a variable names one cell and the same symbol used as a function names another. A binding inside a function is a separate, lexical decision made by the semantic compiler.

```lisp
(defparameter rate 10)
(defun rate (x) (+ x 1))
(values rate (rate rate))        ; 10 and 11
```

This sequence is the eventual execution contract. This ticket provides the world that holds the value and function. CTK-CL-010 interprets the two syntactic uses and CTK-CL-011 invokes the resulting code.

## What exists and where it stops

Read [index.ts](../../../../../../apps/common-lisp/src/index.ts). The current `compiler` stage graph turns a string into resolved definitions and a literal table. The layout determines the number of globals and transfer destinations once. The entry emitted by `emit` initializes those cells on each call and the decoder interprets the result vector against that closed layout.

[Atoms.intern](../../../../../../apps/common-lisp/src/atoms.ts) gives a spelling a number within a module. Create two unrelated modules and the same number can stand for different names. The application can safely decode each result against its originating module. Reusing those numbers for code loaded into an existing session would make definitions depend on compile order. Freezing the current arena after a call also fails to address namespace identity.

Keep the direct Mid tests and their historical evidence. A live session will use one persistent allocator. The later native backend must link against the world's cells and literals before the closed lowering can be removed. There is no conversion API between raw module words and live world words.

## Supported domain and representation

This ticket provides the host API for synchronous, single-threaded worlds. Operations act on exact, case-sensitive strings and words belonging to that world. Readtable case conversion belongs to the reader. The operations cover package creation with nicknames, direct use, import, shadow, shadowing import, export, unexport, unuse and unintern, uninterned symbols, global values, function definitions, special declarations and host roots. Package names and nicknames are unique in one world. Native linking, the Lisp-visible library of package functions and thread-local binding stacks are follow-up work.

| Word | Meaning | Owner |
|---|---|---|
| Even signed word | Signed 63-bit immediate shifted left one bit | Heap numeric API |
| Low two bits 01 | Symbol identity | World symbol table |
| Low nibble B | Character code above the tag | Character primitives |
| Low nibbles 3, 7, F | Stable heap handle with a separately stored object kind | CTK-CL-008 |

NIL and T keep words 1 and 5. Both are constants and name themselves. A fresh symbol gets a distinct ID even when its name is a duplicate. Package membership and definitions are world-local. Stable IDs let a moving collector change a payload address without changing the key in a package table. Interning the entire textual program in one global process dictionary would prevent independent sessions and would turn spelling into identity.

```text
World
  packages ──► SHOP ──uses──► COMMON-LISP
                 │
                 └─ RATE ──► symbol word
                                 │
                             LispSymbol
                           /     |      \
                        home   value   function
                               cell      cell
                                |         |
                               10    closure handle
                                           |
                                     heap payload
```

The package owns a mapping. The symbol records its home. Importing an already interned symbol installs another mapping to the same word. Shadowing a name creates a present symbol when needed and records a local preference so a later export from another package cannot silently change what the reader selects.

## Bootstrap and lookup

The local reference command `sbcl --noinform --disable-debugger --script scripts/01-names.lisp` from this ticket directory produced 978 external names in SBCL 2.2.9.debian. Use the [inventory](../sources/names.txt) as bootstrap data. Include these names in the TypeScript workspace so applications do not read ticket files or start SBCL. The names are independent of what the runtime can execute. A name may be accessible while its function cell is unbound.

Create COMMON-LISP with nickname CL, KEYWORD and COMMON-LISP-USER with nickname CL-USER. Make the latter use COMMON-LISP. Select it initially. The KEYWORD package interns external self-valued constants. The reader maps `:X` to the symbol named X in that package. The colon belongs to the printed representation.

```text
find(package, name):
    if name present locally
        return its word and internal or external status
    candidates = external symbols named name in directly used packages
    if distinct candidates disagree
        report a name conflict
    return the one inherited word or absence

intern(package, name):
    use the accessible word if one exists
    otherwise allocate a symbol with this package as home
    record it as present
    if this is KEYWORD, export and make self-valued
```

Lookup does not follow chains of use relationships. A package using B inherits only what B exports, including names B explicitly reexports. Access through several packages to the very same word is unambiguous. A use or export operation checks for distinct identities in affected packages. Check downstream packages on export even when the use relationship predates the new name. When removing a shadowing symbol, check whether two inherited words would become visible.

See the HyperSpec entries for [FIND-SYMBOL](https://www.lispworks.com/documentation/HyperSpec/Body/f_find_s.htm), [INTERN](https://www.lispworks.com/documentation/HyperSpec/Body/f_intern.htm), [USE-PACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/f_use_pk.htm), [EXPORT](https://www.lispworks.com/documentation/HyperSpec/Body/f_export.htm) and [SHADOW](https://www.lispworks.com/documentation/HyperSpec/Body/f_shadow.htm). These functions specify language behavior. The host API separates an absent lookup from the word NIL by returning undefined for absence.

For example, create A, B and CLIENT. Have CLIENT use both packages while they are empty. Export A:X. At this point CLIENT inherits A:X. A later export of B:X would introduce a second accessible identity in CLIENT. The implementation can find the conflict by following the reverse use edge from B to CLIENT. To resolve the ambiguity deliberately, CLIENT can shadow X before the second export. Removing that shadow then requires a new conflict check.

## API and invalidation

The mutually dependent package and symbol operations live in `apps/common-lisp/src/world/world.ts`. The KEYWORD package is reserved for keyword interning. Use ordinary packages for imports, use relationships and shadows. The consumer imports the public workspace entry after integration.

```ts
const w = new World()
const shop = w.makePackage('SHOP')
const price = shop.intern('PRICE')
shop.export(price)
w.current.use(shop)
const definition = w.symbol(price)
definition.value.set(w.heap.integer(10n))
const seen = definition.value.version
definition.value.set(w.heap.integer(11n))
const changed = definition.value.version !== seen
```

- `w.packages().get(name)` selects a live package. `w.package(name)` also resolves nicknames. `w.current` is the reader's default.
- `w.cl(name)` resolves an external standard symbol. `w.keyword(name)` interns a keyword. `w.uninterned(name)` creates an identity without a package. `w.symbol(word)` returns metadata and binding cells.
- `p.find(name)` and `p.status(name)` observe a namespace without populating it. `p.intern(name)` performs the mutation. `p.describe()` and `w.packages().describe()` expose detached observations for tools.
- `symbol.value` and `symbol.function` are independent versioned cells. A call by name reads the current function. A previously obtained function value continues to refer to the earlier object. `symbol.special` controls subsequent binding analysis. A dynamic binding belongs to an active call.
- The proposed `w.retain(word)` returns a handle with `get()` and `release()`. Use this when a result must outlive the next read, invocation or collection.

The existing toolkit `Collection` constructor is internal to the package although its type is public. Export it as a value from `packages/toolkit/src/index.ts`, document the Map and array cases and add a public import test. A read-only collection over the canonical package map gives us the same iteration, selection and description operations as IR operations and rule sets. Keep nickname lookup out of that map to avoid visiting a package twice. A bespoke wrapper around Map would duplicate those operations.

A global generation counter would invalidate every optimized call after an unrelated assignment. A version on each cell lets the optimizer record precise dependencies. The initial VM simply reads through the cell. Specializations depending on world state must either check the assumption before use or arrange invalidation. Toolkit [stage graphs](../../../../../../packages/toolkit/src/stages.ts) observe explicit graph input changes. A mutation inside a captured world does not automatically change a stage version. Therefore install a definition as a deliberate runtime operation, outside cached graph computation.

## Lifetime and collection

The proposed CTK-CL-008 heap exposes `roots(() => Iterable<Word>)`, `scope(keep => ...)` and `collect()`. The world supplies a provider for all bound global cells and retained results. When a closure is replaced, the previous word disappears from its cell. It remains reachable while a host handle or other Lisp object references it. A function's code must retain its literal values as well as its captured variables. The VM ticket defines the exact tracing representation.

```ts
const old = w.retain(definition.value.get())
definition.value.set(w.heap.string('replacement'))
w.heap.collect()
const previous = old.get()
old.release()  // further use of a heap object needs another root
```

A symbol table retaining every uninterned name for a whole world is a known retention cost. This first design gives symbol metadata world lifetime. Keep that limitation visible on repeated compilation of generated names. A later tracing review must determine when uninterned symbol metadata and its bindings can be reclaimed. Test this separately from reclamation of pairs and strings.

## Implementation and verification

1. Reproduce the standard name list. Check uniqueness and representative punctuation, lambda-list keywords and operators. Distinguish the standard name inventory from function availability.
2. Implement exact lookup and the package graph. Use two producers exporting RATE. Check a downstream conflict, a legal shadow, and duplicate import paths to a single symbol. Exercise a late export and removal of a shadowing name.
3. Implement cell mutation and binding removal. Read the same spelling as variable and function, replace one, and verify the other version stays fixed. Check keyword and constant semantics.
4. Integrate root enumeration. Collect after every allocation with a retained list, a replaced global and a second independent world. Observe survival and reclamation using the heap verifier.
5. Add source exports, workspace documentation, and `test/world.test.ts`. Request `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede`. Report the actual counts. Repeat on both native hosts at integration.

## Later

- Integrate package deletion and renaming with the library and condition system once live reader references participate.
- Revisit symbol tracing when macro expansion generates uninterned names at scale.
- Add persistence of definitions across processes with the file loader.
