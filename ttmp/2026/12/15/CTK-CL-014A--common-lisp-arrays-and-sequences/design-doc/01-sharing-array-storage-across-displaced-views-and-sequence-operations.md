---
Title: Sharing array storage across displaced views and sequence operations
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/common-lisp/src/world/callbacks.ts
      Note: Calls to Lisp under dynamic bindings.
    - Path: apps/common-lisp/src/world/heap.ts
      Note: Precise traced records and leaf layout checks.
    - Path: apps/common-lisp/src/world/place-primitives.ts
      Note: Current ordinary setter definitions.
    - Path: apps/common-lisp/src/world/places.ts
      Note: Five-value expansion protocol.
    - Path: apps/common-lisp/src/world/primitives.ts
      Note: Existing vector, list, equality and sequence consumers.
    - Path: apps/common-lisp/src/world/reader.ts
      Note: Vector construction and circular references.
    - Path: apps/common-lisp/src/world/strings.ts
      Note: Character access and scalar indexing.
    - Path: apps/common-lisp/src/world/unit.ts
      Note: Literal graph requiring array support.
    - Path: repo://apps/common-lisp/src/world/array-text.ts
      Note: Character view shared by output, name lookup and parsing.
    - Path: repo://apps/common-lisp/src/world/arrays.ts
      Note: Direct leaves, array descriptors, tuple retention and growth.
    - Path: repo://apps/common-lisp/src/world/bit-arrays.ts
      Note: Shared logical operators over bit-array shapes.
    - Path: repo://apps/common-lisp/src/world/equality.ts
      Note: Cycle-aware comparison over active contents.
    - Path: repo://apps/common-lisp/src/world/printer.ts
      Note: Iterative output over active logical elements.
    - Path: repo://apps/common-lisp/src/world/sequences.ts
      Note: List and vector access, result construction, stable ordering and callback lifetimes.
    - Path: repo://apps/common-lisp/src/world/types.ts
      Note: One element upgrader for type tests and constructors.
    - Path: repo://apps/common-lisp/test/array-integration.test.ts
      Note: Ranked literals, hidden cycles, full bit truth tables and character views.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/01-reference.mjs
      Note: Compare sixteen reference packets with evaluation and fresh compiled files.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/05-replay.sh
      Note: Replay the complete evidence chain including the pinned archive.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/array-reference.txt
      Note: Reference packets before implementation.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/array-timings.csv
      Note: Measured growth and displacement regimes on uu.
ExternalSources:
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ar.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_adjust.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_ar_dis.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_fill_p.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_vec_ps.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_upgr_1.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_replac.htm
    - https://www.lispworks.com/documentation/HyperSpec/Body/f_map_in.htm
Summary: Design ranked and adjustable arrays, shared storage, fill pointers, generalized assignment and sequence callbacks in the live Lisp world.
LastUpdated: 2026-12-15T13:00:00-05:00
WhatFor: Design ranked and adjustable arrays, shared storage, fill pointers, generalized assignment and sequence callbacks in the live Lisp world.
WhenToUse: Read before implementing CTK-CL-014A or revising its contracts.
---

# Sharing array storage across displaced views and sequence operations

## Two index spaces on one vector

A vector is a one-dimensional array. It can have a fill pointer, an integer counting the active prefix used by sequence operations. Its dimension still describes every addressable slot. A displaced array shares another array's storage starting at a specified offset. The following acceptance example combines the two features.

```lisp
(let* ((base (make-array 6 :initial-contents '(10 20 30 40 50 60)
                           :adjustable t))
       (v (make-array 4 :displaced-to base
                        :displaced-index-offset 1 :fill-pointer 2)))
  (setf (aref v 3) 90)
  (values (length v) (array-total-size v)
          (elt v 1) (aref base 4) (vector-push 70 v) (length v)))
```

The expected packet, an ordered list of Lisp results, is `2, 4, 30, 90, 2, 3`. The assignment changes slot four of BASE even though V has only two active elements. `ELT` reads within the active prefix. `VECTOR-PUSH` writes into the first inactive slot and returns its former fill pointer. The same storage is visible through the two variables.

```text
BASE indices          0    1    2    3    4    5
initial values       10   20   30   40   50   60
V indices                  0    1    2    3
active before push        [20   30]
after both writes    10   20   30   70   90   60
active after push         [20   30   70]
```

The [fill pointer](https://www.lispworks.com/documentation/HyperSpec/Body/f_fill_p.htm), [AREF](https://www.lispworks.com/documentation/HyperSpec/Body/f_aref.htm) and [VECTOR-PUSH](https://www.lispworks.com/documentation/HyperSpec/Body/f_vec_ps.htm) contracts determine the two bounds. The implementation should make choosing the bound explicit at each operation. A general property called `length` inside a storage class is insufficient.

### Supported objects and operations

The proposal covers arrays of any supported rank, including rank zero, zero-length axes, adjustable arrays, chained displacements and fill pointers on vectors. Rank is the number of dimensions. A rank-zero array holds one value, while any dimension of zero gives a total size of zero. Include arbitrary Lisp objects, character and bit storage, and expressed element types upgraded to those storage classes. Include proper finite lists and vectors as sequences. Operate on Unicode scalar positions in strings. Keep the runtime's existing character classification choices.

Use valid dimensions within published implementation limits, construction arguments conforming to their specified element type, and adjustments that leave existing views within bounds. Accept array references to themselves through their contents. A displacement chain must ultimately reach allocated storage. Use the current condition protocol for failed checks. Runtime resources such as live closures encountered inside a graph still require an explicitly supported externalization protocol for file compilation.

## Current program path and its limitations

The original survey used `apps/common-lisp/src/world/` at `ca43b40`. The final two sections update the contract at activation and record the implemented files and evidence. A `Word` is a tagged bigint. A heap word can name a movable object by a stable handle. The collector follows the fields of reachable objects according to `heap.ts`. The host must register any other live handles across an allocation. A `World` owns that heap and its Lisp symbol identities. `Session.evaluate` reads and resolves a form into Core, the analyzed Lisp expression representation. It compiles Core to bytecode, which `Machine` executes using Lisp functions and registered host procedures.

```text
(setf (aref a (incf i) j) value)
    expansion in places.ts
    bind array and subscript temporaries once, then bind value
    call the canonical function (SETF AREF) with value first
    registration in arrays.ts::installAccessors
    shared indexing and element checks
    Heap.set on the selected storage word
```

A *place* is a Lisp expression with a way to read and store. CTK-CL-012 supplies expansion into temporary variables, value forms, store variables, a writer and a reader. It already determines evaluation order. The baseline ordinary setter registration expects only `[value,x,index]`, and `primitives.ts` registers `AREF` with two arguments. Even a correct macro expansion cannot implement the two-dimensional call above with those registrations.

| Inspect this implementation | Current invariant and migration |
|---|---|
| `heap.ts`, `allocate`, `makeString`, `checkField` | Simple vectors trace every field. Strings and bit vectors store validated immediate words. Preserve those layouts. |
| `primitives.ts`, `vector`, `rebuild`, `elements`, `equal` | A kind check currently identifies all arrays. Change consumers to consult logical metadata, including equality and sequence reconstruction. |
| `place-primitives.ts` and `strings.ts` | Readers and writers check flat vector kinds independently. Give corresponding operations the same bounds, specialization and addressing logic. |
| `keywords.ts`, `parseKeywords` | Reuse leftmost argument semantics and `:allow-other-keys`. Distinguish absent options from supplied NIL using map membership. |
| `callbacks.ts`, `machine.ts` | `machine.call` invokes a Lisp function in the active dynamic environment. Collection and control transfers can happen during that call. |
| `reader.ts`, `printer.ts`, `unit.ts` | Readable syntax, cycle labels and compiled-file reconstruction know direct vector layouts. Add logical array handling deliberately. |

## One logical protocol with two physical layouts

Keep a simple one-dimensional object in the existing direct layout. It already carries a length and an element category, requires no indirection, and is also used internally for storage by the VM. Use a traced `array` heap object as the descriptor for other shapes or capabilities. Store the immediate target, specialization, capabilities, offset, optional fill pointer and inline dimensions as tagged words. The final section records why this uses a distinct heap kind. Return detached dimensions from queries.

An undisplaced descriptor owns its private simple storage and reports NIL and zero from `ARRAY-DISPLACEMENT`. A displaced descriptor reports the immediate logical target and its relative offset. In the example V reports BASE and 1. Public APIs must never return BASE's private vector as its displacement target. The descriptor positions have names in `arrays.ts`. Avoid a permanent map from every handle to its contents. That map would either root dead arrays or lose references during collection. A separate copy for each displaced array would make the example's shared writes impossible. A cached ultimate storage handle also fails. If BASE is adjusted and gets new storage, V still denotes the same BASE with a new location. Preserve the immediate target for [ARRAY-DISPLACEMENT](https://www.lispworks.com/documentation/HyperSpec/Body/f_ar_dis.htm) and resolve the chain on access.

Here is an internal signature sketch for `arrays.ts` and `sequences.ts`. The metadata result is detached and contains an optional borrowed target handle. A caller wishing to keep that target across adjustment must retain it. Strings used as designators by packages and streams should go through the shared text operation.

```ts
type Element = 'T' | 'CHARACTER' | 'BIT' | 'NIL'
type ArrayInfo = {
  dimensions: readonly number[], totalSize: number, element: Element,
  simple: boolean, adjustable: boolean, fillPointer?: number,
  displacedTo?: Word, offset: number
}
function arrayInfo(h: Heap, x: Word): ArrayInfo | undefined
function rowMajorRef(h: Heap, x: Word, index: number): Word
function rowMajorSet(h: Heap, x: Word, index: number, value: Word): Word
function text(h: Heap, x: Word): string
```

A simple array in this design has no displacement, no fill pointer and no adjustability. Being simple is a property of the logical array. A rank-two simple bit array is eligible for `SBIT` even though it needs a descriptor. `SVREF` requires a simple vector of general objects and `SCHAR` requires a simple string. A bit vector, a string and a general vector are [distinct specializations](https://www.lispworks.com/documentation/HyperSpec/Body/t_smp_ar.htm).

### Shape, limits and specialization

For [MAKE-ARRAY](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ar.htm), normalize an integer argument to a single dimension. A proper list supplies all dimensions. Multiply dimensions as bigints before conversion to safe host indices. Check each individual dimension even if another axis has size zero. The empty product is one. Recognize `:initial-element`, nested `:initial-contents`, displacement, adjustability, specialization and fill pointer. Validate nested sequence lengths against the dimensions at each depth. In rank zero the initial contents are the single item. Repeated initial elements must share the same Lisp identity.

Use [array upgrading](https://www.lispworks.com/documentation/HyperSpec/Body/15_aba.htm) once for allocation, `UPGRADED-ARRAY-ELEMENT-TYPE` and later type discrimination. A requested subtype can use a physically wider representation. Start with T storage for unrestricted values, CHARACTER for character specializations and BIT for binary integers. An alias such as `(unsigned-byte 1)` must reach the same decision as BIT. Distinguish an expressed type's initialization requirement from the actual type used for subsequent writes. Implement the relation with CTK-CL-013's type service and let CTK-CL-014B extend its reasoning. Use the same service for the empty type. Keep one representation per actual category until evidence warrants another. Packing bits into byte words changes the collector and access protocol and is unnecessary for initial semantics.

Derive limits from representable index ranges, the actual heap allocation model and any stricter applicable string limits. Publish stable, exclusive Lisp constants. Check [rank](https://www.lispworks.com/documentation/HyperSpec/Body/v_ar_ran.htm), [dimension](https://www.lispworks.com/documentation/HyperSpec/Body/v_ar_dim.htm) and [total size](https://www.lispworks.com/documentation/HyperSpec/Body/v_ar_tot.htm) against their standard minima of 8, 1,024 and 1,024 respectively. A particular heap budget can still prevent a valid size from being allocated. Generalize `Heap.makeString`'s direct fill mechanism to all leaf kinds so a temporary host array cannot consume the requested capacity before the heap checks it. Root the fill word through a collection, including a non-immediate general element. Initialize spare slots with storage-valid words. All general elements remain traced, including inactive slots accessible by `AREF`.

### Computing and resolving an address

Row-major order makes the final subscript vary fastest. To find element `(1,2)` in a `(2,3)` array, the successive index values are 1 and 5. Validating only the final index would accept invalid coordinates such as `(0,3)`. The [row-major index function](https://www.lispworks.com/documentation/HyperSpec/Body/f_ar_row.htm) uses the same calculation as `AREF`.

```text
rowIndex(dimensions, subscripts):
    require one subscript per dimension
    i = 0
    for each (d, s) in corresponding order:
        require 0 <= s < d
        i = i*d + s
    return i

locate(array, index):
    check index against array total size
    while array is displaced:
        index += array.offset
        array = array.immediateTarget
    return (array.privateStorage or array.directWord, index)
```

Check compatible actual element types, valid offset plus total size and acyclic target chains at construction and retargeting. Use the heap's final bounds and element checks on access. Never retain a raw arena offset across allocation. An adjustable target may change in a callback, so resolve an address immediately before use. `ELT` first applies sequence bounds, then uses the same locator. The fill pointer can be zero, so only absence means the full dimension is active.

### Adjustment, growth and relocation

For [ADJUST-ARRAY](https://www.lispworks.com/documentation/HyperSpec/Body/f_adjust.htm) retain the rank and actual element type. Prepare the replacement shape and data under a root scope. Update the existing descriptor for an adjustable object. Return a new object for a nonadjustable input. In the latter case the original object stays unchanged. A supplied non-NIL displacement retargets the array. Absent or NIL displacement requests ordinary storage, including when detaching a previous view. Default its retained contents from the old logical array. Fresh `:initial-contents` replaces the full contents. Preserve the previous fill pointer for NIL and use the new dimension for T.

To copy retained contents, iterate tuples whose coordinates fit both shapes. In a change from `(2 3)` to `(2 2)` the surviving old row-major indices are 0, 1, 3 and 4. Copying the first four flat words would instead keep 0, 1, 2 and 3. This paper comparison identifies two incorrect destination values for distinct elements. Include it as a regression. Initialize only the new region when an initial element is supplied.

`VECTOR-PUSH` writes at the old fill pointer if there is room and otherwise returns NIL. `VECTOR-POP` decrements it and returns the former last active element without destroying that slot. `VECTOR-PUSH-EXTEND` can request growth on a full adjustable vector. Honor the supplied minimum extension. For default growth compare extending by one with geometric growth. Doubling an existing positive capacity bounds total copied elements below twice the final capacity across successive pushes. Start an empty vector with space for the first element. Keep this policy separate from observable element and fill-pointer rules.

## Sequence operations and Lisp callbacks

Build sequence traversal on a logical vector index or a proper-list cursor. Existing `spine` and `unpack` distinguish cells and their values. Keep list traversal linear by walking tails once. Repeated `NTH` for an entire list makes work quadratic. For access from the end retain a vector of cells or values under a heap root, according to whether the operation writes. Standard bounds are half-open, starting at `start` and ending before `end`.

| Operations | Implementation obligation |
|---|---|
| `LENGTH`, `ELT`, `SUBSEQ`, `COPY-SEQ`, `REVERSE` | Honor active length. Preserve specialization where required. A fresh subsequence owns independent storage. |
| `REPLACE`, `SETF SUBSEQ`, `FILL`, `NREVERSE` | Reuse destination traversal. Snapshot an overlapping source before copying. Return the correct value for each writer. |
| `MAP`, `MAP-INTO`, `REDUCE`, `EVERY`, `SOME` | Preserve evaluation order, primary-value conventions, termination at the shortest sequence and early returns. |
| `FIND`, `POSITION`, `COUNT`, `SEARCH`, `MISMATCH` and predicate variants | Reuse bounds, direction, test and key selection. Keep returned positions relative to the original sequence. |
| Removal, substitution, duplicate removal, sorting and merging | Distinguish copying and destructive operations, direction and count. Preserve equal-key order for stable sort. |
| Bitwise array operators | Require compatible shapes, iterate every element of the logical shape, ignoring any fill pointer, in row-major order and implement fresh, first-input and explicit destinations. |

Keep one result constructor for `MAKE-SEQUENCE`, `CONCATENATE`, `MAP` and `MERGE`. Resolve the requested sequence type using the same type service as allocation. For `(map 'string #'char-upcase "ab")` allocate a fresh character vector of the shortest input length, then store each primary callback result. A NIL result type for [MAP](https://www.lispworks.com/documentation/HyperSpec/Body/f_map.htm) still evaluates the calls and discards the results. Enforce any fixed length in the requested type.

A safe initial [REPLACE](https://www.lispworks.com/documentation/HyperSpec/Body/f_replac.htm) copies the shorter selected range through a rooted temporary. Copying `[a,b,c]` forward onto positions one through three of `[a,b,c,d]` would propagate A into all slots. A snapshot yields `[a,a,b,c]`. It also handles overlapping views sharing a base. Route `(setf (subseq ...) source)` through the same copy operation and return SOURCE. Keep SETF temporaries in the expander. Change `SETF:AREF`, `SETF:BIT` and `SETF:SBIT` to accept the value, array and a variable number of indices including zero.

[MAP-INTO](https://www.lispworks.com/documentation/HyperSpec/Body/f_map_in.htm) uses the destination's full dimension even when its active prefix is shorter. Input sequences use active lengths. Preserve this asymmetry and invoke callbacks in the same machine.

```text
limit = minimum(destination capacity, all input active lengths)
for each index in [0, limit):
    gather the next input items
    packet = machine.call(function, items)
    value = first result or NIL
    write destination[index] = value
if destination has fill pointer: set it to limit
return destination
```

The primitive's arguments stay rooted until publication. Root partial results, transient cursors and callback values that outlive another allocation. A nonlocal exit from a callback must return to the VM unwinder through `machine.call`. Do not start a nested Session. For [REDUCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_reduce.htm) cover empty input without an initial value, direction and key order. For [sorting](https://www.lispworks.com/documentation/HyperSpec/Body/f_sort_.htm), use an explicit merge operation if host comparator behavior cannot express Lisp predicate calls correctly.

## Implementation sequence and evidence

1. Re-read the completed CTK-CL-013 record API and CTK-CL-014 integer conversions. Add shape and storage helpers, allocation checks, metadata accessors and the rank-zero case. Test the example with collection before every allocation.
2. Replace flat vector predicates in `primitives.ts` and shared string access in `strings.ts`, `place-primitives.ts` and `callbacks.ts`. Migrate `CHAR` and `SCHAR` as array accessors and string comparisons as sequence operations. Audit raw `heap.text` usage in symbol designators, compiler documentation and package lookups. Keep internal VM buffers private. Join equality and CTK-CL-014B hashing on the same active-element and shape decisions.
3. Add adjustment, displacement chains, fill-pointer growth and alias tests. Extend `reader.ts` and `printer.ts` for ranked `#nA` syntax. Keep printed elements and circular references coherent. Compile and load a quoted `#2A((1 2) (3 4))` in addition to the opening form. Only the quoted example tests a pre-existing ranked literal. Extend `unit.ts` with explicit array data and graph references, allocate shells before contents, and link any displacement target by slot. Preserve aliases and independent loads. Avoid serializing arbitrary private records.
4. Migrate sequence operations by family. Exercise `(setf (aref a (incf i) j) ...)` with a trace proving single evaluation, cross-view mutation, `MAP-INTO` into an empty active prefix, a callback transferring out of a block and retained inactive references under collection. Share results with CTK-CL-014C so string streams retain a logical word and index.
5. Extend `apps/common-lisp/test/{heap,places,callbacks,unit,world-strings}.test.ts` and add array and sequence suites. Compare randomly generated finite shapes against an independent tuple-index model, recording the seed and failing inputs. Check language behavior against SBCL using CTK-CL-012 `scripts/01-phases.mjs` as the comparison pattern. Compare result packets and final contents. Do not compare unspecified uninitialized values or demand an identical extension size.
6. The archived CTK-CL-006 `sources/inventory.tsv` has 1,356 array and 3,287 sequence entries. Rebuild a reviewed inclusion ledger from pinned sources. Classify blocked helpers, mismatches and implementation choices separately. Preserve the existing string, place and compiled-file regressions. Register the new corpus under this ticket's `gate/` and save scripts and observations in `scripts/` and `sources/`.

Start with `npm run gate -- plan test --base <branch-start>`. Submit tests through `npm run gate -- test --base <branch-start>` and the coordinated checkpoint on x64 and AArch64. For the opening example, compare `Session.evaluate` with `Session.compile` in one world and `Session.load` in another. Inspect `file.describe()` before loading and `session.describe().heap` after use. Close sessions after converting borrowed results into observations. Repeat in a session constructed with `new World(new Heap({ stress: true, verify: true }))` to test lifetimes.

## Binding decisions after CTK-CL-014

The implementation baseline is `7964fd9`. The original sketch used a nominal record. Read `types.ts::Types.of`, `unit.ts` and `heap.ts::layouts` together. A record identifies a Lisp class by a symbol in slot zero. Literal externalization rejects arbitrary records for good reason. Adding a distinct `array` entry to the heap's existing kind table lets the collector trace every slot, lets types recognize an array without a global registry, and lets the unit loader handle the one new kind explicitly. Heap tags already put most kinds under the same low bits. A new kind needs no additional tag bits.

### Public behavior and private representation

For this increment, use the type names and constructors understood by `Types.matches` plus the documented array type forms. `Types.arrayElement(spec)` is the single decision used at construction, type discrimination and sequence result selection. BIT, binary integer intervals, `(mod 2)` and `(unsigned-byte 1)` share storage. Character types share the runtime's scalar representation. Preserve NIL separately as the empty element type. An array of that type can have a shape but has no readable elements. It satisfies neither STRINGP nor BIT-VECTOR-P in the selected representation. An element wildcard in a type test matches every specialization, whereas an explicit T requests general storage. An integer shape in an ARRAY type is a rank. A dimension list compares each axis, including individual wildcards. A VECTOR type's length argument denotes capacity.

Use an exclusive rank limit of 256, reusing the existing reader nesting budget that bounds nested initial contents. The reader also counts enclosing forms, so a deep object can still exceed that budget in context. Use exclusive dimension and total-size limits of `0x1ffffffe`. The largest length already accepted by `Heap.makeString` is `0x1ffffffd`. Its header and alignment fit into the existing unsigned 32-bit byte domain at eight bytes per word. Generalizing that bound gives every element class the same range. Empty shapes still check every axis. Heap budgets apply separately.

```text
direct kind vector, bit-vector or string
    [handle | element 0 | ... | element C-1]
kind array, rank R fixed during adjustment
    [handle | target | element code | flags | offset | fill or NIL | d0 ... dR-1]
                  |
                  +--> immediate logical array if displaced
                  +--> private direct storage if owned and populated
```

Use inline tagged dimensions. A second vector for shape would require a second allocation and another lifetime to manage. Internal VM vectors retain their direct storage semantics. Resolve a displacement against the current target when reading or writing. A Lisp call can adjust an array and replace its backing store. Only the logical owner is stable across the call.

### Module contracts

```ts
// arrays.ts, with Word and Heap from heap.ts
function makeArray(w: World, dimensions: readonly number[], element: Element,
                   options?: { initialElement?: Word }): Word
function setFillPointer(h: Heap, x: Word, length: number): void
function arrayConstants(w: World): void
function installArrays(w: World, r: Registration): void

// sequences.ts
function installSequences(w: World, r: Registration): void
function installSequenceCalls(w: World, machine: Machine, r: Registration): void
function coerceSequence(w: World, value: Word, type: Word): Word | undefined

// bounds.ts, equality.ts and array-text.ts
function indexFault(w: World, index: Word, length: number): never
function eql(h: Heap, x: Word, y: Word): boolean
function text(h: Heap, x: Word): string
```

- `arrays.ts` owns the storage operations above, including the metadata query, logical row-major access, array predicates, fill pointer, stack operations, adjustment and their SETF procedures. `VECTOR` remains the variadic constructor in `primitives.ts`. `arrayConstants` binds the limits alongside `floatConstants` during World initialization. An unrecognized heap kind returns `undefined` from `arrayInfo`.
- `sequences.ts` owns ELT, SUBSEQ and their SETF procedures, all other sequence families and the shared result construction for COERCE. An unrelated coercion target returns `undefined` to `coerce.ts` so numeric conversion keeps its existing dispatch. Reuse `list.ts` for proper-list traversal. Separate the procedures that require the active Machine because the bootstrap registry can be constructed without one.
- `equality.ts` supplies EQL to sequence callbacks, the control machine and types. EQUAL compares string and bit-vector contents over active prefixes. EQUALP also compares general arrays, using active lengths for two vectors and identical dimensions at other ranks. TREE-EQUAL treats non-cons objects as EQL leaves. Retain the existing pair-of-identities visited relation for cycles.
- `array-text.ts` supplies text for string designators and names. `strings.ts` performs case mutation on the logical view. Each scalar occupies one array position, even when the host string uses two UTF-16 code units.
- Boolean bit-array operations use physical dimensions and the row-major functions. Compute results before writing across overlapping views. A simple temporary of tagged results provides a common implementation for explicit destinations and reuse of the first input.
- `reader.ts` accepts `#nA` over rectangular nested sequences. At an empty axis the unreadable remaining dimensions are inferred as zero. `printer.ts` traverses visible logical elements to discover repeated identities. The printed form represents visible content. It cannot preserve adjustment, displacement, inactive slots or the invisible trailing dimensions of an empty axis. In contrast, `unit.ts` externalizes the descriptor and storage as separate nodes in its existing reference graph. Loading allocates all shells before linking fields. Keep arbitrary records excluded.

### Reproducible checks before implementation

Gate ran `scripts/01-reference.mjs` through `gate/68-array-contract.ts` on tree `2c9d73b0c4f34f23`. The host probe filled a BigInt64Array with a tagged word and checked identity. The twelve SBCL observations in `sources/array-reference.txt` include the following discriminating cases. They record reference behavior, not toolkit passes.

| Input | Observation | Mistake exposed |
|---|---|---|
| Opening example | `(2 4 30 90 2 3)` | Checking AREF against LENGTH |
| Active length 1 and dimension 3 | TYPEP for size 3 and EQUALP against a one-element vector both true | Using one length everywhere |
| Character vector with active prefix A | CHAR at position 2 returns y, EQUAL against "A" succeeds | Applying the sequence limit to CHAR |
| Displaced view resized without displacement arguments | Independent contents `#(2 3 9)`, target NIL | Keeping the old chain by default |
| `#0A42` and `#3A(() ())` | NIL dimensions with one item, then shape `(2 0 0)` | Flattening away rank |
| Two vectors with different spare capacities | EQUALP true for equal active contents | Comparing capacity for equality |

For final review, keep recorded registration IDs separate from cases actually executed. Take a set difference against the 2,175 distinct registrations established through CTK-CL-014. Count unsupported helpers, skipped requirements, unexpected failures and successful comparisons separately. Rerun the pre-existing differential suites, the app in both check modes on both hosts and the dependent Workbench checkpoint. Measure growth policies on uu with identical contents and published work counts. Attribute the choice to both copy counts and measured time.

### Calling the upstream array fixtures unchanged

The original array fixtures also exercise [DOLIST](https://www.lispworks.com/documentation/HyperSpec/Body/m_dolist.htm). Bring that macro and [DOTIMES](https://www.lispworks.com/documentation/HyperSpec/Body/m_dotime.htm) into this increment. A fixture-local substitute could collect example answers but would neither compile the same body nor exercise lexical transfers through it. Expand both into the existing Lisp control primitives in `expand.ts` using `Syntax.fresh` for private cursor variables and tags. Accept a proper finite list or integer count respectively, declarations followed by tags and statements, and an optional result form. Select fresh bindings for each iteration, a permitted choice which allows a closure to retain its own value.

```text
BLOCK NIL
    LET private state = evaluate input once
        TAGBODY
            next
            IF finished GO done
            LET variable = current item
                declarations
                TAGBODY user tags and statements
            advance private state
            GO next
            done
        LET variable = NIL or count executed
            declarations
            evaluate result form preserving the result packet
```

The additional reference probe on Gate tree `a0416ba6c9710e32` produced `(NIL (C A))` for a body with GO, `(0 3 NIL)` for negative, positive and empty iteration, and `(2 7)` for early RETURN. Compare compilation with evaluation, check dynamic restoration and retain the original helper source for qualification. CTK-CL-014D can reuse these operations when implementing the remaining iteration library.

## Implemented behavior and measurement

The storage code in `arrays.ts` and `heap.ts` landed in `2747378`. `sequences.ts` arrived in `b488e50`. Follow their use through `13e2d1f` into the VM, reader, type service and compiled literal graph. The last storage changes were `a05d2e1` and `3b8ca2c`. The [MERGE](https://www.lispworks.com/documentation/HyperSpec/Body/f_merge.htm) audit in `9751416` protects both projected keys while testing the primary direction and any reverse comparison needed to preserve ties. The final printer change in `62f6587` bounds expansion of empty shapes.

### Trace the opening expression

1. `Reader.read` builds an occurrence tree with spans. `Session.process` expands forms through `Expansion`. The place expander in `places.ts` obtains SETF temporaries and a SETF function name. The [CASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_case_.htm) and [NTH-VALUE](https://www.lispworks.com/documentation/HyperSpec/Body/m_nth_va.htm) expansions added for the reference helpers share this compiler path. CASE binds the selected item once. NTH-VALUE evaluates its index before collecting the value packet.
2. `Machine` installs bootstrap functions and translates the private registration key `SETF:AREF` into the symbol for `(SETF AREF)`. `arrays.ts::installAccessors` dispatches all ranks through the same bounds and specialization checks. `bounds.ts::index` compares a mathematical integer to the limit before converting to a host number.
3. `Heap.filled` protects a repeated general element if collection happens before reservation. `arrayInfo` queries metadata. `rowMajorRef` and `rowMajorSet` take a scalar index and resolve the target chain without allocating shape arrays. `retain` resolves a source once in a callback-free interval, computes distinct old and new row starts, and uses `Heap.copyStorage` on last-axis runs. Its inputs are handles and offsets. Compaction can move the underlying storage safely.
4. `Types.arrayType` returns a normalized shape for TYPEP and the sequence result constructor. Explicit elements go through `Types.arrayElement`. `array-text.ts` exposes `stringLength`, `isString` and `text` for names, parsing, conditions and output. `equality.ts` tracks compared identities and advances a cursor through active elements. `bit-arrays.ts` uses the integer truth table on physical shapes and stages the result if displacement can introduce an overlap. See the [bit operation contracts](https://www.lispworks.com/documentation/HyperSpec/Body/f_bt_and.htm).
5. `sequences.ts::sequence` presents a finite list as a linear collection of cells or a vector as indexed operations over its logical word. A list cursor costs O(n) host references. Unrestricted duplicate removal can take quadratic time. Interrupted destructive traversals need tests of control flow. The observed temporary contents of DELETE-IF on an exit differed from SBCL. Both retained the fill pointer. No transactional semantics are assumed.
6. [Ranked literals](https://www.lispworks.com/documentation/HyperSpec/Body/02_dhl.htm) infer shape down the first branch and share the full initial-contents checker with MAKE-ARRAY. Reading a small graph with repeated rows can expand implicit storage. The reader charges output beyond the source length against its existing per-form padding budget. A zero-axis output can also be very large. The printer measures nested empty branches before construction. `unit.ts` preserves the complete graph of descriptor and backing slots. See `test/unit.test.ts` for a three-view case with a cycle through inactive content.

### Results and reproduction

From the repository root run `bash ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/05-replay.sh` in tmux with the corresponding local Gate links available. The script owns the links it creates, the registered data fetch obtains the archive, and tests run through Gate. `sources/a14-reference-all.txt` records the 21 successful items of request r6999 on tree `ca96db5030a5426a`. The checkpoint r7021 on `5b56c31e3ebff830` passed all 166 items. Both hosts ran 391 Common Lisp tests per mode, with another 56 Workbench tests per mode and both typechecks. See `sources/a14-checkpoint.txt`. The second README example is the sixteenth packet in `sources/array-replay.jsonl`. Gate tree `47aa6cffb7a4689f` exercised the enlarged script. After adding A to the readtable inspection output, r7027 repeated 391 passes per mode per host plus typechecking on `f27cd92db663b67d`. The fixture program uses the original expression text and explicit helper substitutions documented in [the review ledger](../reference/01-reviewing-and-replaying-registered-array-and-sequence-expressions.md).

| Evidence | Observation | Limit |
|---|---|---|
| Opening case, README example and fourteen other probes | All 16 matched SBCL during evaluation and independent file loading under stress | Selected reference semantics |
| Tuple model | 170 transitions, 518 writes, 482 reads | Seed 330, ranks zero through three in the model |
| Sequence bounds | 330 window comparisons and 15 independent packets | Finite list and vector cases |
| Pinned ANSI chapters | 1,031 array matches and 2,648 sequence matches | 98 identities already counted through CL-014 |
| Overall reviewed union | 5,756 of 21,829 distinct registrations | 3,581 additions, including helper-specialized runs |

Three selected registrations still require #P syntax. Of the 961 other registrations outside this comparison, 461 use LOOP directly, 241 lack verified source and one timed out in the SBCL reference. COPY-SEQ.19 passed a separate toolkit-only check and contributes no differential match. Additional checks of the original push errors demand the offending object and the actual absent fill pointer, independent of the broader upstream error handlers.

For the performance experiment use `gate/91-array-timing.ts` with `tools/bench/uu.sh`. See `scripts/03-measure.mjs` and `scripts/04-timing-report.py` and the command lines in Step 4 of the diary. Each configuration has one warm-up and two forward/reverse pairs, matching the earlier numeric measurement. Both runs completed on CPU 15 of uu. Each append batch adds the integers from 0 through 1,023 with their sum checked after timing. Each read batch repeats a full scan 1,024 times. The read column excludes setup. The baseline runs allocate detached shape metadata on access and retain old contents one item at a time. The final runs change both mechanisms together.

| Workload | Baseline median ms | Final median ms | Baseline range ms | Final range ms |
|---|---:|---:|---:|---:|
| Append with unit growth | 492.55 | 33.24 | 483.25–506.22 | 28.15–51.95 |
| Append with geometric growth | 3.82 | 2.39 | 3.12–5.62 | 1.94–3.88 |
| Read adjustable owner | 770.63 | 422.17 | 761.66–872.66 | 408.83–460.30 |
| Read through two displaced views | 2,181.17 | 988.13 | 2,149.74–2,186.98 | 972.17–1,004.12 |

The two growth policies preserve identical checksums but move 523,776 and 1,023 existing elements respectively. Default growth remains geometric. The ranges for geometric append overlap across implementations. They do not establish a reliable improvement for that particular workload. The read ranges separate on this host. Two extra descriptors still impose a substantial cost. Caching a backing handle across callbacks would need a way to invalidate that cache after adjustment.

## Later

- CTK-CL-014B owns full type algebra and structural hash agreement.
- CTK-CL-014C implements stream resources and string-backed I/O using these logical accessors.
- CTK-CL-014D owns higher-level library definitions and iteration macros.
- CTK-CL-017 handles external persistence and compiled artifact validation.
