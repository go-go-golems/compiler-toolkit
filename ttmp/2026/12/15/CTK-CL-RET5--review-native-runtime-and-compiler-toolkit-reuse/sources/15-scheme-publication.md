# Precise Scheme roots at native calls and tail transfers

## What the client must preserve

The experiment covers closed Scheme programs accepted by both the direct and checked compiler routes. The test cases use tagged values, a bounded copying heap and generated procedures without host service imports. Each program begins at `main() -> i64` and completes synchronously. The two result engines are the host's WebAssembly implementation and the stateful native instance. The study checks both the uninstrumented output and a private instrumented version of the same optimized IR. All instrumentation lives in the ticket.

Scheme object references include addresses in the module's linear memory. The collector may need to change each word containing such an address. If a caller saves a pair pointer but reads an earlier register value after a collection, its next access can point into discarded space. In `apps/scheme/src/heap.ts` the collector copies surviving objects into a temporary buffer beginning at the old top, updates references, then copies the compacted range back to the original heap base. Consecutive collections need not move every object. The stress option overwrites discarded bytes with `0xff`.

`apps/scheme/src/lower.ts` calls `keepGcRoots` immediately after construction, before optimization. The site analysis in `packages/mid/src/opt/gcroots.ts` uses `tk.std.liveness` with block arguments. At a collecting call a root live across the call needs a valid home. Mid uses volatile stores and reloads, then repairs SSA uses and block parameters. An already valid home can avoid a new save. A tail transfer releases the current frame but must leave older callers' homes registered. A direct self-tail recursion becomes a jump to the procedure loop, so its frame can stay reserved.

```text
   Scheme compiler(source, { heap })
           |                         |
        direct                 checked L3
           +------------+------------+
                        |
             lower and keepGcRoots
                        |
         keepCollectorsCalled, mid.standard
                        |
         verifySSA, verifyMid, run controls
                        |
          observer on a private program
          profileMid in block-count mode
                        |
              verifySSA, verifyMid
                        |
          +-------------+-------------+
      WebAssembly                 native host
      DataView                    snapshot
          +-------------+-------------+
                        |
          decode, count and compare
```

## Counting the dynamic work

The program reserves a 1,024-byte root area and a 4,096-byte active heap, combining the root limit of the existing pressure test with the heap limit of the cyclic test. These bounds leave room for the largest live fixture and for the collector's temporary copy. The observer derives the following locations from the declared Scheme global initializers and `rootStack`.

- The root base is the initial stack pointer. The root limit is the heap base. The observer checks their distance before adding counters.
- A private counter area begins after twice the bounded heap capacity. Three 32-bit values hold the largest observed stack pointer, the final pointer at the return from `main` and the number of root slots whose contents changed during forwarding.
- `profileMid` places its block counters in new pages above this entire area. The private benchmark image has enough initial pages to keep runtime allocations disjoint from profiling memory. These pages add overhead, so this study makes no timing claims.

Before the standard Mid plan, `annotate` labels each volatile operation with its generating call's location. The inliner retains source locations on copied operations. For an entry poll without a call-site position the procedure's own source position supplies the location. A frame clear has no generating call. Distinguishing it by provenance avoids mistaking a saved integer zero for an initialization. The existing original operands and their origins remain available. `readProfile` provides basic block execution counts. Every successful execution reaching a volatile operation in these straight-line blocks executes it once per block entry. The driver stops attribution at a tail transfer because the syntactic return after the transfer cannot run.

```text
for each optimized block B:
    visits = profile[B] or zero
    for each original volatile operation in B through the first tail transfer:
        emitted[kind] += 1
        executed[kind] += visits
for each root-range rewrite during collection:
    if previous word differs from new word:
        changes += 1
whenever the root stack pointer changes:
    peak = max(peak, new pointer)
at return from main:
    require current pointer == initial pointer
```

`changes` counts rewritten root **slots**. Three aliases to one moved pair can contribute three changes. A nonzero count proves an address changed in published storage, while a correct source observation checks that subsequent code consumed the right value. The transfer columns have operational definitions. `self` counts unconditional jumps to a dominating block in lowered procedures. `known` and `indirect` count the two tail operators. `recurse` counts ordinary calls to the current procedure. Numeric helpers may themselves execute loop edges or calls, so these names are meaningful as source categories only in the controlled traversal fixtures. The profile includes compiled numeric helper bodies that may never execute. An emitted count over the module therefore measures a different quantity than the dynamic count on one path.

## Controls and counterexamples

The stale-reference control allocates one dead pair before a live pair containing 42, then calls a procedure. At the only volatile reload in `main`, the driver obtains the previous SSA value from the reload's origin. It substitutes that old value and verifies SSA and Mid again. The original program returns the tagged integer `168n`. The changed program still passes both structural verifiers, executes one collection and reads `-1n` from the poisoned old car. This deliberately incorrect variant runs only inside the Wasm test. A verifier of scalar types cannot establish that a tagged address has the right lifetime.

The merge test invokes the same escaping closure twice. The entry poll runs both times. The conditional body reaches a second collecting call once. The published location at `merge.scm:4:18` belongs to the pair allocated at `merge.scm:3:36`. The two paths produce `(41 42)`. The separately compiled cyclic case uses two sibling closures over the same mutable variable, enters one through two paths into a cycle and obtains 42 through the other closure. A held-out case tests `eq?` before returning the two references in a list. The independent [workspace test](../../../../../../apps/scheme/test/publication.test.ts) also inspects both pair fields in the host memory after each of two calls to `main`.

The tail tests use two transitions first so that the mutual pair runs both directions. The deeper version performs 129 transitions. A single leaked eight-byte slot on every transition would exceed the entire 1,024-byte root area. Ordinary recursion provides a control where storage should grow. The [preliminary Wasm calibration](12-select-job.txt) measured 120 bytes at depth two and 312 at depth eight. The linear prediction is 56 fixed bytes plus 32 per transition. The deeper control therefore runs `floor((1024 - 56) / 32) = 30` transitions. The test checks that its peak increases. The observed byte counts are evidence for this compiler configuration rather than permanent layout requirements.

## Reproduction

The following commands run from the repository root. `eb52f45` is the branch point. Link only these two ticket suites in a clean checkout containing the merged native snapshot changes. A routed Gate client can replace `npm run -s gate --` where needed.

```sh
T=ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse
npm run -s gate -- link "$T/gate/66-scheme.ts"
npm run -s gate -- link "$T/gate/67-scheme-snapshot.ts"
npm run -s gate -- test --base eb52f45 --no-supersede \
  --suites cl/scheme-roots-direct,cl/scheme-roots-checked,cl/scheme-snapshot,typecheck/apps/scheme
npm run -s gate -- unlink 66-scheme.local.ts
npm run -s gate -- unlink 67-scheme-snapshot.local.ts
```

Prefix `03` of the transport diary and prefix `05` of the Scheme diary describe the two independent integration points. The two route suites have the same program generator in [12-programs.mjs](../scripts/12-programs.mjs). The [observer and runner](../scripts/11-scheme-publication.mjs) emits JSON rows only after comparing the two engines. Regenerate the result table from the archived route logs with [13-root-summary.py](../scripts/13-root-summary.py). This offline calculation only groups observations. It can indicate differing observations across hosts and routes without requiring identical emitted code.
