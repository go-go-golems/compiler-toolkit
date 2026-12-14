---
Title: Compiling a precise copying collector for Scheme
Ticket: CTK-SCHEME-007
Status: active
Topics:
    - tooling
    - testing
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/heap.ts
      Note: Header, forwarding and traversal
    - Path: repo://apps/scheme/src/lower.ts
      Note: Root placement and polling
    - Path: repo://apps/scheme/test/heap.test.ts
      Note: Pressure tests
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Shared root-stack pass
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T23:22:03.798296786-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling a precise copying collector for Scheme

A Scheme computation can have bounded call depth and allocate an unbounded number of pairs. Consider this program, compiled by CTK-SCHEME-007.

```scheme
(let loop ((n 4096) (last #f))
  (if (= n 0)
      (car last)
      (loop (- n 1) (cons n '()))))
```

The result is 1. At each recursive application the program discards the preceding pair. The call compiler lowers the recursion to an edge back to the same entry block. Consequently the control stack has bounded depth. Allocating a fresh pair on each edge still consumes 4,096 objects. The previous implementation reclaimed their memory at the end of the invocation.

The new runtime executes the same loop within an active heap of 512 bytes. It reclaims 98,208 bytes across 1,024 collections. The full Chibi program provides a separate measurement. Its 4,927 procedures generate 1,240 checked observations, and the instance finishes with 512 KiB of linear memory. The earlier measurement for the same file was 8 MiB.

These results depend on two agreements between the compiler and the runtime. At each point where collection is permitted, the compiler must identify all live references. For every reachable object, the runtime must identify exactly which of its fields contain Scheme values. We will derive both agreements and trace one collection through them.

## What a Scheme reference contains

The [value representation](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/scheme/src/values.ts) uses a 64-bit word. A small exact integer has two zero low bits. Eight-byte heap alignment leaves three low tag bits for heap references. Some kinds also carry a discriminator in the upper 32 bits.

| Value | Information needed to trace it |
| --- | --- |
| Small integer, Boolean, character, empty list, EOF | Immediate data. No object to copy. |
| Pair | Two tagged words. |
| Mutable location or wrapper | One tagged word. |
| Closure | Skip the code word. Trace each captured value. |
| Vector | Skip the length word. Trace each element. |
| Bytevector or boxed real | Arbitrary bytes. No child references. |
| Immutable spelling | Bytes and an intern link. Reconstruct the link separately. |

One detail affects every procedure that assigns to an enclosing variable. The old lowering represented the location by an aligned address widened to an i64. For instance, address 8,192 and the encoded integer 2,048 produce the same word. A moving collector cannot determine which words to rewrite under this representation. The compiler now tags a private cell reference with the low bits `110`. The value `#t` has those same low bits and an address component of zero. A dynamic cell's address exceeds the start of the heap, so the collector can distinguish them. The generated load or store removes the tag when accessing the cell.

A related issue arises with characters. The payload in a character word can appear to be a valid address. The collector excludes the character kind explicitly before interpreting its low word. When a reference does move, the operation

```text
new_word = (old_word & ~0xfffffff8) | new_payload_address
```

retains both the kind and the low tag. The mask here operates on the full 64-bit word. A string and a symbol can refer to a single spelling while preserving distinct interpretations of its bytes.

## Where collection is safe

A safepoint is a position at which compiled execution can expose all references needed to resume. Suppose one call creates a pair, a second call allocates enough memory to trigger collection, and the first pair is used after the second call returns.

```scheme
(let ((p (cons 40 '())))
  (+ (work) (car p)))
```

At the entry to `work`, its arguments alone reveal nothing about `p`. The caller can hold the only reference in a register or Wasm local. The collector cannot enumerate either representation portably. The compiler instead stores live references in a contiguous root stack in linear memory. On return it reloads each reference whose address might have changed.

The [Mid root pass](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/mid/src/opt/gcroots.ts) performs liveness analysis, assigns slots, preserves them across ordinary calls, and repairs subsequent SSA uses. When two paths meet after one has collected, the merged block must receive the address current on each incoming path. An ordinary load inserted just after a collecting call cannot by itself express that merge. The existing pass handles these joins as well as direct and indirect tail calls. Returning or transferring control in tail position releases the corresponding frame. A self-tail edge stays inside the existing frame.

Scheme supplies the remaining information in [lower.ts](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/scheme/src/lower.ts). Every i64 live across a potentially collecting procedure call is a Scheme word. Raw arithmetic intermediates and payload addresses stay within primitive implementations. The generated poll follows the binding of the procedure's entry parameters. This placement includes self-tail edges. The compiler reserves a separate contiguous area for the fixed cells used by continuation conversion and includes those cells in the scan.

Why delay collection until a procedure entry? Consider reading `#0=#(42 #0#)`. The host constructs the vector before resolving the back reference. During parsing it may hold a raw handle in its table of datum labels and allocate more objects. A move during that operation would require a second protocol for tracing partial host structures. The entry rule allows the reader to finish and publish one complete object. The cost of this choice is measurable in the required heap capacity. A program needs enough space for all allocations between successive polls, including a single large host operation.

## Forwarding and scanning a cycle

The [heap emitter](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/scheme/src/heap.ts) adds an eight-byte header immediately before each dynamic payload. The first half stores the total size, including the header. The second describes where tracing begins in the payload. A negative scan value indicates untraced data. Moving all metadata before the payload preserves the field offsets used by generated code, the datum reader and the result decoder.

Let the active heap begin at byte H and let its old allocation cursor be T. Scratch memory starts at T. The collector maintains a count C of bytes copied so far. For the next object, its temporary header starts at T + C and its final header will start at H + C. The new reference therefore uses address H + C + 8 even while the object is being scanned in scratch memory.

Consider a pair P whose cdr contains a vector V. Both elements of V refer to P. Assume only P is visible in the roots.

| Step | Bytes copied | Result |
| --- | ---: | --- |
| Forward the root P | 24 | Record P's final payload address H + 8 in its old header. |
| Scan P's cdr and forward V | 56 | V needs eight header bytes, eight length bytes and two elements. Record H + 32. |
| Scan V's two elements | 56 | Both old references to P find its forwarding address. Write H + 8 twice. |
| Finish | 56 | Copy the 56 scratch bytes to H and set the allocation cursor to H + 56. |

The forwarding record has zero size, which cannot describe an ordinary allocated record. Installing it before visiting a child is sufficient to terminate a cycle. The physical sequence of copies supplies the work list. A scan cursor advances by the size of each copied record until it reaches the end of the copies. The algorithm needs no recursive traversal stack.

The same layout also handles an aliased mutable cell. Every closure capturing the old cell obtains exactly the same replacement address. A later assignment through one closure is visible to every other closure. This property is stronger than preserving the values of all fields at the instant of collection.

## Interning and host identity

The intern table links immutable spellings. Keeping the old head as a strong root would retain every dynamically generated spelling. At collection the runtime resets the head to the end of the static spelling image. When a live spelling is copied for the first time, the runtime prepends it using its eventual address. Forwarding an alias does not add another entry. Source literals retain their fixed addresses.

Port state presents the opposite problem. Its input cursor and output buffer live in the host. Using a movable Scheme address as a map key would make an open port inaccessible after relocation. [Port creation](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/scheme/src/ports.ts) now puts a stable exact integer in the wrapper and uses it as the host key. The current host implementation retains those records for the instance's lifetime. A workload opening many ports can therefore grow host memory even with a bounded Scheme heap.

## Capacity and an experiment

Let U denote occupied heap bytes just before collection, L the amount copied, and R the number of root words scanned. Each live record is copied into scratch memory once and copied back once. The collector scans each live field once, regardless of how many paths reach its containing object. Normal tracing therefore requires work proportional to R + L. Stress mode additionally overwrites the discarded region to make stale references visible in tests. The collector ensures room for up to 2U bytes after the fixed memory and root stack. The memory implementation can reserve extra pages when growing geometrically.

After a collection, the runtime ordinarily permits fresh allocations proportional to the live size, with one WebAssembly page as the initial allowance. A configured small heap reduces that allowance to at most half the remaining capacity. The policy permits frequent collections when retained data approaches the cap. A single request that cannot fit raises a trap. The runtime cannot shrink the underlying linear memory, so a useful measurement must distinguish bytes reclaimed for reuse from the memory capacity visible to the host.

The following reproduction uses the [pressure test](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/scheme/test/heap.test.ts). Save the opening expression as `source` and pass explicit byte limits.

```ts
import { compile, decode } from '@go-go-golems/ctk-scheme';

const app = compile(source, 'pressure.scm', undefined,
  { heapBytes: 512, rootBytes: 1024 });
const vm = app.instantiate();
const result = decode(vm.invoke('main', [])[0] as bigint);
const count = (name: string) => vm.invoke('__' + name, [])[0];
console.log(result, count('collections'), count('reclaimed'),
            count('copied'), vm.mem0().dv.byteLength);
```

| Observation | First invocation | Second invocation |
| --- | ---: | ---: |
| Result | 1 | 1 |
| Collections | 1,024 | 1,024 |
| Bytes reclaimed cumulatively | 98,208 | 98,208 |
| Bytes copied at the final collection | 328 | 328 |
| Total linear-memory bytes | 65,536 | 65,536 |

A pair requires 24 bytes including its header. The loop alone therefore requests 98,304 bytes, exactly 192 times the active heap bound. The minimum amount the implementation must reclaim is 98,304 − 512 = 97,792 bytes. The test asserts that lower bound. Exact collection frequency can change as the generated code evolves. The final copied count includes every retained runtime object and any roots still occupying a live frame slot. It cannot be inferred from the size of the last pair alone.

To test the tracing description itself, I temporarily assigned the atomic scan policy to vectors and closures. Five of the twelve focused tests failed. An engine test containing a cyclic vector returned false where the program required true. Another failure involved an escaped continuation. Restoring the indexed descriptor made all twelve tests pass. A separate stress case builds 256 transient spellings while retaining one dynamically assembled symbol and string in a 4,096-byte heap. It checks that finding the retained symbol by spelling still yields the same identity after repeated collections.

## Checking full programs

The [Chibi whole-file harness](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/scheme/test/chibi/whole.ts) records `vm.mem0().dv.byteLength` after the final observation. It matched all 1,240 reference events with 524,288 bytes. The [earlier specialization ticket](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources/chibi.txt) reports 8,388,608 bytes for the same 4,927 procedures. The difference is 120 Wasm pages, or 93.75% of the earlier capacity. Both figures include tables, roots where applicable and unused capacity. Neither figure measures process memory or execution speed.

The [SICP comparison](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/13/CTK-SCHEME-007--reclaim-unreachable-scheme-objects-in-compiled-programs/sources/sicp.jsonl) gives a different form of evidence. It compares 55 programs against GNU Guile on Mid, Wasm and native execution. All 55 matched on all three engines. The Chapter 5 compiler and register simulator produce 720 for the factorial program. A distinct engine test forces collection on each procedure entry with live heap data, retains cyclic objects and a closure across calls, and invokes the generated entry twice. This catches errors in resetting the stack, counters or forwarding state between calls.

## What the compiler toolkit contributes

The Scheme collector emits ordinary Mid instructions for allocation, forwarding, scanning and growth. The common compiler layer already understands call reachability, liveness, volatile root storage and SSA repair. The language supplies the object representation and the locations where a collection is safe. This division allows the same Mid pass to preserve the Scheme compiler's i64 values, Elixir terms and JavaScript roots without imposing one object format.

The next measurements should separate copying volume from root-stack traffic. The present counters identify reclamation and the final live size. They leave open the cost of saving references around calls, the duration of each pause and the cost of a second copy. Programs with many open ports also need a host-resource lifetime policy. Those questions can be studied independently of whether a bounded tail loop can reclaim its transient graph, which the pressure test now demonstrates directly.
