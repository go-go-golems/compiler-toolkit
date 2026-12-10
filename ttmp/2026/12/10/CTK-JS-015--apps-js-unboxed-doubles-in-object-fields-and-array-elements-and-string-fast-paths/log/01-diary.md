---
Title: Diary
Ticket: CTK-JS-015
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The design agent's diary for CTK-JS-015: the request, the reading, the allocation counts, our compiled code, V8's (trace-repl and its sources), the checks of the division constants, and the design doc's commit."
LastUpdated: 2026-12-10T12:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The design agent's diary for CTK-JS-015. The design document is `design-doc/01-…`. Scratch files were in
`/tmp/claude-1000/s/183685462892/scratchpad/js-015/` (`$S` below); what the design cites from them is copied into
`sources/`. Commands run from the worktree `compiler-toolkit-wt/js-015` (branch `ctk-js-015/doubles-strings`, based on
PR #59's `ctk-js-007/objects` at f421376; the ticket was created in b31a3bb).

## Step 1: The request

### Prompt Context

**User prompt (verbatim), as the coordinator's brief quotes it:** "Ok, two tickets. Create them and write design doc".

**The brief (verbatim, abridged only where it lists paths to read):** "Write the **design document** for ticket
**CTK-JS-015** in compiler-toolkit's apps/js: unboxed doubles in object fields and array elements, and string fast
paths. This is design only: no implementation, and no change outside the ticket folder. … A separate build follows
once the user approves the design."

"Why this ticket (from CTK-JS-007's after-timing on uu: ours with a profile ÷ full V8): **nbody 16.1×, arrays 3.6×,
sched 17.7×:** each double stored in an object field or array element allocates a HeapNumber. V8 keeps double fields
unboxed (field representations: Smi, Double, HeapObject, Tagged; MutableHeapNumber/in-place double fields) and uses
element kinds (PACKED_SMI, PACKED_DOUBLE with FixedDoubleArray, PACKED, HOLEY_*), with transitions only towards more
general kinds. CTK-JS-012's decision D5 deferred this to "once object kernels are measured"; CTK-JS-007 measured them
and deferred it here. **strsearch 4.8×:** `indexOf` is written in rtq. **strbuild 6.7×:** string `+` goes through
GenericAdd, and repeated concatenation copies. **numstr 2.9×:** number-to-string."

"What the design must contain (design-first, truthful, short where it can be): 1. The evidence … 2. Field
representations … 3. Element kinds … 4. Strings … 5. Alternatives considered … 6. Invariants and tests … 7. Phases in
build order … 8. Risks and open questions for the user, with your recommendation for each. 9. What reaches outside
apps/js." Constraints: "No analogies. … Don't invent output. … No gate requests and no timing runs. Corpus captures
only under `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`." Commit and push with an explicit refspec; no PR.

### What I did

Read AGENTS.md, `apps/js/README.md`, the playbook (`tools/gate/docs/playbook-feature-tests.md`), CTK-JS-012's design
§5.4-§6 and §10 (D1-D6, the decided table), CTK-JS-007's rewritten design doc, the timing tables
(`ctk-js-007-{uu,bling}-after.md`), and the code the design touches: `runtime/base.rtq` (classes), `maps.rtq`
(descriptors, `LoadField`/`StoreField`, transitions, `VerifyMap`/`VerifyObject`), `elements.rtq`, `ics.rtq`,
`src/ics.ts`, `src/rtq/gc.ts` (generated visitors, the barrier), `src/rtq/heap.ts`, `strings.rtq`, `strmethods.rtq`,
`conversions.rtq`, `generic.rtq` (GenericAdd), and `packages/mid/src/opt/simplify.ts` (division rules).

### What I learned

- Cons strings already exist (`strings.rtq:141`, min length 13) and number-to-string is already Ryu: two premises of
  the brief do not hold as stated (the design's §1 says so).
- `test/guarded.ts` is a test helper; the guarded code is in `src/narrow.ts`, `numbers.ts`, `whole.ts`.
- The collector visits every in-object word of a JSObject as tagged (`gc.ts:343`), so raw doubles in objects would
  need a layout description: the reason boxes are cheap here.
- Field reads and writes are centralized (`LoadField`/`StoreField`, `objects.rtq:350`, the IC handlers); literals
  define properties one by one (`js.rtq:161`), so no runtime path clones fields.

## Step 2: Allocation per unit, counted

### What I did

Scratch kernels: `const N = 100;` (and 200) prepended to `apps/js/bench/{nbody,arrays,sched,strsearch,strbuild,numstr}.js`.
Profiles: `npm run -s js -- profile $S/$k.js -o $S/$k.profile.json` (each exit 0).

Wrote `scripts/01-alloc-count.ts`: `compileWhole` with `gc: { semispace: 768 << 20 }`, mid's optimizer, `emitModule`,
an export of global 0 (the bump pointer `top`) pushed onto the module's exports, run on node's WebAssembly; prints
`top` after `_start` minus before.

```sh
for k in nbody arrays sched strsearch strbuild numstr; do for f in $k ${k}200; do for p in "" $S/$k.profile.json; do
  node --conditions=ctk-source $T/scripts/01-alloc-count.ts $S/$f.js $p; done; done; done
```

### What failed

The first run of the script from the ticket folder: `ERR_MODULE_NOT_FOUND`, `url:
'file:///…/compiler-toolkit-wt/js-015/ttmp/apps/js/src/capture.ts'`: the relative imports climbed five directories
from `scripts/`, one too few. Fixed to six.

### Output

`sources/01-alloc-counts.txt` (verbatim). Per unit (N = 200 minus N = 100, over 100): nbody 2240 bytes without a
profile, 1520 with (95 × 16); arrays 19 992 and 15 992; strbuild 12 562 and 6528; numstr 90.2 both; strsearch 48
both; sched 0 both (11 816 bytes at both sizes: setup only). Every run printed the kernel's checksum (e.g. nbody
`-166392` at N = 100, the same as `run --whole --engine native --check`, which printed "same output as node").

### What I learned

sched allocates nothing per step, so its 17.7× is not doubles. nbody's 95 = 75 field stores + 20 from `Math.sqrt`
(next step).

## Step 3: Our compiled code

### What I did

```sh
npm run -s js -- mid $S/nbody.js advance --whole -O --profile $S/nbody.profile.json     # 13 732 lines, every region
npm run -s js -- mid $S/strbuild.js build --whole -O --profile $S/strbuild.profile.json
npm run -s js -- mid $S/numstr.js run --whole -O --profile $S/numstr.profile.json
npm run -s js -- mid $S/sched.js Scheduler.schedule --whole -O --profile $S/sched.profile.json
npm run -s js -- asm $S/numstr.js Float64ToString --whole --profile $S/numstr.profile.json   # also Int32ToString
npm run -s js -- asm $S/strsearch.js StringPrototypeIndexOf --whole
```

Excerpts and counts: `sources/03-ours-excerpts.txt`.

### Output (abridged; the file has it verbatim)

- `advance#direct` calls: 72 `WriteBarrier`, 64 `AllocateRawSlow`, 51 `LoadICMiss`, 22 `ToNumber`, 18 `StoreICMiss`,
  6 `JSGetKeyed`, 6 `GenericAdd`, 2 `CallFunction` (all regions, speculative and generic). One field store: the
  int32 test, the 16-byte bump allocation with map 89, the IC's map compare and handler decode, `i64.store`, `call
  WriteBarrier`. The `CallFunction` before the speculative region's join is `Math.sqrt`: `d2` boxed and pushed on the
  root stack first.
- `build#direct`: `GenericAdd` and `CallFunction` (String.fromCharCode) on the hot path; `Float64Mod` only in the
  generic region.
- `Scheduler.schedule#direct`: 3 `CallFunction` (the polymorphic `t.run(this)`), a direct `Task.ready#direct`.
- x86-64: `Float64ToString` 1429 lines, 37 `div`, 65 `imul`/`mul`; `Int32ToString` 104 lines, 2 `div`.
- `StringPrototypeIndexOf`'s inner loop (labels `.L__ctkw_f256_39` to `_49`) loads each string's map and instance type
  for every character compared.

### What I learned

Besides field and element stores, the kernels pay for calls of built-ins through `CallFunction` (Math.sqrt,
String.fromCharCode, String, Number, parseInt, the String.prototype methods): §5 of the design. mid reduces only
divisions by powers of two (`simplify.ts:433-450`), which explains the `div` instructions.

## Step 4: V8, with trace-repl

### What I did

Captures under node 22.23.5 (trace-repl found `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`): nbody N = 2000,
arrays 20, strsearch 2500, strbuild 300, numstr 5000, each `trace-repl capture K-N.js --variant K --keep program -o
cap-K`, all exit 0. Then queries through `trace-repl serve` / `open` / `eval`. Made reproducible as
`scripts/02-v8-evidence.sh OUT_DIR`, whose output is `sources/02-v8-evidence.txt`.

### What failed

- `q.run(v.function("run").stages("turbofan")…)` on nbody: `QueryError: [absent] run was not compiled by TurboFan in
  nbody`. The compile events showed `advance` was the one compiled; the queries use it.
- The histogram cells first returned `["build: undefined", "hash: undefined"]`: an arrow function with a block body
  and no `return`. Fixed.
- strsearch: the compile list was empty; `events("tier").select("function","from","to")` failed with `QueryError:
  [unknownField] event field "from" is unknown. Valid: compile, function, kind, ms, ref, site, time, type, variant`.
  Selected `function`, `type` instead: `run` stays in the interpreter.
- Stopping the servers with `pkill -f 'trace-repl serve --archive /tmp/claude-1000/…'` killed the shell running it
  (exit 144): the pattern matched its own command line. Stopped them with `pgrep -f '^trace-repl serve'` and `kill`.
- `scripts/02-v8-evidence.sh`'s first run: `line 7: cd: ttmp/…/scripts: No such file or directory`: it computed its
  own directory after `cd "$out"`. Reordered; the second run exited 0.

### Output (from `sources/02-v8-evidence.txt`)

- nbody `advance`: `75 LoadField, 38 Float64Mul, 18 StoreField, 16 Float64Add, 12 Float64Sub, 6 Call, 6 CheckMaps, …,
  2 Float64Sqrt`; no `Allocate`. Pairs `LoadField[+24]` / `LoadField[+8]` and `LoadField[+off]` / `StoreField[+8]`;
  `CheckMaps[TryMigrateInstance, 0x3a99e5d8, …]`. Body's map events: `SlowToFast@2`, seven `Transition` (x … mass),
  seven `Deprecate@2`, seven `Transition` again.
- arrays: `sieve` `StoreElement[tagged base, 16, Signed32, kRepTaggedSigned|kTypeInt32, NoWriteBarrier]`; `sums`
  `LoadElement`/`StoreElement[…, kRepFloat64|kTypeNumber, …]`; keyed feedback MONOMORPHIC.
- strsearch: tier events end with `run first-execution`, `text baseline`.
- strbuild `build`: `2 StringConcat, 2 StringFromSingleCharCode, 2 Int32MulHigh`, no call but stack checks.
- numstr `run` (OSR): `1 NumberToString`, `1 StringToNumber`, `4 StringCharCodeAt` (digits inlined).

## Step 5: V8's sources

### What I did

`~/.cache/ctk-js/v8-12.4.254.21/flag-definitions.h` (a partial local copy of V8's sources): line 849
`DEFINE_BOOL(unbox_double_arrays, true, "automatically unbox arrays of doubles")`; `grep unbox_double_fields` finds
nothing. The rest fetched from `raw.githubusercontent.com/v8/v8/12.4.254.21/…` through a web-fetch agent, asked for
verbatim quotes.

### What failed

`src/objects/representation.h` returned 404 at that tag; `Representation` is in `src/objects/property-details.h`,
which was then fetched.

### Output (quotes as returned)

- `property-details.h`, `MightCauseMapDeprecation`: "// HeapObject to tagged representation change can be done
  in-place. // Boxed double to tagged transition is always done in-place." … "// None to double and smi to double
  representation changes require // deprecation, because doubles might require box allocation, see //
  CanBeInPlaceChangedTo()."
- `accessor-assembler.cc`: load, `*var_double_value = LoadHeapNumberValue(CAST(value));` then
  `exit_point->Return(AllocateHeapNumberWithValue(var_double_value->value()));`; store into an existing field,
  `TNode<HeapNumber> heap_number = CAST(LoadObjectField(object, field_offset)); StoreHeapNumberValue(heap_number,
  double_value);`; transitioning store, `AllocateHeapNumberWithValue(double_value)` before `StoreMap`, and the comment
  "Allocate mutable heap number before extending properties backing store …".
- `elements-kind.cc`: `kFastElementsKindSequence = { PACKED_SMI_ELEMENTS, HOLEY_SMI_ELEMENTS, PACKED_DOUBLE_ELEMENTS,
  HOLEY_DOUBLE_ELEMENTS, PACKED_ELEMENTS, HOLEY_ELEMENTS }` and `IsMoreGeneralElementsKindTransition`'s switch (from
  PACKED_DOUBLE: anything but PACKED_SMI, HOLEY_SMI, PACKED_DOUBLE; from HOLEY_DOUBLE: PACKED or HOLEY). The enum order
  in `elements-kind.h`: PACKED_SMI, HOLEY_SMI, PACKED, HOLEY, PACKED_DOUBLE, HOLEY_DOUBLE.
- `globals.h`: `kHoleNanUpper32 = 0xFFF7FFFF`, `kHoleNanLower32 = 0xFFF7FFFF` (MIPS64 before r6 differs);
  `fixed-array-inl.h`: `set` replaces a NaN by `std::numeric_limits<double>::quiet_NaN()`, `is_the_hole` compares the
  bits with `kHoleNanInt64`.
- `string-search.h`: `kBMMinPatternLength = 7`; a one-character pattern `SingleCharSearch` (memchr), shorter ones
  `LinearSearch`, longer `InitialSearch` switching to Boyer-Moore-Horspool and Boyer-Moore by a `badness` counter.
- `string.h`: `ConsString::kMinLength = 13`. `conversions.cc` `DoubleToCString`: an `IsInt32Double` fast path, else
  `DoubleToAscii(v, DTOA_SHORTEST, …)`; `dtoa.cc`: `FastDtoa`, then "If the fast dtoa didn't succeed use the slower
  bignum version", `BignumDtoa`.

## Step 6: The division constants checked

### What I did

```sh
node -e '… 5e7 random uint32 n and the boundaries 0, 99, 100, 4294967295, 4294967200, 4294967199:
         (BigInt(n) * 0x51EB851Fn) >> 37n == floor(n / 100);
         2e6 random uint64 x and 2^64 - 1: ((x * 0xCCCCCCCCCCCCCCCDn) >> 64n) >> 3n == x / 10n'
```

### Output

`div100 mismatches 0 div10 mismatches 0`.

## Step 7: The design document

### What I did

Wrote `design-doc/01-unboxed-doubles-in-object-fields-and-array-elements-and-string-fast-paths.md`: the evidence
(§2), double fields as owned boxes with in-place generalization (§3, D1), V8's six fast elements kinds (§4, D2), known
built-ins called directly (§5, D3), strings (§6, D4-D6), invariants and tests (§7), seven phases with estimated
effects (§8), what reaches outside apps/js (§9: nothing required), questions Q1-Q9 with recommendations (§10).

### What was tricky

- The brief's "V8 keeps double fields unboxed (… MutableHeapNumber/in-place double fields)": V8 12.4 has no unboxed
  double fields; its double fields hold a HeapNumber box written in place, and its load IC copies. The design follows
  that, and the evidence is in Step 5.
- Smi → Double: V8 deprecates maps (seen in nbody's map log). Letting a Double slot hold a Smi makes that change a
  store, with no deprecation.
- A box must never be handed out: the reason for copying loads, the "one reference per box" verifier rule, and Q2 (code
  without a profile copies on every load of a double field).

### What should be done in the future

The user's answers to Q1-Q9; then the build, phase 0 (the timing before) first.

### Commits

The design doc, this diary, `scripts/01-alloc-count.ts`, `scripts/02-v8-evidence.sh` and `sources/01-03`: one commit
on `ctk-js-015/doubles-strings` (its hash in the final report and the changelog).
