---
Title: Implementing package identity hashing and type relations
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/common-lisp/src/world/expand.ts
      Note: Compile-time macro and declaration support.
    - Path: apps/common-lisp/src/world/machine.ts
      Note: Dynamic lookup, primitive registration and callback invocation.
    - Path: apps/common-lisp/src/world/place-primitives.ts
      Note: Property lists and canonical SETF functions.
    - Path: apps/common-lisp/src/world/primitives.ts
      Note: Symbol lookup and structural equality.
    - Path: apps/common-lisp/src/world/printer.ts
      Note: Readable symbol qualification.
    - Path: apps/common-lisp/src/world/reader.ts
      Note: Name resolution and feature expressions.
    - Path: apps/common-lisp/src/world/session.ts
      Note: Top-level effects and file processing.
    - Path: apps/common-lisp/src/world/unit.ts
      Note: Late symbolic relocation in a fresh world.
    - Path: apps/common-lisp/src/world/world.ts
      Note: |-
        Symbol cells, use graph, package registry and identities.
        Namespace and symbol ownership
    - Path: repo://apps/common-lisp/src/world/array-text.ts
      Note: Logical string bounds under displacement.
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Existing type procedure registration and condition slots.
    - Path: repo://apps/common-lisp/src/world/equality.ts
      Note: One worklist for structural comparison and lookup.
    - Path: repo://apps/common-lisp/src/world/hash-tables.ts
      Note: Strong storage and mutation
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Traced slots and retirement of host metadata.
    - Path: repo://apps/common-lisp/src/world/readtable.ts
      Note: Host syntax and copy semantics.
    - Path: repo://apps/common-lisp/src/world/readtables.ts
      Note: Live table associations
    - Path: repo://apps/common-lisp/src/world/selection.ts
      Note: Shared comparison and projection
    - Path: repo://apps/common-lisp/src/world/type-proof.ts
      Note: Three-way proof and witness restriction
    - Path: repo://apps/common-lisp/src/world/types.ts
      Note: Classifiers, normalized arrays, intervals and type membership.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/reference/01-auditing-symbol-package-hash-and-type-observations.md
      Note: Source provenance and observed counts
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/01-reference.mjs
      Note: Twelve SBCL observations before implementation.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/05-replay.sh
      Note: Cross-host reproduction
ExternalSources:
    - https://www.lispworks.com/documentation/HyperSpec/Body/m_defpkg.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/m_in_pkg.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/v_pkg.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_has.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_sxhash.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_maphas.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_typep.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_subtpp.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/m_deftp.htm
Summary: Unify package identity and dynamic lookup, traced hash tables and type relations across the compiler and runtime.
LastUpdated: 2026-12-15T10:04:24.652010596-05:00
WhatFor: Unify package identity and dynamic lookup, traced hash tables and type relations across the compiler and runtime.
WhenToUse: Read before implementing CTK-CL-014B or revising its contracts.
---

# Implementing package identity hashing and type relations

## What identifies a Lisp object?

A symbol is an object with a name and independently mutable definitions. A package associates names with symbols and controls which names other packages can inherit. Two symbols can have the same spelling and remain distinct. A hash table chooses a relation that decides when two keys designate the same entry. A type denotes a set of objects. These three features interact whenever the reader resolves a name, a table compares keys and a type predicate inspects the result.

Use this file as the first acceptance case. SBCL verified the two expected packets before implementation against the source baseline `df8f90a`. The activation section records the evidence.

```lisp
(defpackage "MEASURES" (:use "COMMON-LISP") (:export "LOOKUP"))
(in-package "MEASURES")

(defun lookup ()
  (let ((tab (make-hash-table :test 'equalp)))
    (setf (gethash (list 'sample 1) tab) nil)
    (multiple-value-bind (v present)
        (gethash (list 'sample 1.0d0) tab :missing)
      (values v present (typep tab 'hash-table)
              (eq 'sample (intern "SAMPLE"))))))
```

Call `(measures:lookup)` from COMMON-LISP-USER after loading the file. In a fresh target the intended results are NIL, T, T and NIL. The first result is the stored value. The second confirms the entry exists. EQUALP compares the lists recursively, including numerical equality between 1 and its double representation. The symbol SAMPLE in the two quoted lists was resolved in MEASURES when the program was read. The final INTERN runs in the caller's current package. It creates COMMON-LISP-USER::SAMPLE, which is distinct from MEASURES::SAMPLE. In the following call a dynamic binding temporarily makes MEASURES current. Only the fourth value changes, from NIL to T. The two distinct runtime calls therefore test the same compiled code without recompilation.

```lisp
(let ((*package* (find-package "MEASURES")))
  (measures:lookup))
```

### Supported domain

Design for synchronous, trusted Lisp code in one world at a time, including loading independently compiled files into a fresh world. Implement package construction and mutation, ordinary symbol operations and property lists, dynamic package selection, the four standard hash-table tests, mutation and iteration, and type operations over the Lisp objects provided through CTK-CL-014A. Include user conditions and type aliases, numerical intervals, array shapes and element upgrading. Coordinate future class and stream registration through the same type service. A file can contain ordinary portable literals. Mutable runtime services must be constructed by executable forms at load time.

Use valid type specifiers in the context where the standard admits them. Runtime predicates inspect concrete objects. A declaration specifying a function signature can be meaningful to the compiler even when it cannot be passed to `TYPEP`. Table keys must remain stable under their selected equivalence relation while present. The initial implementation uses strong references for entries.

## What already exists

Read `apps/common-lisp/src/world/` in the following order. A `Word` is a Lisp value encoded as a signed bigint. Heap handles are stable identities for objects whose payloads can move. A heap root is a Lisp value that the collector must treat as reachable. Any host container of words surviving an allocation must participate in the heap's tracing protocol.

| File and entry point | Existing behavior to preserve or extend |
|---|---|
| `world.ts`, `World.symbol`, `LispSymbol`, `Cell` | Each symbol has independent value and function cells. Property lists, macros, symbol macros, compiler macros and place expanders have their own cells. Bound contents are roots. |
| `world.ts`, `LispPackage` | Tracks present symbols, external names, shadows, directly used packages and reverse users. `find` checks present names before inheritance. `status` returns internal, external or inherited. |
| `reader.ts`, `atom` and feature conditional code | Reader case folding and escaping precede name resolution. Unqualified names use the current package. One colon requires an external name, two permit interning. `#:` creates an uninterned symbol. |
| `printer.ts`, symbol printing | Qualification depends on whether the current package resolves the name to that same word. |
| `session.ts`, `read`, `process`, `compile` and `load` | Reads each next form after processing its predecessor. The file compiler emits analyzed expressions called Core. |
| `unit.ts`, `capture` and `instantiate` | Saves symbol home and spelling, fresh symbols by slot and SETF function identities by accessor. Resolves each unit immediately before visiting it. Rejects incompatible target shadows. |
| `primitives.ts`, `place-primitives.ts` and `callbacks.ts` | Existing `INTERN`, `FIND-SYMBOL`, membership helpers, property-list operations, symbol cells and dynamic lookup should migrate to the shared implementation. |
| `machine.ts`, `value`, `assign` and `call` | Resolves dynamic bindings and supports Lisp calls from inside host procedures, including nonlocal transfers. |

The preceding implementations provide `world.types` in `types.ts` with `define` and `derives` for named types and `of` and `matches` for conditions and restarts, exact numeric comparisons in CTK-CL-014 and logical array access in CTK-CL-014A. Extend these owners. The activation notes below identify the entry points. A private package map inside the reader or a second type hierarchy for `CHECK-TYPE` would make these consumers disagree.

## Package identity and dynamic selection

Distinguish the home of a symbol from all the packages where it is accessible. A name is present if a package directly holds it. A present name can be internal or external. An inherited symbol is accessible through a directly used package's external names. Importing a symbol into another package makes it present there and normally keeps its original home. A newly interned symbol has an owning package. A fresh symbol has none until installed. Never infer identity from the name alone.

```text
world canonical names  ──> MEASURES package <── nickname index
                               |
                        present["SAMPLE"] ───> symbol S
                               |                home = MEASURES
                        external["LOOKUP"]      value cell, function cell, plist

COMMON-LISP-USER        present["SAMPLE"] ───> symbol U
                                                home = COMMON-LISP-USER
S and U have the same spelling and different Word identities.
```

The baseline package object is a TypeScript `LispPackage`. Lisp code needs an ordinary word to bind, pass and compare. Associate each registered package with one traced nominal PACKAGE record and retain the same handle throughout renaming. Keep the current package maps as the authoritative graph. Store a registry of live associations, rooted while registered. A detached package can keep its classifier in the record, with no live registry entry. [DELETE-PACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/f_del_pk.htm) preserves the object as a package with NIL name. An old handle must never resolve to a newly created package of the same spelling. Using an interned package name as a stand-in would fail both deletion and rename.

Prefer lazy creation of the Lisp handle when first requested if it preserves the existing bare World allocation profile. Root newly allocated handles before any further allocation. Implement registration and deregistration inside World. Rename updates the canonical map and nickname index used by `packages()` and `package(name)`. Make the read-only name and nickname properties derive from one replaceable definition owned by the package. Unlink both sides of each use relation on deletion and review the home of each present symbol. A package that other packages use needs the continuable package condition defined by the [deletion rules](https://www.lispworks.com/documentation/HyperSpec/Body/f_del_pk.htm).

Proposed internal operations are shown here. The `Machine` owns dynamic bindings. The `World` owns identity and namespace state.

```ts
// Proposed methods on World
packageWord(pkg: LispPackage): Word
packageOf(designator: Word): LispPackage
renamePackage(pkg: LispPackage, name: string, aliases: string[]): LispPackage
deletePackage(pkg: LispPackage): boolean

// Proposed installation alongside installCalls and installPlaces
function installPackages(world: World, machine: Machine, r: Registration): void
function installTables(world: World, machine: Machine, r: Registration): void
```

A package designator may be the package object itself or a string designator. Reuse CTK-CL-014A's logical string access, including displaced strings. Preserve escaping and case. Keep `FIND-PACKAGE`'s absence result distinct from operations requiring an existing package. For [FIND-SYMBOL](https://www.lispworks.com/documentation/HyperSpec/Body/f_find_s.htm) return two values, including the keyword status even when the found symbol is NIL. For [INTERN](https://www.lispworks.com/documentation/HyperSpec/Body/f_intern.htm) a newly created symbol has NIL status on that call. Test explicit keywords, inherited NIL, uninterned duplicates and imported symbols without previous homes.

### Establish a single source of current-package state

Make [*PACKAGE*](https://www.lispworks.com/documentation/HyperSpec/Body/v_pkg.htm) special and initialize its global cell to the package word for COMMON-LISP-USER. Preserve `world.current` for standalone host reading by making it reflect that global choice. Within active Lisp execution read the current binding through `machine.value`. Supply a current-package lookup callback to reader and printer contexts created for the machine. Consult it at token or print time. A callback capturing a single package at reader construction would miss changes between top-level forms. Replace the feature-expression reader's temporary assignment of KEYWORD to `world.current` with a scoped reader context or a dynamic binding.

[IN-PACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/m_in_pkg.htm) treats its argument as syntax. Have it expand through the existing top-level phase mechanism, assigning the current binding both while compiling and while loading. For file operations establish local dynamic bindings initialized from the caller for `*PACKAGE*` and `*READTABLE*`, then restore them on normal and nonlocal return. Use the same dynamic binding facility as CTK-CL-013. See [COMPILE-FILE](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp_fi.htm) and [LOAD](https://www.lispworks.com/documentation/HyperSpec/Body/f_load.htm). An interactive top-level IN-PACKAGE persists between submissions.

[DEFPACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/m_defpkg.htm) has a prescribed operation order regardless of its source option order. Normalize names to literal strings before recording the definition so the loader does not need the new package in order to execute its creator.

```text
expand top-level DEFPACKAGE into compile, load and execute effects
    create or find the package and establish its names
    apply shadows and shadowing imports
    attach used packages
    process imports and requested interned names
    export the selected symbols
    return the package word

process IN-PACKAGE in the current dynamic scope
read the next source form using that package
emit symbolic references for that form
on load link only the next unit and run it before linking its successor
```

Reuse `LispPackage.checkIncoming` for conflict detection and `unintern`'s check for newly exposed conflicts. Surface name conflicts through package conditions with the affected package and symbol choices. For batch mutations validate the affected name set before publication and use the actual condition protocol to select any recovery. Cover imports, shadowing imports, export and unexport, use and unuse, package discovery, iteration and symbol enumeration. Implement `WITH-PACKAGE-ITERATOR` on the same accessibility walk used by `DO-SYMBOLS` and `DO-EXTERNAL-SYMBOLS`. Include a home-package distinction in the observations.

There is no portable package-lock API in these operations. Keep user packages mutable. Start without a new global lock extension. Respect standard package restrictions and retain KEYWORD self-values and external status. Audit existing tests that intentionally replace definitions to exercise native guards. A broad lock on all symbol cells would break that use and conflate a namespace operation with a definition update. Coordinate any additional protection for internal CTK names with library bootstrap.

Keep symbol behavior in its current cells. Audit `COPY-SYMBOL` with and without properties, `GENSYM`, `GENTEMP`, `SYMBOL-PACKAGE`, name and binding operations, and the plist operations `GET`, `REMPROP` and `GET-PROPERTIES`. A copied plist must not alias the old list spine. Reuse the existing place protocol for assignments. Check the lifetime of uninterned symbols and their bound cells. RET3 already links unowned symbol metadata to reachability. The new operations must use that protocol when a symbol changes its last owner.

## Hash tables that respect their test

A hash table uses a hash code to select a group of candidate entries and a test to find the matching key in that group. Unequal keys may collide. Keys equivalent under the selected test must produce the same group. A JavaScript Map keyed by Word directly implements identity lookup but fails for separately allocated equal ratios, lists, strings and composite keys.

For [MAKE-HASH-TABLE](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_has.htm) resolve the supplied symbol or function designator to one of the four standard tests. Default to EQL. Represent a table as a traced nominal record containing the test identity, count, size and growth settings, and a reference to its bucket vector. Each bucket names a chain of traced key, value and next fields. NIL is an empty link and is a valid key and value. A host-only map of entries would need an extra trace and reclamation protocol for every table. The heap already provides both.

| Test | Matching and hash inputs |
|---|---|
| EQ | Compare word identities. Use the stable word for the table's internal identity hash. |
| EQL | Compare like-typed numbers by value and characters by identity. Include numeric format and the signed-zero choice of CTK-CL-014. Other objects use identity. |
| EQUAL | Follow pair contents, active string characters and bit-vector bits. Incorporate EQL numeric values, symbol spelling and the supported structural cases. |
| EQUALP | Use exact mathematical components for numbers, case-folded characters and the same logical array dimensions and active elements as the equality predicate. Compare table contents independent of bucket order. |

Use the existing iterative equality worklist in `equality.ts` for both GETHASH and equality primitives. Reuse CTK-CL-014's reduced fractions and CTK-CL-014A's logical accessors. Handle EQUALP table comparison by testing counts and test identities, looking up each key under the table test and comparing corresponding values recursively. A table's own EQUALP hash can conservatively mix only count and test. This sacrifices distribution for keys that are tables while preserving the [required implication](https://www.lispworks.com/documentation/HyperSpec/Body/f_equalp.htm). Do not feed insertion order into that hash.

For [SXHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_sxhash.htm), compute a deterministic, nonnegative fixnum compatible with EQUAL and similar literals across sessions. A symbol's spelling is stable across home changes. The permanent numeric serial of its word is unsuitable for this operation. Select a documented integer mixing function, preserve order for pairs and elements, and measure bucket occupancy on real symbol names and structured data. Hashing by object identity on a shared child would change the result when the same subtree appears twice without sharing. Use an explicit traversal with completed-node memoization. Distinguish an active back edge from an already completed child. For a structural cycle choose a conservative hash for the entire cyclic traversal instead of using visit depth or allocation addresses. Test that equal cyclic graphs accepted by the existing equality walk reach the same bucket.

```text
lookup(table, key, default):
    slot = hash(table.test, key) modulo table.bucketCount
    entry = table.buckets[slot]
    while entry is not NIL:
        if equivalent(table.test, key, entry.key):
            return packet(entry.value, T)
        entry = entry.next
    return packet(default, NIL)
```

[GETHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_gethas.htm) exposes the presence bit in its second result. Use `Registration.define` for that packet. Its ordinary `SETF:GETHASH` writer receives the new value first, then key, table and optional evaluated default. Updating an entry does not change the count. Insertion allocates a rooted entry, grows if indicated, links the entry and increments the count. `REMHASH` unlinks one entry. `CLRHASH` must release references to all previous keys and values, even if bucket storage is reused.

Use a nonempty bucket vector even for a size hint of zero. Interpret an integer rehash size as additive growth and a floating rehash size as a factor. Preserve the reported settings. Treat the threshold as a hint and decide growth once per insertion. A threshold of zero must not trigger an unbounded retry loop. When growing, root both old and new storage until relinking finishes. Recompute the bucket from the hash, never from an arena address. Test occupancy, counts, getter values and liveness rather than a particular growth schedule.

For [MAPHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_maphas.htm), save the next entry before invoking `machine.call` with the current key and value. The callback may update or remove its current entry. Root any saved handle that can otherwise become unreachable across nested execution. Provide `WITH-HASH-TABLE-ITERATOR` through the same traversal and preserve its multiple-value protocol. Do not assume a particular visit order.

## Type relations over actual representations

A type specifier is Lisp syntax denoting a set of objects. A type predicate tests a particular object. A subtype query asks whether every member of one set belongs to another. It has an additional result reporting whether the implementation proved its answer. A small set of named predicates alone cannot decide interval inclusion, array specialization or derived types.

Extend CTK-CL-013's world-owned nominal type service. A nominal type is identified by a name or class identity and its declared ancestors, as with a user-defined condition. A compound type such as `(integer 0 9)` is described by constraints. Keep both cases in the same service. Use symbol identity in operator position so a user symbol named INTEGER cannot become the language's standard integer type by spelling alone.

Proposed internal operations follow. Keep type parsing separate from evaluation of predicates. A normalized type is a private representation of the name, constraints and subtypes after expansion.

```ts
type Answer = 'yes' | 'no' | 'unknown'
// Extend world.types. The context provides lexical expansion and machine calls.
normalize(spec: Word, context: TypeContext): Type
matches(object: Word, spec: Word, context?: TypeContext): boolean
of(object: Word): Word
subtype(left: Type, right: Type): Answer
```

[DEFTYPE](https://www.lispworks.com/documentation/HyperSpec/Body/m_deftp.htm) creates an expander. Use CTK-CL-012's destructuring and compilation machinery, including type-specific optional argument defaults. Make top-level definitions available to subsequent declarations and reinstall their functions on load. Record the expander in a rooted definition cell. Expand in the supplied environment, including nested type positions. Start without cross-call memoization to avoid stale results after redefinition. Never cache a borrowed Lisp word without retaining it.

- Normalize built-in aliases, condition and class names, open or closed numeric endpoints, exact member objects, cons components, complex part types and array shapes. Preserve the semantic distinction between `*` as a wildcard and T as an actual element type.
- Evaluate `AND`, `OR` and `NOT` over membership. Use EQL for `MEMBER` and `EQL` types. A `SATISFIES` predicate must run through the machine when checking a concrete value. Do not invoke arbitrary user predicates to guess a subset relation.
- For [TYPEP](https://www.lispworks.com/documentation/HyperSpec/Body/f_typep.htm), apply the same element upgrading as MAKE-ARRAY. Compare dimensions against array capacity, including dimensions hidden by the fill pointer. For [TYPE-OF](https://www.lispworks.com/documentation/HyperSpec/Body/f_tp_of.htm), produce a valid type specifier accepted by TYPEP for the object. Use actual named condition types and prepare CTK-CL-015's class relation.
- Reuse membership for `CHECK-TYPE`, handler discrimination and the type selection operations in the library. Use the established numeric and sequence constructors in `COERCE`. The compiler must not treat a local user predicate as a proof that it may erase a check.

[SUBTYPEP](https://www.lispworks.com/documentation/HyperSpec/Body/f_subtpp.htm) has a stricter certainty rule than a generic three-valued solver. The uncertain result is permitted only when at least one expanded input involves AND, EQL, a compound FUNCTION specifier, MEMBER, NOT, OR, SATISFIES or VALUES in type position. Simple names, supported class names, intervals and ordinary shapes require definite answers. Retain the source-level category after expansion so internal normalization of a built-in type into a union cannot accidentally weaken this rule.

```text
prove(left, right):
    compare normalized identities, empty set and universal type
    compare nominal ancestors and built-in set relations
    compare numeric domains, endpoint inclusion and representable formats
    compare array rank, dimensions, simplicity and upgraded representations
    compare complex part types by inclusion or equivalent upgraded representation
    compare cons products and finite enumerations
    use Boolean decomposition where sound
    if still unresolved and permitted: unknown
    otherwise the mandatory decision procedure is incomplete
```

Treat the last line as a missing implementation case to find during development. It is not a language result. A proof gives `(T,T)`, a refutation gives `(NIL,T)` and permissible uncertainty gives `(NIL,NIL)`. For `(subtypep '(integer 0 9) '(integer 0 (10)))` the exclusive upper endpoint 10 denotes the same integer set as an inclusive 9. The result is T,T. The reverse containment from `(integer 0 10)` to `(integer 0 9)` fails on 10 and is certain. For arrays with explicit element types, two distinct storage specializations are disjoint even when one expressed type is a subtype of the other. Test `(array bit (*))` against `(array t (*))` and separately against `(array * (*))`.

## Implementation order and qualification

1. Reconcile the scope with `world.types`, CTK-CL-014 numeric normalization, array metadata and the CTK-CL-014D symbol inventory. Add package handles and package designators. Verify canonical names, nicknames, import and inheritance, then rename, delete, shadowing conflicts and dangling handles. Extend `apps/common-lisp/test/world.test.ts`.
2. Add dynamic package binding to session, reader, printer and primitives. Run the opening example interactively and as separate compilation and load. Compare the target's current package before and after loading. Test escaped names, keyword feature expressions, nested dynamic bindings and unwind. Extend `test/{reader,unit,phases,places}.test.ts`.
3. Add equality-compatible hashes and traced tables. Compare generated operation traces with a test-only association list using the selected equality operation. Deliberately collide keys with one bucket, update and remove entries in callbacks, inspect second results and release dead keys under stress collection. Compare separately loaded SXHASH values in two worlds using different allocation orders. Track collision distributions and table growth.
4. Extend type normalization, membership and mandatory subtype coverage. Generate all pairs of supported named type categories. Check aliases, empty intervals, overlap, inclusive and exclusive bounds, upgrades and condition ancestry. Test effectful SATISFIES predicates and DEFTYPE redefinition in two worlds. Require `(typep x (type-of x))` for every supported concrete kind.
5. Use the CTK-CL-006 archived `sources/inventory.tsv` as a planning index. It includes 1,145 symbol, 500 package, 158 hash-table and 626 type-and-class rows. Rebuild the reviewed execution set against the actual ticket-entry revision. Separate CLOS dependencies and unsupported harness forms from incorrect results. Reuse CTK-CL-011 `scripts/04-differential.mjs` and CTK-CL-012 `scripts/01-phases.mjs` for the SBCL comparison pattern. Compare logical names, relations, values and conditions. Hash numbers across different Lisp implementations and iteration order are unsuitable oracle values.

For host inspection, `world.packages().describe()` and `world.package('MEASURES').describe()` should expose current names without interning. The minimal application uses `new Session().evaluate(source)`. For a composed test create independent compiling and loading sessions, using `new Session(new World(new Heap({ stress: true, verify: true })))` for the target. Inspect `file.describe()` without executing its forms. Close both sessions. Keep script sources, inclusion lists and raw observations in the ticket. Register the test suite in its `gate/` folder. Use `npm run gate -- plan test --base <branch-start>`, then `npm run gate -- test --base <branch-start>` and the coordinated two-host checkpoint. Record the measured revision, pass and failure counts, exact diagnostics and reclassification reasons.

## Activation against df8f90a

CL-014A closed with 391 Lisp tests per mode on each native host. There are 5,756 distinct matching registrations among 21,829 in the pinned upstream inventory. [The previous ledger](../../CTK-CL-014A--common-lisp-arrays-and-sequences/sources/30-results.tsv) includes helper-dependent runs. Use those names in the union even when a new chapter supplies a more direct witness for the same name.

The first [reference probe](../scripts/01-reference.mjs) ran before implementation in [Gate](../sources/b14-probe.txt). SBCL produced twelve checked multiple-value packets. The [recorded response](../sources/identity-reference.txt) is a compact baseline. It fixes the following observable distinctions for the tests.

| Expression or action | Observation in the reference | What can go wrong |
|---|---|---|
| Call the opening program from CL-USER, then from MEASURES | `(NIL T T NIL)` then `(NIL T T T)` | Capturing the package at function definition time changes the last result. Treating a NIL entry as missing changes the first two. |
| Rename a package, observe nickname and home, delete it | `(T T T T NIL NIL NIL)` | Lookup by a stale name can lose the original handle or preserve a home after deletion. |
| Find NIL in CL-USER | `(T :INHERITED)` for NULL of the symbol and its status | Testing the symbol alone cannot tell absence from the inherited false value. |
| Use a vector of capacity three and length two as a key and look up a simple vector with one floating element | `(6 EQUALP 2 0.5)` | A capacity-based hash disagrees with vector EQUALP. The last two positions check supplied rehash controls. |
| Remove odd keys during iteration and increment even values | `(5 37 :ABSENT)` | Following a deleted link can skip another entry. |
| Compare two integer intervals twice | `(T T)` then `(NIL T)` | An open integer bound changes the endpoint by one. |
| Compare an array of bits with a general array and then a wildcard | `(NIL T)` then `(T T)` | General storage and an unconstrained storage type are distinct. |
| Call SATISFIES on 7 and 8 | `(T NIL)` | A nominal ancestry walk cannot run a predicate. |
| Compare shared and separately constructed equal lists | `(T T)` | A global visited set without completed hashes treats sharing as a cycle. |

SBCL evaluation checks the language examples. It cannot verify that this compiler restores a caller's binding between files or that its collector finds a single uninterned key. Add the following system-level checks in the toolkit. Compile the example with one Session, close it and load the CompiledFile into a fresh world with stress collection and verification enabled. Check the target's current package after loading, invoke the same exported function twice, and require the packets above. Separately introduce a package, define a type in it and use that type to dispatch on a key retrieved from an EQUALP table. This combination crosses all three implementations.

### Lifetime and installation

A `World` contains the durable identity graph. A `Machine` runs a particular call stack. A `Session` adds macroexpansion and compilation. The flow of control for the new work is as follows.

```text
file or interaction
   |
Session.read -> Reader.bindings -> Machine.value(*PACKAGE*, *READTABLE*)
   |                                      |
Session.process -> MacroRuntime          current dynamic binding or global cell
   |                |                     |
   |                +-> EVAL-WHEN         v
   +-> UnitBuilder                   World / LispPackage
   +-> Machine.drive  -------------> World.types
             |                           |  ^
             +-> primitive table         |  | DEFTYPE and SATISFIES
             |      |                    +--+ Machine.call
             |      v
             |   gethash -> hash and equality -> logical array and number operations
             v
          Heap.roots -> tagged record -> bucket vector -> entry -> key and value
```

- `world.ts` now owns `SymbolIndex`. Each package entry calls `LispSymbol.acquire`. Removing a package entry calls `release`. The last release registers host metadata on the symbol through `Heap.attach`. Reachable uninterned words trace their definitions. Unreachable ones retire from the registry. A derived type expander belongs in the same lazily allocated definition cells. The method `LispSymbol.definition` already handles ownership transitions for every cell. A second permanent map of expander words would retain dropped definitions.
- `types.ts::Types.of` uses the first word of a traced record as its nominal classifier when that word is a symbol. Keep package, readtable and hash-table handles as nominal records. A hash-table payload fits the existing record and vector layouts. Readtables and packages have host-side methods, so associate their handles with those objects and retire unreachable associations through the collector. The simplest proposal to encode a service as a string cannot distinguish two successive owners of the same name.
- `Machine.drive` registers the machine's root provider for the duration of execution. File processing also reads and allocates **between** invocations. While `withBinding` is active outside the driver, retain the current values in those dynamic entries through a provider. Capturing their initial values does not cover SETQ made during the file. Validate with a copied readtable, a forced collection between forms and normal and exceptional returns. Interactive changes persist. File bindings restore their previous values. The reader's explicit `using(table)` override still takes precedence for a host-selected syntax.
- `Session.process` already handles EVAL-WHEN and stores Core in a UnitBuilder. `CompiledFile.instantiate` relocates one unit immediately before visiting it. Use that order to execute the DEFPACKAGE unit before trying to resolve a symbol in that package. A loader that resolves every symbol eagerly will fail this example. Tables themselves are created by executable code. A reference to a live bucket object is not portable literal data.
- `MacroRuntime.macro` supplies ordinary expansion syntax and a place context. Use it for the package and table iterators. Capture an iterator in a fresh lexical variable. A local macro names a call on that variable. In a function that can allocate, keep mutable captures in the existing closure or `Machine.binder` representation so the heap traces them. This is the same issue encountered with COMPLEMENT in CL-014A.

### Implementation boundaries and decision points

The first step is to install the operations through the existing definition mechanisms. Procedures which need the caller's stack use the registration supplied by `Machine`. Syntax that needs a lexical context uses `MacroRuntime`. Retain one definition per name. In particular remove the old two-operation INTERN and FIND-SYMBOL loop from `primitives.ts` when the package library installs. Move TYPEP and TYPE-OF registration out of `ConditionClasses` when installing the full type service. That class still owns condition slots. The condition dispatcher and users of COERCE should continue to ask the same type service for membership.

1. **Package operations.** `packages.ts` owns the Lisp operations and package macros. `World` and `LispPackage` keep their existing maps. `Reader.bindings` is already used for the default floating format. Use the same lookup for unqualified symbols. `Output` must supply its machine's binding to `Printer`. Keep the host-only printer usable without a machine. Package selection is independent from token case conversion. Fully qualified names, escaped colons and feature syntax exercise all three concerns.
2. **Hashing and table operations.** Extend `equality.ts`, where CL-014A already centralized EQL and structural comparison. Keep the table code in `hash-tables.ts` and structural hashing alongside its corresponding equality operation. Passing World to an equality operation allows it to check the exact HASH-TABLE classifier. Record slot positions alone are insufficient because conditions and streams are records too. Test equal independently allocated tables with different insertion orders, potentially cyclic values and unequal tests. The current label traversal for compared identities can also handle table values. Check that an unrelated record remains unequal.
3. **Type expansion and proof.** Register user expanders in the symbol's named definition cell. Use the existing destructuring implementation in `pattern.ts`. The type expander sees a temporary lexical environment and returns a specifier. Hold that specifier through all subsequent allocations. For membership and storage upgrading from host helpers, route back to the machine currently executing the request. Avoid capturing one machine forever on World construction. A scoped binding with restoration after a nonlocal exit is sufficient for synchronous execution.
4. **Readtable bindings.** Current host objects implement copying and case selection in `readtable.ts`. Expose the identity of that object through `*READTABLE*`, COPY-READTABLE, READTABLEP and READTABLE-CASE with its writer. Copying to an existing target must preserve the target word. Replacing a table should not merge stale target entries. Lisp functions installed as reader macros take input streams, whose live protocol belongs in CL-014C. Keep host callbacks intact.

The cheapest plausible alternative for the whole feature would be three sets of VM intrinsics with a per-machine name index. That duplicates the symbol lifecycle, makes primitive calls behave differently after loading and splits the semantics used by macro expansion from those used by Lisp. Here the bytecode compiler still emits ordinary calls. Current tests cover file relocation and computed function names, so further specialized instructions would need performance evidence.

### Qualification plan

Use `gate/63-identity.ts` for the combined observations, and separate request definitions for package, hash and type tests. Extend the cumulative archive driver using the verified source text and explicit fixture list from CL-014A. Count observations on the real VM. A matching reference alone establishes an expectation only. Retain an itemized list of missing helper dependencies and compare the combined identity set to the previous ledgers. Exercise the cases rejected by previous tickets, particularly the type of a vector with a fill pointer, even if they add no registration.

Measure a second strategy on real keys. Compare starting with the chosen default capacity against providing the count of standard external symbols as the size hint. Supply the same keys in the same order, verify every hit, update, removal and absence, and collect occupancy and the number of resizes. Run time measurements with `tools/bench/uu.sh` under the timing scheduler. A larger initial allocation trades construction effort for reserved memory. Report an inconclusive result as such if the ranges overlap. Keep bucket numbers, wall times and order of iteration out of correctness assertions.

For integration, run a request with the earlier CL-011 through CL-014A suites and this ticket's probes. Follow it with `checkpoint --base df8f90a` on the configured Gate hosts. During active implementation use `test --base df8f90a` with the current ticket's suites. Record the exact commands, measured tree and verdict in the diary. Tests of one representation in isolation cannot detect a broken dependency between the type expander, package visibility and a table key.

## What the package originals require of the library

The first usable differential run exposed missing operations outside chapter 11. Nine of the eleven outstanding package bodies call operations on sets of symbols or restarts. Two contain RETURN in PROG. Handling these forms in a test helper would bypass the same execution paths users need in their own programs. Move this portion of CL-014D forward.

### Binding and transfer

For a well-formed variable list, leading declarations and tagged statements, use the existing [PROG semantics](https://www.lispworks.com/documentation/HyperSpec/Body/m_prog_.htm). A block named NIL encloses the *initializers* as well as the statements. LET evaluates initializers in the outside environment while LET* exposes each new binding to later initializers. Extract declarations before constructing the TAGBODY so a SPECIAL declaration affects the binding introduced by LET. A fall-through returns NIL. A RETURN transfers the complete result packet.

```text
expand(PROG or PROG*, bindings, statements):
    declarations, remainder = splitBody(statements, allowDocString = false)
    bind = LET for PROG, otherwise LET*
    return BLOCK(NIL, bind(bindings, declarations..., TAGBODY(remainder...)))
```

Add this rule in `world/expand.ts` beside DOLIST. A bytecode operation could combine these instructions. It would repeat the scope checks already present in the resolver and add no new semantics.

### A shared selection operation

Use proper finite lists, association lists of pairs or NIL, Lisp function designators and the ordinary sequence keyword rules. The leftmost occurrence of a keyword supplies its value. Keep the existing default EQL and the existing rejection of TEST supplied together with TEST-NOT. [MEMBER](https://www.lispworks.com/documentation/HyperSpec/Body/f_mem_m.htm) projects each element and returns the original tail. [ASSOC](https://www.lispworks.com/documentation/HyperSpec/Body/f_assocc.htm) and [RASSOC](https://www.lispworks.com/documentation/HyperSpec/Body/f_rassoc.htm) skip NIL entries. They project the car or cdr respectively and return the original pair. Only [ADJOIN](https://www.lispworks.com/documentation/HyperSpec/Body/f_adjoin.htm) in this single-item group projects the query item as well. A match returns the original list. Otherwise cons the original item onto that list. Preserve both kinds of identity through allocation and nonlocal transfer.

Move sequence projection and comparison into a shared module consumed by the list and sequence installers. Preserve the low-level `primitives(world)` use without a machine for the default predicate. When a Lisp function is supplied, use the active machine. The simpler alternative of separate comparisons in each primitive had already produced different keyword handling in ADJOIN. The current sequence implementation protects the first projected key when the second may allocate. Reuse that protection.

For [SUBSETP](https://www.lispworks.com/documentation/HyperSpec/Body/f_subset.htm), [INTERSECTION](https://www.lispworks.com/documentation/HyperSpec/Body/f_isec_.htm), [UNION](https://www.lispworks.com/documentation/HyperSpec/Body/f_unionc.htm), [SET-DIFFERENCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_set_di.htm) and [SET-EXCLUSIVE-OR](https://www.lispworks.com/documentation/HyperSpec/Body/f_set_ex.htm), compare pairs with the first list's projected element first. An asymmetric test such as < exposes any reversal. A hash table cannot implement that general test. A nested scan suffices and can stop at the first match for each left element except where right-side matches must also be tracked. For exclusive-or record the indices of all matching right elements in the same traversal. The N variants permit mutation. Reuse this implementation because none of the specified results requires destructive sharing.

```text
                    query projects?    returned object
member                    no           original tail
assoc / rassoc            no           original pair
adjoin                    yes          original or extended list
subsetp                   yes          boolean
difference / union        yes          left misses / left misses + right
intersection              yes          left hits
exclusive-or              yes          misses from both sides
```

First compare small Lisp probes on SBCL. Then run the same calls against both VM loading paths with collection on allocation. In sets with unspecified output order compare sorted copies of numeric results. Check identity with EQ separately, including shared list tails. Run the original package forms without altering their bodies.

The first SBCL probe sorted a union directly and then reused the input lists. With (2 4 6) and (1 4) the next INTERSECTION returned (6 4 2). The sorted list had shared storage with an input. With COPY-LIST before destructive sorting the intersection was (4) as intended. The independent test for the directional exclusive-or of (2 6) and (1 4) under < gave (1 6) after sorting. The parallel and sequential initializers returned 5 and 7 respectively. This is also an example of using an observed discrepancy to correct the experiment before changing the implementation.

### What a match means here

The archive contains 2,429 registrations in these four chapters. A name check alone cannot prove its environment is available. The TAC-3 tests require the preceding class definitions even when a particular false subtype judgement happens to match. Leave the entire family in the CLOS ledger until the classes can be installed. Eight of those seventeen names would otherwise earn credit accidentally.

A failed reference is independent of a VM result. The registration program now reports the upstream expected values with the exception text in review mode. Only identities explicitly examined in the ticket may use that route, and they remain outside the SBCL intersection. Test exposed properties in the symbol checker with both a fresh indicator and two standard-package indicators to show the checker can fail. This control guards every name tested through that helper.

## As built and checked

Run the examples with `Session.evaluate` or the REPL. For the file example compile all its top-level forms in one source session, close the source session and call `target.load(unit)` in a fresh session. The implementation uses the following concrete API surfaces in `apps/common-lisp/src/world`.

| API | Ownership and result |
|---|---|
| `World.packageWord(p)` and `World.packageObject(x)` | The world retains the handle of a live package. Unregistering a package drops its names. Any surviving Lisp reference still denotes a package object. |
| `LispPackage.useAll`, `importAll`, `exportAll` | Batch checks use the same present and inherited graph as the reader. A conflict callback chooses the identity to shadow after a continuable package error. |
| `Machine.withBinding`, `Reader.bindings`, `Printer.bindings` | Supply the value of the specific special variable requested. The reader can query the package, readtable and floating format independently. File processing binds package and readtable across successive machine entries. |
| `Readtables.current` and `replace` in `readtables.ts` | Readtable handles have world-local associations. Copying into a specified destination preserves that destination's identity. |
| `installTables` and `tableStats` in `hash-tables.ts` | A heap record refers to a bucket vector. Chain nodes retain key, value, successor and hash. Statistics count occupied buckets and maximum chain length outside timed observation. |
| `hashCode`, `equivalent`, `tableTest` | The test selected when constructing the table governs both hashing and final comparison. A collision can increase search cost. Exact comparison decides the hit. |
| `world.types.expanded`, `matches`, `subtype` | Run user-defined type expanders inside a temporary root scope. Normalize the result and use either object membership or a proof of containment. |
| `type-proof.ts` and `type-ranges.ts` | The proof returns yes, no or unknown. The numeric representation keeps disjoint bands and exact endpoints. A proof does not execute user SATISFIES code. |
| `Syntax.iterator` | The package and table macros both expand a local function-like macro over a fresh lexical cursor. The cursor is a traced Lisp value. |

Package traversal captures a finite snapshot of accessible identities. Registered user packages remain mutable. The Lisp namespace-changing operations check reserved packages. CTK has no general package-lock extension. Existing host code can deliberately replace function definitions, including definitions used to test optimized calls. A reader binding that always returns SHORT-FLOAT would now supply that symbol for the readtable too. `test/arithmetic.test.ts` illustrates a name-sensitive lookup with fallback to the actual symbol cell.

### Counters and observations

- `test/packages.test.ts` exercises 96 operation orderings. The hash table model compares 1,444 ordered key and test combinations. A threshold rounded to zero once triggered growth each time the empty table received a key. The current reserve operation handles that case without a resize loop.
- The type matrix covers 14,161 ordered pairs. The 10,404 mandatory decisions were definite. The witness and transitivity checks provide additional invariants. The focused probes retain two SBCL differences. One compares a binary64 value to the exact rational 1/10 at a boundary. The other constructs a condition using a compound type with a user predicate. CTK initializes an undecidable candidate once and tests the real object. SBCL accepted the membership query on the object and rejected the direct compound constructor. See the type diary for the complete forms.
- A set of 21 Lisp observations agrees after both interactive definition and fresh-world loading under collection stress. The focused suite includes 58 tests after adding the decimal-reader regression. The complete application ran 440 tests in each mode on both native architectures. The workbench ran 56 in each mode on x86-64. Checkpoint `r7068` passed all 186 items. Of those, 169 ran in that request and 17 already had evidence.
- The [reference ledger](../reference/01-auditing-symbol-package-hash-and-type-observations.md) describes 1,954 selected cases from 2,429 registrations. Of these, 1,947 match SBCL and seven match the original declared result alone. After removing 51 overlaps the cumulative SBCL comparison covers 7,652 distinct registrations. Of the new chapter checks, 978 concern standard symbol visibility and property indicators. This count measures exercised registrations, not callable library functions.

### Sizing experiment

Gate timing request `r7031` used one timing CPU on uu. The experiment constructs each table, inserts, observes, updates and removes the same 978 keys. EQ and EQL use standard symbol identities. EQUAL and EQUALP use separately allocated string probes. The supplied size equals the number of keys. Warm-up precedes paired forward and reverse runs to reduce order effects. All 32 measured runs produced checksum 1,911,990. The table below gives median elapsed milliseconds for the complete lifecycle, with four observations per cell.

| Test | Default | Sized | Ranges overlap |
|---|---:|---:|---|
| EQ | 11.136 | 10.964 | yes |
| EQL | 12.344 | 12.040 | yes |
| EQUAL | 42.720 | 40.905 | yes |
| EQUALP | 69.576 | 68.719 | yes |

Pre-sizing replaces ten growth operations with one initial allocation. The number of Lisp heap allocations fell from 992 to 982. Maximum chain length remained five. No collection took place during these measurements. The comparison supports a statement about allocations. It provides insufficient evidence of a wall-time advantage. Keep the small default, supply an explicit hint for known populations and measure workload-specific behavior before changing the growth algorithm.

The [full replay](../scripts/05-replay.sh), [raw timing observations](../sources/03-hash-lifecycle.csv) and [phase-by-phase diary](../log/01-implementation-diary.md) are part of the same ticket. Re-run the cumulative request before changing the shared observer. The reference runner preserves the difference between a missing comparison and a measured disagreement.

## Later

- CTK-CL-014C supplies stream and pathname classifiers, extends structural pathname equality and connects Lisp reader callbacks to streams.
- CTK-CL-014D supplies source-library control forms and bootstrap sequencing.
- CTK-CL-015 supplies class metaobjects, inheritance and dispatch.
- CTK-CL-017 owns persistent systems and external compiled-file dependencies.
