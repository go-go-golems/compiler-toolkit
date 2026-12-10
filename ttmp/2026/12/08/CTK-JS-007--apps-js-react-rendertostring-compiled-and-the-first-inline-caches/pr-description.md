# apps/js: inline caches for properties, globals and elements, shaped by profiles; allocation inline (CTK-JS-007)

## What

Compiled JavaScript reads and writes properties without calling the generic builtins, as V8's inline caches do. The
design is in `ttmp/2026/12/08/CTK-JS-007--…/design-doc/01-…md` (rewritten as built):

- **Inline caches** (`apps/js/src/ics.ts`, `apps/js/runtime/ics.rtq`): every named load, store, definition and object
  literal property compares the receiver's map with its site's entries in one feedback vector per program (an image
  FixedArray, up to 4 entries per site). A hit loads or stores at the entry's offset (in-object or in the property
  array), reads a prototype's field or dictionary slot, gives a constant (`undefined` for a property found nowhere), or
  adds a property in-object (a map transition). A miss calls the runtime's miss handler on a cold path, which does the
  generic access and fills an entry. Global loads read their slot of the global object's dictionary. Keyed loads and
  stores of in-bounds elements, `length` of strings and arrays, and `s.charCodeAt(i)` are inline.
- **The prototype epoch**: entries that depend on more than the receiver's map (prototype holders, dictionary-mode
  receivers, constants, additions, globals) hold the epoch they were made at. The objects they rely on are marked, and
  every shape change of a marked object (or of the global object) increments the epoch; writing a value invalidates
  nothing.
- **Profiles shape the sites (S6)**: with a profile, a site gets the number of entries and the kinds of access its
  training run saw, and megamorphic or unexecuted sites stay a generic call. Without one, one entry per site.
  `--no-ics` compiles the generic calls alone.
- **Allocation**: `{}`, object literals of up to four properties and `new F` allocate inline (`new F` then calls F
  through CallFunction); the heap's first space is 16 MiB (4 before); `String.fromCharCode` of a code unit below 256
  returns a string from a table in the image.
- **Bug fix (separate commit)**: `NormalizeProperties` cast descriptor keys to String, which broke symbol keys once a
  property was deleted (an abort with checks on); `corpus/objects.js` has the case, captured under node 22.23.5.
- **Benchmarks**: four object kernels (`apps/js/bench/props.js`, `sched.js`, `nbody.js`, `arrays.js`), each printing a
  checksum checked against node; the bench suites expect 17 workloads.

Decisions: **D4** (expected maps): learned into per-site entries at run time, not built into the image from profiled
map paths. **D5** (elements kinds, double fields): deferred to a ticket of its own; nbody's and arrays' remaining cost
is a HeapNumber per double stored, measured here.

## Timing (ours ÷ node, lower is faster; CTK-JS-008's protocol, 5 rounds)

**uu (x86-64, timing CPU)**: before (a08c6ed, the kernels only) → after (a49dd78)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm | node-sparkplug |
|---|---:|---:|---:|---:|---:|
| fib | 0.89 → 0.91 | 0.89 → 0.85 | 0.85 → 0.85 | 0.85 → 0.85 | 4.17 |
| loop | 0.38 → 0.38 | 0.38 → 0.38 | 0.54 → 0.55 | 0.54 → 0.54 | 6.72 |
| gcd | 1.02 → 1.02 | 0.67 → 0.67 | 1.04 → 1.04 | 0.71 → 0.71 | 1.43 |
| collatz | 3.07 → 3.10 | 0.93 → 0.85 | 2.89 → 2.90 | 1.84 → 1.84 | 6.33 |
| primes | 1.06 → 1.06 | 1.04 → 1.04 | 1.04 → 1.04 | 1.04 → 1.04 | 2.13 |
| mandel | 0.93 → 0.94 | 0.94 → 0.94 | 1.33 → 1.30 | 1.35 → 1.33 | 12.57 |
| series | 0.80 → 0.81 | 0.81 → 0.81 | 0.89 → 0.88 | 0.88 → 0.87 | 10.74 |
| strbuild | 9.28 → 8.10 | 8.32 → 6.69 | 12.92 → 9.68 | 12.36 → 7.74 | 7.09 |
| numstr | 4.63 → 3.26 | 4.48 → 2.89 | 3.87 → 1.74 | 4.19 → 1.44 | 3.44 |
| closures | 6.80 → 7.03 | 5.04 → 5.29 | 9.07 → 9.08 | 5.91 → 5.93 | 8.49 |
| trycatch | 0.03 → 0.03 | 0.03 → 0.03 | 0.03 → 0.03 | 0.03 → 0.03 | 0.62 |
| strsearch | 4.62 → 4.80 | 4.61 → 4.81 | 4.05 → 3.87 | 3.92 → 3.91 | 1.03 |
| props | 97.26 → 26.32 | 97.85 → 24.85 | 125.97 → 32.52 | 119.50 → 23.34 | 37.57 |
| sched | 81.75 → 25.74 | 80.64 → 17.71 | 89.29 → 24.55 | 83.03 → 14.80 | 28.89 |
| nbody | 81.37 → 21.55 | 81.44 → 16.11 | 94.80 → 17.85 | 87.48 → 13.07 | 35.00 |
| arrays | 11.30 → 6.61 | 8.77 → 3.63 | 14.86 → 5.80 | 10.77 → 2.89 | 16.95 |
| geometric mean | 3.356 → 2.504 | 2.891 → 1.977 | 3.765 → 2.531 | 3.362 → 2.028 | 6.304 |

**bling (AArch64, GB10, Cortex-X925)**: before (a08c6ed, the kernels only) → after (a49dd78)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm | node-sparkplug |
|---|---:|---:|---:|---:|---:|
| fib | 0.65 → 0.65 | 0.65 → 0.65 | 0.74 → 0.74 | 0.74 → 0.74 | 2.35 |
| loop | 0.30 → 0.30 | 0.30 → 0.29 | 0.98 → 0.98 | 0.98 → 0.98 | 4.19 |
| gcd | 0.87 → 0.88 | 0.61 → 0.61 | 1.01 → 1.01 | 0.62 → 0.61 | 1.36 |
| collatz | 2.97 → 2.98 | 1.05 → 1.05 | 3.51 → 3.52 | 2.56 → 2.56 | 6.39 |
| primes | 1.07 → 1.07 | 1.04 → 1.04 | 1.92 → 1.92 | 1.08 → 1.09 | 2.58 |
| mandel | 0.81 → 0.79 | 0.80 → 0.77 | 1.35 → 1.31 | 1.37 → 1.33 | 7.72 |
| series | 1.25 → 1.27 | 1.23 → 1.23 | 1.91 → 1.90 | 1.89 → 1.90 | 12.82 |
| strbuild | 8.62 → 6.91 | 7.88 → 6.19 | 13.07 → 9.55 | 12.45 → 8.93 | 4.42 |
| numstr | 5.27 → 3.45 | 5.19 → 3.10 | 6.08 → 2.34 | 5.98 → 1.81 | 3.00 |
| closures | 6.64 → 6.19 | 4.43 → 4.21 | 11.87 → 11.19 | 6.90 → 6.39 | 6.89 |
| trycatch | 0.03 → 0.03 | 0.03 → 0.03 | 0.05 → 0.05 | 0.05 → 0.05 | 0.58 |
| strsearch | 1.88 → 1.86 | 1.87 → 2.00 | 2.25 → 2.21 | 2.24 → 2.21 | 1.01 |
| props | 79.22 → 16.81 | 77.00 → 14.41 | 125.76 → 26.79 | 122.43 → 20.56 | 22.01 |
| sched | 72.52 → 17.10 | 68.92 → 11.70 | 106.07 → 22.27 | 98.75 → 11.54 | 19.51 |
| nbody | 83.07 → 18.22 | 81.29 → 15.23 | 129.44 → 21.23 | 129.28 → 15.46 | 29.41 |
| arrays | 8.87 → 4.58 | 7.64 → 3.01 | 12.88 → 5.09 | 10.75 → 3.02 | 10.68 |
| geometric mean | 2.987 → 2.062 | 2.589 → 1.684 | 4.491 → 2.874 | 3.897 → 2.233 | 5.013 |

Why, from the compiled code:

- **props, sched, nbody** (about 4–5× faster everywhere): their field loads and stores were calls of GetProperty /
  SetProperty (a descriptor scan per access, root-stack traffic around each call); now a map compare and a load or
  store. Methods on prototypes (sched) hit a holder entry behind the epoch compare. `new` and literals allocate
  inline. All three are now faster than Sparkplug (V8's baseline with inline caches) on both hosts; TurboFan stays far
  ahead on props (escape analysis removes its objects) and on nbody (unboxed double fields, D5).
- **Unprofiled code**: one entry per site (dfdd1cf, kept as `ctk-js-007-*-dfdd1cf`) left props at 74× node on uu: its
  sites see two maps and missed on every other access. Four entries inline (d3e31b9, kept) gave 24×, but made React's
  native compile 25 times slower (the checkpoint's ladder timed out). Final: four entries, the first tested inline for
  an own field, the others and prototype holders tested by the (never inlined) miss handler before any lookup: props
  26×, sched 26× unprofiled on uu (20× with all four inline); profiled code keeps its entries inline (24×, 18×).
- **arrays**: keyed loads and stores of in-bounds fast elements inline; what remains is a HeapNumber per double
  stored (D5).
- **numstr, strbuild**: the 16 MiB first heap (fewer collections), the one-character string table, `charCodeAt`
  inline and global loads through a cache (`String`, `Math`). Wasm gains most (numstr 4.19 → 1.44 with a profile on uu).
- **Unchanged**: the numeric kernels (no property access in their loops), strsearch (rtq's `indexOf`), closures.

## Gates

**Narrowed checkpoint r3387: PASS** on tree 018ba6a4 (commit a49dd78 plus the timing results; later commits change
only the ticket's documents), 1090 items on x86-64 (uu) and AArch64 (bling). The suites are exactly those `npm run
gate -- plan checkpoint --base origin/main` reached: test/apps/js (checks on 500, off 595, both hosts),
test/tools/bench-js, test/tools/gate, typecheck/apps/js, typecheck/tools/bench-js, ladder/js (interp, mid, wasm, native
7 each, both hosts), bench (the C benchmarks' 13, both hosts), bench-js (17 workloads on every JS build, both hosts),
stress/js-gc (114, both hosts). It is narrowed, not `pr`: the change reaches no `packages/` code and no other app's
lowering, so the real-world C suites are not reached (AGENTS.md). The first checkpoint, r3367, failed: the C bench
suite's count had been raised with bench-js's, stages.test.ts relied on LoadGlobal being inlined, and React's native
compile had grown 25 times (the ladder timed out on uu); all three are fixed (diary step 6).

Locally, after the last code change unless noted: every corpus program natively (47 that compile whole, 0 failures);
the object programs and every program with `new` or `class` under the collector's stress mode with the heap verifier;
every corpus program with wrong profiles and with failing guards (`CTK_JS_GUARDED_PROGRAMS=all`, guarded-wrong and
guarded-bailouts: 96 of 96, on dfdd1cf: the last change affects only unprofiled sites); the ladder compiled on mid, Wasm
and native, React included (on 321fde5); the kernels' checksums on every build (the timed runs check them).

## What is left

- D5: double fields and Smi/double elements (a field representation and FixedDoubleArray throughout the runtime).
- `new F` as a direct call with F known, and inlining; escape analysis (props' objects).
- Strings: `String.fromCharCode` and other built-ins through CallFunction, string concatenation through GenericAdd,
  number-to-string, strsearch's `indexOf`; closures' allocation and calls.
- Weak maps in the feedback vector; map checks hoisted (alias classes in mid); miss counts as profiles (S7).
- Code size: the caches double React's program mid (155 420 → about 300 000 values), and the native backend's time
  grows faster than the size (React's native compile 20 s without caches, 48 s with them, laptop). A smaller inline
  sequence, or caches only in the functions a profile says are hot, would help; so would a native backend linear in
  function size.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
