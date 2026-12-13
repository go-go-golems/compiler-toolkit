---
Title: Why Acorn's map checks fail
Ticket: CTK-JS-023
Status: active
Topics: [js]
DocType: design-doc
Summary: A dictionary prototype held the expected parser methods. Validation rejected their storage mode.
---

# Why Acorn's map checks fail

Acorn installs getters on its parser prototype before it adds most of its methods. Our runtime moves that prototype's named properties into a dictionary. The compiler expects to reuse a method it saw there during training. Until 31158ed, the runtime rejected every such lookup as soon as it found the name in a dictionary. The parser's own fields were in the expected places.

## One call, starting with the smallest example

A **map** is the runtime description of an object's shape. For an object with fast properties it tells the runtime where the fields are, how to read them and which object is its prototype. In dictionary mode, names and values live together in a table on the object. The map alone no longer identifies the entries.

Here is `scripts/14-prototype.js`. Ten calls reach the compiler's threshold for specialization (`apps/js/src/narrow.ts:33,120`). Returning the method separates the lookup from inlining the call.

~~~js
function P() {}
Object.defineProperty(P.prototype, "x", {get: function() {}});
P.prototype.m = function m() { return 1; };
P.prototype.read = function read() { return this.m; };
var p = new P();
for (var i = 0; i < 10; i++) console.log(p.read()());
~~~

A **claim** lists the facts a compiled function needs about one profiled receiver shape. Here `read` needs the inherited property `m` to contain a closure of the trained function. A **map cell** caches a map that passed validation, the relevant prototype version (the **epoch**) and any values the compiled code will reuse. A **bailout** transfers execution to generic code at a saved point when a check fails. The next call tries specialization again.

The instrumented run printed ten ones and the following diagnostics. The receiver has zero fields and four available slots. There is no field offset to get wrong. The method matched, yet every call exited.

~~~text
claim 5 read m7 [{"key":"m","kind":"const","fn":"m"}]
dictionary 5 m 0 4 1 matching
rejected 5 10
bailout read#51ab73a5a346@0 check_maps x10
~~~

### From Acorn source to the failed test

Line numbers in this section refer to e2166f1, the branch base. The generated input is `scripts/pinned/acorn-parse8.js`. At lines 4886–4888, `pp.fullCharCodeAtPos` returns `this.fullCharCodeAt(this.pos)`. The first bytecode loads the method. The second named load, at offset 5, reads the position. The call is at 10.

1. The constructor initializes the instance at lines 438–490. The separate object `Parser.prototype` starts as a plain object with a constructor property (`runtime/objects.rtq:460–470`, paths relative to `apps/js`). Line 586 calls `Object.defineProperties` with the getters. Even one named accessor goes through `objectlib.rtq:256` and `objects.rtq:715–720` to `NormalizeProperties` in `maps.rtq:553–588`. Line 4878 then assigns `fullCharCodeAt` into the dictionary (`maps.rtq:476–482`). This happens independently of the limit on fast fields.
2. Both loads saw one receiver path during training, 28,386 times each. Path m284 describes an instance made by Parser2 with 35 properties. The recorder retained the inherited method's function key `pp.fullCharCodeAt#8fa34df56528` (`src/profile.ts:815`). `planOf` accepts a known inherited function (`src/whole.ts:298–306`). It does not require a fast holder. Inlining and splitting group all assumptions about m284 in this function into one claim (`src/access.ts:48–57,70–72`). `mapCells` encodes the function as its SharedFunctionInfo, the shared identity of the code behind the closure (`src/whole.ts:1437–1442`).
3. At offset 0, `lowerCheckMaps` compares the receiver's map with the cell and checks the epoch for inherited constants (`src/ics.ts:714–730`). Cell 4605 starts empty. `FillMapCell` tries to validate the actual map (`runtime/ics.rtq:787–821`). The profile ID is local to training. It is never compared to a runtime pointer.
4. The receiver passes the dictionary test and has no own `fullCharCodeAt`. The first claim entry is the inherited method. In `PrototypeConstant`, `MapIsDictionary(hm)` is true **on the holder** and `DictionaryFind(h.properties, key) >= 0` is true (`ics.rtq:653–656`). The helper returns the hole, the runtime's missing-value sentinel. The exact false return is `if (v == TheHoleConstant()) return false` in `ValidateClaim` at 759–763. No alternative cell exists. The fill returns −1 and the caller bails out. The cell stays empty.

| Fact | Compiled assumption | First observed validation |
|---|---|---|
| Receiver | m284, fast instance, no own method | Fast instance, 35 fields, inherited method |
| Storage | 32 in-object slots, three overflow | 32 slots, three overflow |
| pos | Field 9, byte 96, Double | Handler 24608 = (96 shifted left 8) + 32, exactly as predicted |
| input from inlining | Field 6, byte 72, Tagged, handler 18432 | Later accepted by the fixed validator |
| fullCharCodeAt | Data function with the trained shared identity, old validator required fast field | Matching data function in the prototype dictionary, no fixed field offset |
| Epoch | Cell starts at zero, must match after fill | 233 at first rejection, no successful fill to invalidate |

See `sources/acorn-before.txt:4,142`, `sources/dictionary.tsv:101`, `src/layout.ts:142–185`, `runtime/objects.rtq:474–499` and `runtime/ics.rtq:106–117`. The diagnostic read of pos is independent of the old validation loop, which stopped at the method.

## How much of the census this explains

The first method checked can come from an inlined callee. For example, `eat` begins by reading its own `type` and calls `next` only on equality (input lines 614–620). Its combined claim starts with `nextToken`, so even the unequal case can exit before the comparison.

| Function | Offset | First rejected method | One parse | Eight parses |
|---|---:|---|---:|---:|
| pp.fullCharCodeAtPos | 0 | fullCharCodeAt | 165,604 | 1,324,832 |
| pp$9.eat | 0 | nextToken | 107,693 | 861,544 |
| pp.skipSpace | 0 | skipBlockComment | 42,336 | 338,688 |
| pp.finishToken | 0 | updateContext | 42,336 | 338,688 |
| pp.readToken | 3 | getTokenFromCode | 42,334 | 338,672 |
| pp.next | 4 | nextToken | 37,449 | 299,592 |
| pp.next | 53 | nextToken | 4,886 | 39,088 |

The six specified sites total **3,502,016**. Including the other entry to the same check in next gives 3,541,104. See `sources/acorn-before.txt:1–6,24,138–145`. Across the parser, 114 cells for m284 and one for the partially constructed parser m323 rejected **768,884** times in one parse. Every recorded first hit matched the expected function. Script 15 counts the actual rejection in the unused constant slot of each failing cell. It records first-hit metadata once and dumps the counts at exit. A successful fill would overwrite the counter, so this measures persistent rejection.

The eight-parse attribution is **6,151,072 of 6,224,166 (98.83%)**, inferred from those counters. I matched all 179 bailout sites against CTK-JS-022's `sources/03-bailout-census-osr.txt:74–253`. Exactly 175 scale by eight. The four exceptions, with counts 1, 1, 6 and 38, stay fixed and are outside the parser cells. Thus the total is (778,061 − 46) × 8 + 46. The independent eight-parse Callgrind count of 6,151,900 fills includes 828 other attempts. Guard names alone undercount the problem because a failed dispatch can resume at a deopt or store site.

## One call in V8

I used one trace-repl archive per function. The original eight parses provide a stable receiver. To see a real mismatch in the same process, script 17 creates one more parser **after** the checksum, adds an own property and parses the same input with it. This deliberately changes the receiver map without changing the method. Neither measurement script runs this extra parse.

V8 records the maps seen by each property load and the targets seen by each call. Monomorphic means one observed case and polymorphic means several. TurboFan, V8's optimizing compiler, uses these observations to choose guards. In the last available graph phase, V8.TFEarlyOptimization, both functions have a single CheckMaps node for the receiver.

- In `pp.fullCharCodeAtPos`, slots 0 and 2 start monomorphic and slot 4 calls one function. CheckMaps 33 at bytecode 0 accepts one map. TurboFan uses the known function (HeapConstant 34), loads pos at 5 and inlines fullCharCodeAt. The source call at 10 needs no second receiver check. The changed parser causes an eager wrong-map deoptimization at offset 0 in compilation 2. Execution returns to less specialized code, both load slots become polymorphic and the call stays monomorphic. Compilation 97 still has one CheckMaps node, now accepting two maps.
- In `pp$9.eat`, slots 0 and 3 start monomorphic. CheckMaps 42 guards the load of type at 0. The strict comparison at 7 becomes Word64Equal. On equality V8 uses the known next function at 12 and calls it at 17. It does not inline next in these graphs. Compilation 0 exits on the new map at 0. Both loads become polymorphic, the comparison still sees receivers and call slot 5 stays monomorphic. Compilation 95 accepts both maps with one check.

See `sources/mismatch.txt:1–12,13–24` for the feedback snapshots, deoptimizations, constants and map sets. `sources/pp.fullCharCodeAtPos.json:1` and `sources/pp$9.eat.json:1` join the last graphs to the bytecodes. Node IDs and map references are local to a compilation. The count of accepted maps is the useful comparison. V8 handled a genuine second shape. Our recurring failure required only one.

## Decision and safety

Accept a matching inherited data function on a marked, non-global dictionary prototype. This uses the existing map cell and epoch. It applies to named prototype constants from the current whole-program compiler. Dictionary **receivers**, accessors, unknown targets, mismatched functions and unmarked chains still cannot establish that constant. The profile identifies code, not a particular closure. The cell stores the real closure so the captured environment comes from the live object.

In 31158ed, `runtime/ics.rtq:645–675` uses LookupOwn, OwnDetails and OwnRawValue. No getter runs during validation. Fast descriptors still need an immutable field. On a successful fill, later calls compare map and epoch and load the cached value. The global object is excluded because global stores can bypass ordinary property assignment. The fast store handler already excludes prototype and dictionary maps (`ics.rtq:431–444`).

The smallest unsafe change would accept the dictionary hit without accounting for assignment. Replacing a value leaves the dictionary shape unchanged. `runtime/objects.rtq:356–368` now increments the epoch before overwriting a function on a marked dictionary object. This also handles a different closure with the same code. It can invalidate unrelated cells and even a same-value write, a conservative cost of the existing shared epoch. Redefinition already calls SetDictionaryDetails (`objects.rtq:371–375,714,758`, `objectlib.rtq:369–371`). Addition, deletion and prototype changes already invalidate shape dependencies.

| Alternative | Decision |
|---|---|
| Correct the layout prediction | Handler 24608 is already right. No receiver offset can establish the inherited method. |
| Record physical layout in training | Requires new profile data and still needs runtime validation. The existing profile already identifies the right method. |
| Avoid checks after repeated failures | Could save the validation cost by staying generic. It would also give up the now-valid fields and calls, and needs a policy for retrying. |
| Enter a wider version on the next call (CTK-JS-022 §5.5) | Useful for genuinely different maps. A second version using this validator would reject the very same holder. |

The regression in `apps/js/test/dictionary-method.test.ts:6–29` trains on the stable method, reads it ten times, replaces it by ordinary assignment and reads it again. Output must be `10 2`. Before the fix all eleven reads exited. Afterward only the replacement did. The output assertion catches reuse of a stale function even if the count looks good.

## Reproduction

Run from the root. Use script 01 through 02 with the previous pinned profile JSONs moved aside once, then reuse the regenerated profiles for both revisions. The base is e2166f1 with the ticket scripts from this follow-up. The CLI in `src/cli.ts:106–125` defaults to a different bytecode producer from the trainer. Script 06 now specifies --v8 to match script 02. Otherwise the function keys miss and an empty bailout log can look like success.

~~~sh
t=ttmp/2026/12/11/CTK-JS-023--v8-comparison-for-react-ssr-and-acorn
s=$t/scripts
batch bash "$s/02-count.sh" acorn-parse 8
batch bash "$s/02-count.sh" react-ssr 6
# Diagnostic base run only, with a clean apps/js
python3 "$s/15-observe.py"
git diff -- apps/js >"$s/pinned/observe.patch"
batch bash "$s/16-repro.sh"
batch bash "$s/06-bail.sh" acorn-parse
mv "$t/sources/acorn-parse.bail.txt" "$s/pinned/before.txt"
git apply -R "$s/pinned/observe.patch"
~~~

Script 17 runs 05 in the foreground. Run the corresponding 09 query from a second shell when ready, then stop the foreground server with Ctrl-C before the next capture. Use fresh archive paths for a rerun.

~~~sh
batch bash "$s/17-mismatch.sh" pp.fullCharCodeAtPos 39234
bash "$s/09-query.sh" 39234 pp.fullCharCodeAtPos
batch bash "$s/17-mismatch.sh" 'pp$9.eat' 39235
bash "$s/09-query.sh" 39235 'pp$9.eat'
python3 "$s/18-evidence.py"
# On 31158ed, without the diagnostic edits
batch bash "$s/06-bail.sh" acorn-parse
batch bash "$s/02-count.sh" acorn-parse 8
batch bash "$s/02-count.sh" react-ssr 6
~~~

## Results

The native builds use a fresh profile per workload on the branch base, shared across the pair. Script 01 trained Acorn on two parses of React production and React on two renders of 50 rows. Script 02 counts the entire x86-64 process in Callgrind Ir, including startup and the final checksum. Script 06 counts exits separately. The diagnostic edits ran only during diagnosis and the before exit count. All counted programs matched Node stdout, including the Acorn AST counts and React's `51078 891038458`.

| Measure | e2166f1 | 31158ed | Change |
|---|---:|---:|---:|
| Acorn bailouts, one parse | 778,061 | 18,408 | −97.63% |
| Acorn instructions, eight parses | 14,113,515,533 | 7,358,690,794 | −47.86% |
| React SSR instructions, six renders | 688,435,656 | 688,444,906 | +0.00134% |

No original check in the six functions appears in `sources/acorn-parse.bail.txt`. The reduction is 759,653 exits, fewer than the 768,884 rejections removed. Specialization reaches other guards, including 385 deoptimizations in skipSpace at 245. Only 963 remaining exits carry the check_maps label. The largest remaining site is readWord's keyed load at 40, with 5,659 exits (line 56).

The saved Callgrind files in `scripts/pinned` use suffix .cg.before and .cg. Script 07's edge and self accounting shows Acorn fills falling from 6,151,900 to 8,347. The direct bodies of fullCharCodeAtPos and eat now call FillMapCell once and four times respectively. FillMapCell self cost fell from 3,899,719,508 to 2,466,843 instructions. The total saving is larger because code following the guard now runs specialized too. CallFunction self alone fell by 287,052,281.

React did get slightly more expensive by **9,250 instructions**. Its fill count stayed at 87. The self changes were +6,450 in DefineDataProperty, +3,081 in SetOwnRawValue, +7 in FillMapCell and −288 in SetProperty. The additional write check protects against stale closures. I would keep it. These are single instruction counts and establish no wall-time change.

The focused test and both related map files passed, 14 tests total. I ran the focused file separately before and after the change, followed by the two existing files.

~~~sh
batch env TMPDIR="$(realpath "$s/pinned")" node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=1 apps/js/test/dictionary-method.test.ts
batch env TMPDIR="$(realpath "$s/pinned")" node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=1 apps/js/test/maps-1.test.ts apps/js/test/maps-2.test.ts
~~~

## Wall time against Node

The follow-up timing request r4695 ran commit 113a75d on uu against Node 22.23.5. These are medians of three whole-process runs, including startup. All outputs matched. See the [benchmark report](../sources/timing/js023-map-checks.md) and [CSV](../sources/timing/js023-map-checks.csv).

| Workload | Node | Native PGO | Native time / Node time |
|---|---:|---:|---:|
| Acorn, eight parses | 419.96 ms | 806.85 ms | 1.9212× |
| React SSR, 200 renders | 343.79 ms | 2,012.15 ms | 5.8528× |

CTK-JS-026's earlier run on uu (js026-p.csv) measured 1,567.56 ms for native Acorn and 1,989.43 ms for native React. Native Acorn took 48.5% less time in the new run. Native React took 1.1% longer, while Node's React median fell from 360.20 to 343.79 ms. These are separate runs, so the React difference cannot be attributed to the patch alone. The direct ratios in the table use Node measured alongside each workload.

~~~sh
batch env OUT="$(realpath "$t")/sources/timing" tools/bench-js/uu.sh js023-map-checks --workloads acorn-parse,react-ssr --builds node,ours-pgo --rounds 3
~~~

## Later

- Investigate readWord's keyed load separately. It accounts for more remaining exits than all residual check_maps sites together.
- Consider wider versions only where multiple real shapes are observed. These measurements do not establish a benefit for that mechanism.
- Leave cross-engine gates to the coordinator. This comparison covers native x86-64 only.
