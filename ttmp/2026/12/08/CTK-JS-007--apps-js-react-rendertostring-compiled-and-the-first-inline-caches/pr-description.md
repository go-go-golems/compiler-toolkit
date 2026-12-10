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

**uu (x86-64, Zen, timing CPU)**: before (a08c6ed, the kernels only) → after (d3e31b9)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm | node-sparkplug |
|---|---:|---:|---:|---:|---:|
| fib | 0.89 → 0.91 | 0.89 → 0.86 | 0.85 → 0.85 | 0.85 → 0.85 | 4.15 |
| loop | 0.38 → 0.38 | 0.38 → 0.38 | 0.54 → 0.54 | 0.54 → 0.54 | 6.74 |
| gcd | 1.02 → 1.02 | 0.67 → 0.67 | 1.04 → 1.05 | 0.71 → 0.71 | 1.43 |
| collatz | 3.07 → 3.09 | 0.93 → 0.85 | 2.89 → 2.89 | 1.84 → 1.84 | 6.34 |
| primes | 1.06 → 1.06 | 1.04 → 1.04 | 1.04 → 1.05 | 1.04 → 1.04 | 2.14 |
| mandel | 0.93 → 0.95 | 0.94 → 0.95 | 1.33 → 1.31 | 1.35 → 1.33 | 12.63 |
| series | 0.80 → 0.82 | 0.81 → 0.82 | 0.89 → 0.88 | 0.88 → 0.88 | 10.83 |
| strbuild | 9.28 → 7.66 | 8.32 → 6.10 | 12.92 → 8.41 | 12.36 → 7.62 | 7.09 |
| numstr | 4.63 → 3.04 | 4.48 → 2.86 | 3.87 → 1.57 | 4.19 → 1.38 | 3.44 |
| closures | 6.80 → 7.00 | 5.04 → 5.21 | 9.07 → 8.37 | 5.91 → 5.88 | 8.53 |
| trycatch | 0.03 → 0.03 | 0.03 → 0.03 | 0.03 → 0.03 | 0.03 → 0.03 | 0.62 |
| strsearch | 4.62 → 4.58 | 4.61 → 4.82 | 4.05 → 3.98 | 3.92 → 3.99 | 1.03 |
| props | 97.26 → 24.09 | 97.85 → 24.26 | 125.97 → 30.27 | 119.50 → 25.33 | 37.34 |
| sched | 81.75 → 20.05 | 80.64 → 17.67 | 89.29 → 19.36 | 83.03 → 14.30 | 28.26 |
| nbody | 81.37 → 20.58 | 81.44 → 16.12 | 94.80 → 20.91 | 87.48 → 13.04 | 35.22 |
| arrays | 11.30 → 6.61 | 8.77 → 3.54 | 14.86 → 5.82 | 10.77 → 2.89 | 16.94 |
| geometric mean | 3.356 → 2.418 | 2.891 → 1.954 | 3.765 → 2.460 | 3.362 → 2.027 | 6.299 |

**bling (AArch64, GB10, Cortex-X925)**: before (a08c6ed, the kernels only) → after (d3e31b9)

| workload | ours | ours-pgo | ours-wasm | ours-pgo-wasm | node-sparkplug |
|---|---:|---:|---:|---:|---:|
| fib | 0.65 → 0.65 | 0.65 → 0.65 | 0.74 → 0.74 | 0.74 → 0.74 | 2.35 |
| loop | 0.30 → 0.30 | 0.30 → 0.29 | 0.98 → 0.97 | 0.98 → 0.97 | 4.20 |
| gcd | 0.87 → 0.88 | 0.61 → 0.61 | 1.01 → 1.01 | 0.62 → 0.61 | 1.37 |
| collatz | 2.97 → 2.98 | 1.05 → 1.06 | 3.51 → 3.52 | 2.56 → 2.56 | 6.41 |
| primes | 1.07 → 1.07 | 1.04 → 1.04 | 1.92 → 1.92 | 1.08 → 1.09 | 2.58 |
| mandel | 0.81 → 0.82 | 0.80 → 0.82 | 1.35 → 1.37 | 1.37 → 1.39 | 8.01 |
| series | 1.25 → 1.25 | 1.23 → 1.24 | 1.91 → 1.93 | 1.89 → 1.89 | 12.84 |
| strbuild | 8.62 → 6.81 | 7.88 → 6.20 | 13.07 → 9.27 | 12.45 → 8.63 | 4.43 |
| numstr | 5.27 → 3.19 | 5.19 → 3.09 | 6.08 → 1.96 | 5.98 → 1.80 | 3.00 |
| closures | 6.64 → 6.38 | 4.43 → 4.29 | 11.87 → 11.31 | 6.90 → 6.50 | 7.03 |
| trycatch | 0.03 → 0.03 | 0.03 → 0.03 | 0.05 → 0.05 | 0.05 → 0.05 | 0.58 |
| strsearch | 1.88 → 2.00 | 1.87 → 1.83 | 2.25 → 2.21 | 2.24 → 2.22 | 1.01 |
| props | 79.22 → 15.53 | 77.00 → 14.42 | 125.76 → 24.46 | 122.43 → 20.79 | 22.10 |
| sched | 72.52 → 14.28 | 68.92 → 11.67 | 106.07 → 17.63 | 98.75 → 11.45 | 19.22 |
| nbody | 83.07 → 18.01 | 81.29 → 15.33 | 129.44 → 20.75 | 129.28 → 15.45 | 29.39 |
| arrays | 8.87 → 4.69 | 7.64 → 2.97 | 12.88 → 5.17 | 10.75 → 3.05 | 10.84 |
| geometric mean | 2.987 → 2.038 | 2.589 → 1.686 | 4.491 → 2.794 | 3.897 → 2.239 | 5.035 |

Why, from the compiled code:

- **props, sched, nbody** (about 4–5× faster everywhere): their field loads and stores were calls of GetProperty /
  SetProperty (a descriptor scan per access, root-stack traffic around each call); now a map compare and a load or
  store. Methods on prototypes (sched) hit a holder entry behind the epoch compare. `new` and literals allocate
  inline. All three are now faster than Sparkplug (V8's baseline with inline caches) on both hosts; TurboFan stays far
  ahead on props (escape analysis removes its objects) and on nbody (unboxed double fields, D5).
- **Unprofiled code**: an intermediate run with one entry per unprofiled site (dfdd1cf, kept as
  `ctk-js-007-*-dfdd1cf`) left props at 74× node on uu (53× on bling): its sites see two maps and missed on every
  other access. Four entries brought `ours` to the profiled numbers (24×).
- **arrays**: keyed loads and stores of in-bounds fast elements inline; what remains is a HeapNumber per double
  stored (D5).
- **numstr, strbuild**: the 16 MiB first heap (fewer collections), the one-character string table, `charCodeAt`
  inline and global loads through a cache (`String`, `Math`). Wasm gains most (numstr 4.19 → 1.38 with a profile on uu).
- **Unchanged**: the numeric kernels (no property access in their loops), strsearch (rtq's `indexOf`), closures.

## Gates

CHECKPOINT_VERDICT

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

🤖 Generated with [Claude Code](https://claude.com/claude-code)
