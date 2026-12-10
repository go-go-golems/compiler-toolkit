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

TIMING_TABLES

## Gates

CHECKPOINT_VERDICT

Locally: every corpus program natively (47 of 47 that compile whole), the object programs under `--gc-interval 1
--verify-heap`, every corpus program with wrong profiles and failing guards (guarded-wrong, guarded-bailouts with
`CTK_JS_GUARDED_PROGRAMS=all`), the ladder compiled on mid, Wasm and native (React included), the kernels' checksums.

## What is left

- D5: double fields and Smi/double elements (a field representation and FixedDoubleArray throughout the runtime).
- `new F` as a direct call with F known, and inlining; escape analysis (props' objects).
- Strings: `String.fromCharCode` and other built-ins through CallFunction, string concatenation through GenericAdd,
  number-to-string, strsearch's `indexOf`; closures' allocation and calls.
- Weak maps in the feedback vector; map checks hoisted (alias classes in mid); miss counts as profiles (S7).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
