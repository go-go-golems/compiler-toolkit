---
Title: When a copying collector can leave old bytes alone
Ticket: CTK-JS-049
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/gc.rtq
      Note: Collector and verification order
    - Path: repo://apps/js/src/rtq/gc.ts
      Note: Space layout, visitors and option bindings
    - Path: repo://apps/js/src/rtq/lower.ts
      Note: Initialization of tagged element storage
    - Path: repo://apps/js/test/gc.test.ts
      Note: Direct heap checks and deliberately missed field
    - Path: repo://ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/edges.tsv
      Note: Inclusive instruction counts by caller
    - Path: repo://ttmp/2026/12/12/CTK-JS-047--model-javascript-object-construction-and-lifetime/sources/count.json
      Note: Post-construction workload reference
ExternalSources: []
Summary: "The old semispace can remain untouched after ordinary collections. Stress and verification still need the diagnostic write."
LastUpdated: 2026-12-12T20:49:13.321672643-05:00
WhatFor: "Follow a moving object, distinguish three kinds of fill and apply a local runtime change."
WhenToUse: "Before changing CollectGarbage or interpreting its instruction budget."
---

# When a copying collector can leave old bytes alone

A server rendering a page creates objects while building the response. The JavaScript runtime must preserve every object the program can still reach when it reclaims storage. In compiler-toolkit, or CTK, the garbage collector does this by moving those objects to another region of memory and updating references to them. After the move, it also overwrites the entire old region with the byte `0xF1`. That second step makes certain mistakes visible. It costs the same number of bytes written whether ten objects survived or ten thousand, given the same region size.

The question for a runtime engineer is **which operation makes the old storage available again?** Follow one number through two collections. The answer determines which write can be skipped, which writes are essential, and how to test the change without depending on a benchmark to expose a stale reference.

This guide describes the implementation at `3fc372c` and the proposed CTK-JS-049 change. The measured workload is React server-side rendering (SSR). The proposal skips the overwrite during ordinary execution and retains it when a developer asks for heap checks or deliberately frequent collections. The change belongs to the JavaScript runtime used by compiled programs. It applies regardless of the library, the application or the compiler optimizations selected for the renderer.

## 1. From an allocation to a collection

The **heap** is the part of a program's memory that holds dynamically allocated objects. A compiled JavaScript program addresses objects by offsets into a byte array called **linear memory**. A reference to an object must remain usable after the collector changes its location. The compiler and the runtime share responsibility for that requirement.

CTK translates JavaScript bytecode into its own operations. It also compiles runtime functions written in `rtq`, a typed language for describing the object layouts and operations the generated code needs. Both become functions in Mid, the compiler's shared intermediate representation. An intermediate representation is the data structure a compiler uses to describe operations and control flow before it produces target code. Before optimization, the compiler records live references that must survive a possible collection. These references are called roots. The native build uses a host that implements bulk memory operations.

```text
JavaScript bytecode       runtime/*.rtq
        |                       |
        v                       v
  JS compilation          runtime lowering
        |                       |
        +-------> Mid <---------+
                   |
           record live roots
                   |
          optimize and emit
                   |
         native program + host
```

This distinction matters when reading a profile. A native call to `ctkw_memory_fill` may originate in a JavaScript array allocation, a collector diagnostic or a verifier scratch operation. Only the runtime code at the call site knows why the bytes are being written.

### 1.1 The space used for allocation

A collecting module starts with two heap regions called **semispaces**. The default capacity of each is 4 MiB. The active region contains a consecutive sequence of objects. `HeapTop()` points one byte beyond that sequence. Normally, a request for `size` bytes reserves the range starting at the old top and advances the top. The fast path checks the allocation limit and guards against arithmetic wraparound. If it cannot proceed, `AllocateRawSlow` either arranges a collection or handles the request according to the existing growth policy.

```text
Before collection

active region A
[ object 1 ][ object 2 ][      free      ]
^                       ^                ^
GcSpace              HeapTop         GcSpaceEnd

other region B
[      available as a destination        ]
^                                        ^
GcOther                              GcOtherEnd
```

The terms **from-space** and **to-space** name roles for one collection. In the diagram A is the source and B is the destination. They can exchange roles on the next collection. A growth request can also replace the destination with a larger region.

### 1.2 Which references survive

The collector begins with **roots**, references it must preserve independently of the contents of other moving objects. The root stack holds values saved by compiled code across calls that can trigger collection. A pending exception can also hold a reference. The module starts with a nonmoving set of objects called the **image**. A store of a reference into the image can make a heap object reachable from it.

To find these references efficiently, a write barrier records which 512-byte regions of the image may contain them. Each region is a **card**. The collector visits objects intersecting marked cards and records cards that still refer to moving objects. It also walks the reference fields of newly copied objects. The compiler generates these field visitors from the class declarations.

During a collection, the top advances through the destination as copies arrive. A second position, the scan cursor, starts at the beginning of that region. Each step visits the fields of one copied object and advances by its size. Finding another object to copy extends the top. When the cursor reaches the top there are no unvisited copies left.

```text
root stack ----+
exception -----+---> first copied objects
image cards ---+              |
                              v
                 visit their reference fields
                              |
                  copy newly reached objects
                              |
                  repeat until scan == top
```

An unreachable object needs no visit. If a live reference is missing from the roots or from a field visitor, the collector can leave it pointing at an old address. Such a **stale reference** is the error the diagnostic fill helps expose.

## 2. Trace a number through two collections

A **tagged value** encodes both a value and information about its kind. Here a tagged word occupies eight bytes. A small integer has its low 32 bits clear. An object reference contains the aligned address plus one, so its low two bits are `01`. A heap object's first word normally points to its **map**, which describes its layout. A `HeapNumber` stores a double-precision value in the next eight bytes.

Consider a root pointing to a `HeapNumber` whose payload is `42.5`. The example uses symbolic aligned addresses `a` and `b`. Assume the number is the first object copied and neither region needs to grow.

```text
Before                 After copying, before poison

root = a + 1           root = b + 1
A[a]   = map           A[a]   = b + 3
A[a+8] = 42.5          A[a+8] = 42.5

                       B[b]   = map
                       B[b+8] = 42.5
```

`Evacuate` copies all 16 bytes into B. It writes a **forwarding word** into the header at `a`. This word is the new tagged pointer plus two, or `b + 3`. Its low bits are `11`. If a second root points to the same object, the collector recognizes this word, subtracts two and returns `b + 1`. Both roots continue to refer to the same copy. Overwriting the whole source before that second visit would destroy this information.

Once the scan finishes, `SetGcSpace` and its companion setters install B as the active space and A as the spare. In an ordinary collection the proposed implementation stops writing A at this point. A test can still inspect the payload at `a + 8` through the host's memory view. Compiled JavaScript must follow the updated root.

Now change the **live copy** to `43.5` in a host-side test. A second collection copies it back into A. Under our assumptions the root again holds `a + 1`. The newly copied value is `43.5` even though `42.5` was left in the destination. Copying writes the entire object before traversal reads any of its fields. The scan ends at the new top, so stale bytes beyond that boundary never become additional objects.

This is the reason reclamation works without clearing. The active range and the references into it define the current heap. The bytes left in a retired region have no lifetime guarantee. An allocator must initialize any field that the collector or program can read before exposing a new object. For example, `newObject` in `apps/js/src/rtq/lower.ts` sets a new object's indexed tagged elements to small-integer zero. A subsequent allocation can trigger a collection before the caller supplies the final elements. Removing that zeroing would allow the collector to interpret unrelated bytes as references.

## 3. Why keep poisoning in diagnostics?

**Poisoning**, called zapping in the original collector design, means replacing old bytes with a pattern chosen to expose invalid uses. The decimal byte `241` is hexadecimal `0xF1`. Filling eight bytes produces `0xF1F1F1F1F1F1F1F1`. Its low bits resemble a tagged pointer. Interpreting its low 32 bits as a tagged address leads beyond the runtime's 1 GiB linear memory limit. A stale object reference can still address real memory, but following a poisoned map pointer can trap. Reading the old bytes directly need not trap, and reuse can replace the poison. This is a diagnostic with a limited window of effectiveness.

**Heap verification** checks the structure of the heap explicitly. `VerifyHeap(0)` inspects it before evacuation. `VerifyHeap(1)` checks the relocated graph. These checks depend on knowing where valid objects start. The verifier builds a bitmap, a table of bits marking aligned object starts, in whichever semispace is currently spare. It clears these bits itself. After the move it also checks whether mutable number boxes belonging to individual fields have unexpected aliases.

The verifier and the poison serve different purposes. Consider the existing regression in `apps/js/test/gc.test.ts`. A concatenated string stores references to its first and second parts. The test deliberately removes the second field from the metadata used to generate visitors.

- Evacuation moves the string and its first part. The second reference still points into A.
- The generic field verifier uses the same incomplete metadata. Its traversal also omits the second reference.
- The test must finish the collection so it can inspect the old bytes. It disables the automatic verifier, checks the stale address and poison pattern directly, then calls the verifier explicitly. The string-specific length invariant exposes the corruption.

**Stress collection** schedules collection every N allocations. It can run with verification disabled to isolate stale-reference bugs. The broken-visitor test should select that mode explicitly. Preserving only the verified path would lose the test's independent evidence.

### Three writes with different purposes

| Location | Bytes | Why the write exists |
|---|---|---|
| `CollectGarbage` | Entire former source, `0xF1` | Expose stale references during diagnostics. |
| `VerifyHeap` and `VerifyBoxes` | Bitmap ranges, zero | Start each check with empty membership sets. |
| `newObject` | New tagged elements, zero | Make slots safe to visit before the final stores. |

Only the first row changes. In a verified collection the post-move bitmaps occupy the beginning of A. Poisoning before the verifier would let the verifier overwrite some of the pattern. Poisoning after `PrepareNextSpace` using the current spare-region globals could instead target a newly reserved region. Keep the original source bounds and ordering.

## 4. The evidence behind the change

The CTK-JS-044 profile records Callgrind instruction references, abbreviated Ir. The profiler attributes executed instructions to functions and calls. An **inclusive cost** includes the instructions in the called function and its descendants. For 200 renders, the relevant rows in `CTK-JS-044*/sources/edges.tsv` are as follows.

| Caller and callee | Calls | Inclusive Ir |
|---|---:|---:|
| `AllocateRawSlow` to `CollectGarbage` | 111 | 742,449,090 |
| `CollectGarbage` to `ctkw_memory_fill` | 111 | 465,571,185 |
| `GrowFastElements` to `ctkw_memory_fill` | 85,617 | 77,200,577 |

The second row is included in the first. The third comes from another caller. Adding the first two rows would count the collector fill twice. Charging every call to the host helper to the collector would also include the unrelated initialization work.

The whole run cost 8,443,798,867 Ir. The collector fill accounted for 5.51% of that total. With no region growth, 111 writes of 4 MiB would touch a cumulative 465,567,744 bytes. This calculation shows the scale of the write. It does not establish the number of machine instructions per byte. On the native target the helper checks the destination range and calls `memset`. Its implementation and the processor's memory behavior affect the actual time.

Three subsequent changes reduced the total to 7,930,141,969 Ir in CTK-JS-047. Those measurements used the same workload. The fresh baseline from `3fc372c` in `sources/before.json` reproduced that total exactly. Use it as the denominator for this experiment. The older call counts motivate the experiment. They do not establish that the newer executable made the same number of collections.

## 5. Proposed behavior and design choices

GC stands for garbage collection. The supported domain is compiled JavaScript modules with the runtime's 64-bit tagged representation, a root stack and a valid copying heap. Use the existing GC options, with an omitted or zero interval for ordinary allocation and a positive allocation interval for stress. Probes without a root stack use their existing growing allocator. This change adds no program option and changes no heap layout.

The **effective verification setting** is the explicit `gc.verify` value if supplied. Otherwise the runtime lowering uses `tk.checks()`, which is normally off and can be enabled by `TK_CHECKS=1`. An explicit `false` still overrides that default. The command-line interface passes true for `--verify-heap` and otherwise leaves the choice to the default. The other input, `GcInterval()`, reads the existing interval global. It is independent of the verification setting.

| Effective verification | Interval | Verify before and after | Poison after the move |
|---|---|---|---|
| Off | Zero | No | No |
| On | Zero | Yes | Yes |
| Off | Positive | No | Yes |
| On | Positive | Yes | Yes, once |

For example, given a translated JavaScript module, a developer can build a stress configuration without automatic verification. The interval of one requests a collection at every allocation, which maximizes opportunities to expose a missed reference.

```ts
const program = compileWhole(module, {
  gc: { interval: 1, verify: false },
});
```

The policy applies to every collection made in the selected mode, including collections caused by a full region while stress is active. Check the configured interval, not the countdown remaining to the next forced collection.

### 5.1 Where the decision belongs

The following is pseudocode. It leaves out bounds checks, visitor implementation and allocation errors. All of those stay in the runtime.

```text
collect(request)
    increment collection count
    if verifying
        verify current heap

    save source and destination bounds
    set top to destination start
    move roots, pending exception and image edges
    scan copies until no new objects remain
    install destination as active space

    if verifying
        verify relocated heap
    if verifying or stress interval is nonzero
        fill saved source with byte 241

    prepare spare capacity for next collection
    reset allocation limit
```

Guard the existing fill at `apps/js/runtime/gc.rtq:169`. The language already supports the two predicates and short-circuit disjunction. There is one policy decision per completed collection. The ordinary allocation fast path remains unchanged. The host cannot make this decision on behalf of the caller because a zeroing operation or another legitimate bulk fill has different semantics.

### 5.2 Alternatives and trade-offs

- **Keep the unconditional fill.** This gives maximum diagnostic coverage in ordinary builds. The old range is already outside the active graph, so a full write buys no additional reclamation. Reserve that expense for runs looking for errors.
- **Delete the fill entirely.** This is the smallest edit. It removes a way to detect incorrect visitor declarations, including fields the verifier cannot enumerate.
- **Move it inside the existing verification block.** This avoids a second conditional, but loses the stress-only case. The two existing signals describe the intended policy without a new switch.
- **Fill only previously allocated bytes.** This needs the old allocation top and gives little relief when a full space triggered collection. Keep full coverage when diagnostics are enabled.
- **Add a separate poisoning option.** Independent control is useful only if a caller needs it outside these modes. The existing stress-only test and verified runs require no third setting.

The trade-off is specific. A compiler or runtime bug that left a reference stale might remain unnoticed longer during ordinary execution. Old bytes can remain readable through a host's raw memory view until they are overwritten. This policy provides no data-erasure guarantee. Any embedding that needs cross-tenant clearing must address that at its isolation boundary. The optimization does not reduce the size reserved for the two spaces.

## 6. Source and API reference

Paths below are relative to the repository root. Line references refer to `3fc372c`. Search by the function name after editing.

### Compiling the policy

- `apps/js/src/cli.ts:158,177,207` builds the GC options for whole and mixed execution. `--gc-interval N` selects the stress interval. `--verify-heap` enables the automatic checks.
- `apps/js/src/whole.ts:1344–1362,1459` defines `compileWhole(module, opts)`. It applies `opts.gc` before lowering the checked runtime and runs `keepRoots` before optimization.
- `apps/js/src/rtq/gc.ts:45–83,102–139` defines `GcOptions`, initial globals and memory layout. `keepRoots` at line 230 requests precise root tracking. `visitTaggedFields` at line 345 emits visits to fields identified by class metadata.
- `apps/js/src/rtq/gc.ts:408,431,448` binds `MemoryFill(destination, byte, length)`, `GcInterval()` and `VerifyHeapEnabled()`. Verification lowers to a constant. The interval uses `GLOBAL.gc_interval` initialized by `moduleGlobals` in `apps/js/src/rtq/lib.ts:209–225`.

### Following a collection

- `apps/js/src/rtq/lib.ts:530` defines `Rt.allocate(size)`. `apps/js/runtime/gc.rtq:68–105` implements `AllocateRawSlow(size)` and `ResetLimit()`. A stress interval forces the slow path so the countdown observes each allocation.
- `apps/js/runtime/gc.rtq:138–221` defines `CollectGarbage(request)`, `Evacuate(word)` and the slot updates. `request` is the number of bytes an allocation needs. A forced collection can pass zero.
- `apps/js/runtime/gc.rtq:227–274` contains `ScanDirtyCards` and `PrepareNextSpace(live, size, request)`. The latter uses lengths and the outstanding request, without inspecting stale payloads.
- `apps/js/runtime/gc.rtq:286–354,495,535` defines the verifier, its bitmaps and tagged-word checks. `apps/js/src/rtq/lower.ts:338–360` initializes new objects. `apps/wasm/src/native/runtime.c:491–495` implements the shared native fill.

## 7. Implementation and validation plan

### Step 1. Establish the diagnostic boundary

Use `apps/js/test/gc.test.ts`. Its `gcModule` helper builds the runtime in a small heap. `unverified()` caches a module with verification explicitly off. A fresh running instance supplies an independent heap. `Maker.number` writes one correctly laid out number and returns the tagged address. The test can read the module's memory with `dv()` and install a root by writing the tagged word at the root-stack base and advancing `GLOBAL.root_sp` by eight.

Add one ordinary-mode case using the two-move example in Section 2. Check that the root moves and the live value survives. Inspect the first source payload immediately after collection, before reusing it. The header was used for forwarding, so inspect the payload at offset eight. A surviving `42.5` there distinguishes the skipped bulk write from simply changing its fill byte. Overwrite the live copy with `43.5`, collect again and check that the root points back to the original address with the latest value. This is a white-box test of the collector's work, not a JavaScript API for reading reclaimed objects.

Run this case against the old collector. The first retired payload should fail the assertion. A failure to move the root would indicate a problem in the setup. Use the existing verified graph test for the positive case and make the broken-visitor fixture select stress with verification disabled. Retain the explicit stale field, poison word and class-invariant assertions.

### Step 2. Make the local edit

The proposed rtq code replaces only the existing standalone fill.

```text
if (VerifyHeapEnabled() || GcInterval() != 0) {
  MemoryFill(from, 241, fromEnd - from);
}
```

Keep both calls to `VerifyHeap` in place. Keep `PrepareNextSpace` and `ResetLimit` outside the new guard. Update the runtime comments and option documentation so a reader can tell when poisoning occurs. No changes are needed to Mid, the host, the root pass or the renderer.

### Step 3. Exercise the policy and measure its cost

Run the smallest relevant cases from the repository root. The fixture exposes memory for the unit checks. The end-to-end performance comparison uses the native target.

```bash
batch node --conditions=ctk-source --test \
  --test-name-pattern='ordinary collection|keeps exactly|visitor misses' \
  apps/js/test/gc.test.ts
```

For the performance comparison use `scripts/01-count.sh` in CTK-JS-045. It archives the selected JavaScript sources, checks the bundle and training profile hashes from CTK-JS-044, then invokes `nativeCalls` in `apps/js/src/native-costs.ts`. That function checks the native output against the captured Node output and reads the Callgrind total including the host. Keep the same shared toolkit and backend in the worktree for both runs.

```bash
root=ttmp/2026/12/12
A=$(echo "$root"/CTK-JS-045--*)
T=$(echo "$root"/CTK-JS-049--*)
mkdir -p "$T/scripts/work"
out=$(mktemp -d "$T/scripts/work/count-XXXXXX")
mkdir -p "$out/sources"
run="$A/scripts/01-count.sh"
batch bash "$run" 3fc372c "$out"
mv "$out/sources/count.json" "$out/sources/before.json"
# HEAD must include the committed runtime change.
batch bash "$run" HEAD "$out"
```

The new directory keeps both results separate from the original evidence. The reference driver renders 200 rows 200 times with seed 12345. Its training profile comes from two renders of 50 rows with seed 54321. The expected output from Node 22.23.5 is `51078 891038458`. Compare the full output, the selected optimization counts and the total Ir. Calculate the reduction as `100 × (before − after) / before`. A change close to the historical cost is consistent with skipping the fill. The total alone cannot identify every instruction that changed.

Retain the change if the mode checks pass, output agrees and ordinary execution performs less work. Investigate any change in program behavior before interpreting a favorable count. The coordinator owns wall-clock measurements. Neither speedup over Node nor a heap-size reduction follows from this experiment.

## Later

- Compare elapsed time on the scheduled host if the coordinator needs the runtime effect of avoiding `memset`.
- Investigate allocation lifetimes separately if a new profile still shows substantial copying work.
