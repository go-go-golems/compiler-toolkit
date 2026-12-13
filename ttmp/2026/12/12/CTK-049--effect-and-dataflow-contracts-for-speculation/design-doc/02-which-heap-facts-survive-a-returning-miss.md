---
Title: Which heap facts survive a returning miss
Ticket: CTK-049
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/maps.ts
      Note: Implementation under review
ExternalSources: []
Summary: "Keyed lowering and load elimination now share a bailout decision. Two late projections check the original heap effect before introducing a returning call."
LastUpdated: 2026-12-12T15:58:42.051332222-05:00
WhatFor: "Implementation decisions, worked examples and validation for CTK-049."
WhenToUse: "Before extending this compiler transformation or interpreting its measurements."
---

# Which heap facts survive a returning miss

A JavaScript compiler can read the same property twice and reuse the first result when it proves there was no intervening change. The proof depends on every execution path reaching the second read. A transformation applied after that proof has been used must respect the original assumptions about the effects of a failed check.

CTK-049 gives the typed JavaScript compiler a common decision about keyed misses and the conditions under which a later optimization can introduce an arbitrary returning call. The implementation is in `0b9cfe0`. It uses an existing analysis rather than introducing another effect system. The key result is a constraint on **when** an optimization may be applied.

## 1. An observable counterexample

The native fixture in `scripts/miss.js` evaluates a property inside an enumeration. Its essential operations are shown here.

```js
var other = {x: 1}
var alias = other
var props = { get a() { alias.x++; return 42 } }
for (var k in props) {
  var before = other.x
  var value = props[k]
  var after = other.x
}
```

The first load returns 1, the middle load calls the getter and returns 42, and the second load returns 2. Replacing the second load with `before` produces the wrong result. The fact that `props` and `other` are distinct objects does not help. The getter has access to a reference stored elsewhere. A compiler can often prove two objects have different layouts without proving that a call cannot affect both.

Now consider the optimized implementation of a keyed load. A direct, checked access may read an array element without executing JavaScript. On failure, the compiler can transfer to a general implementation and discard the current optimized continuation. It can also execute a general lookup and return to the optimized program. The two choices have different implications for the second field read.

```mermaid
flowchart TD
  X["Read other.x and record the value"] --> G{"Checked read succeeds?"}
  G -->|yes| D["Read the field without calling JS"]
  D --> J["Optimized join"]
  G -->|terminal miss| B["Resume in general code with live values"]
  G -->|returning miss| C["General lookup can run a getter"]
  C -->|normal return| K["Discard incoming mutable facts"]
  K --> J
  C -->|throw| H["Transfer to the handler"]
  J --> Y["Read other.x again or reuse the proved value"]
```

The two miss edges in the diagram represent alternative implementations. A terminal miss may still run a getter in general code. Its effects cannot reach the optimized join through that exit. The general implementation must compute its own second read. In the returning implementation, the getter can reach the optimized join after changing the field.

## 2. Where CTK makes the decision

`apps/js/src/whole.ts` translates JavaScript to TJS. Feedback can justify a specialized keyed access. For a qualifying site the compiler attaches a bailout state and marks the keyed operation with `bail`. The state describes where execution can resume and which values to supply. Other keyed operations may invoke the general runtime on a miss. A profile alone cannot rule out a new key or a getter.

After translation, inlining and virtualization, `splitAccesses` in `apps/js/src/access.ts` expresses selected named accesses as shape checks and field operations. The following load elimination pass in `apps/js/src/maps.ts` maintains facts about receiver shapes, previously loaded fields and constants. A field fact identifies the receiver, storage position and representation. A store invalidates fields that might alias the written position. A general JavaScript call discards the state. At a join, a field value is known only if the incoming paths agree.

The dataflow operation can be written in simplified form as follows.

```text
for each block in forward order
    state = facts common to the incoming paths
    account for stores, transitions and unknown calls on loop backedges
    for each instruction
        if an identical field value is known, replace this load
        if a field is newly loaded, remember its result
        if the instruction may call unknown JS and return, discard mutable facts
    send the resulting state to each ordinary successor
```

The real implementation also tracks shape sets, specialized dispatch edges, loop hoisting and receiver conversions. The relevant sections are `meet`, `effectOf`, `eliminateLoads` and `hoistInvariants`. The optimization can delete the redundant instruction immediately. A later pass cannot recreate it by marking its replacement with a stronger effect or invalidating a cached graph traversal. The original instruction and its users have already changed.

## 3. One test for continuation behavior

Previously the analysis, the JavaScript lowering and a project-specific selector each interpreted keyed bailout information independently. `keyedBailout(v)` now supplies the original state to both `effectOf` and `lowerWholeBody`. It applies to TJS keyed loads and stores. With the bailout marker present the final operand must be the corresponding `bailout_state`. A missing state is detected there with the operation name and the message `missing bailout state`. With no marker the ordinary returning implementation remains available.

The result has a narrow meaning. The hit and terminal miss do not invalidate the named-field facts tracked by this analysis. This does not authorize ignoring element writes, length changes, allocation, GC liveness, or exceptions in another analysis.

A second function, `allowsReturningCall(v)`, asks whether the original instruction already caused the heap analysis to discard incoming facts. It is a prerequisite for a late replacement that can execute arbitrary JavaScript and return. It does not prove equivalent evaluation order, correct arguments or exception handling. Those remain the responsibility of the selector and helper.

Two projections use this decision.

- `apps/js/src/ssr-indexed.ts` recognizes a key from `ForInNext` on the same receiver. The local graph checks the relationship between the name, enumeration position and object. A returning access may become `SSRGetEnumerated`. An existing terminal bailout stays in place with its original state.
- `apps/js/src/ssr-ir.ts` substitutes a guarded enumeration helper at a `ForInEnumerate` call. The local proof checks that it computes one list on the original parameter and returns exactly that list. The shared predicate also requires that heap facts were already discarded at the original call.

The simplest alternative is to hard-code the exclusion at each selector. That leaves the selector's assumption able to drift from the analysis. Moving every project selection earlier would require checking its interactions with access splitting and other transformations. The common predicate handles the present need while preserving the existing order. A future optimization that specifically requires a returning replacement for a terminal operation must move before the affected proof or provide a terminal implementation.

## 4. A second application to array append

The output experiment in `apps/js/src/ssr-output.ts` validates a plan consisting of a guarded reservation, copying the arguments and publishing the new length. It changes a retained indirect entry for the original push builtin. The fallback still calls the original implementation directly. The caller continues to make a JavaScript call. Its incoming heap facts were already discarded.

The fast implementation in `apps/js/runtime/ssr-output.rtq` checks the receiver layout and prototypes. A general receiver can have a setter at the next index. That setter can change a different object before the push returns. Our native fixture assigns `Array.prototype.push` to an object with a setter at index zero. The setter increments a field of the argument.

| Case | Before `x` | After `x` | Returned length | Observed length |
|---|---:|---:|---:|---:|
| Packed array | 3 | 3 | 1 | 1 |
| Receiver with setter | 3 | 4 | 1 | 1 |

The same return value and length can therefore conceal a wrong transformation. Testing the changed field is necessary. The successful fast append may allocate and update element storage even when it leaves an unrelated named field alone. A separate analysis would need to prove that the setter path cannot return to a particular continuation before preserving that field fact.

## 5. Measuring the cost of conservative invalidation

`apps/js/test/map-effects.test.ts` constructs four small TJS graphs. Each reads `other.x`, takes one of two paths and reads the field again at their common successor. A comparison uses both values. This keeps the loads live until the analysis decides whether they are equal. The terminal arm provides a genuine resume target and tagged block arguments. The returning append uses the indirect JavaScript call convention.

| Arm being studied | Original field loads | Removed | Left in optimized graph | Indexed replacement |
|---|---:|---:|---:|---|
| No intervening computation | 2 | 1 | 1 | No |
| Keyed read with a terminal bailout | 2 | 1 | 1 | No |
| Keyed read with a returning getter | 2 | 0 | 2 | Yes |
| General append call | 2 | 0 | 2 | No |

Conservative invalidation costs one additional field load in this graph when the returning helper happens to leave the field unchanged. On the aliasing example that second load is required. This is a count of IR operations for a specific join. It does not imply a measured percentage of renderer time.

The native source check selected one indexed site and one output table entry. `sources/miss.txt` records the output. The first getter changed 1 to 2, an unrelated receiver kept its value 8 while the getter ran again, and a plain field access retained 3. The getter counter progressed from 1 to 2 and stayed at 2. The append results above followed. The native program and Node agreed on the entire output.

```sh
D=ttmp/2026/12/12
E=$(echo "$D"/CTK-049--*)
J=$(echo "$D"/CTK-JS-040--*)
batch bash "$J/scripts/02-test.sh" apps/js/test/map-effects.test.ts
mkdir -p "$J/scripts/work"
batch env TMPDIR="$(realpath "$J/scripts/work")" TK_CHECKS=1 node --conditions=ctk-source --stack-size=4000 "$E/scripts/01-miss.ts"
```

## 6. Decision and limits

Keep the terminal continuation for an already specialized load. Allow the existing guarded helper where an arbitrary returning call was already permitted. Use the application's interpretation of heap effects for this decision. Mid receives lower-level operations after the JavaScript optimizer has used its knowledge of receiver layouts and getters. Moving this check there would be too late to protect a removed load.

The benchmark retained the same 14 indexed selections and one output selection when enabling the new string guard. Both benchmark variants include these effect checks. No independent speedup is assigned to CTK-049.

## Later

- Measure frequency and cost before attempting to preserve unrelated fields across a returning append.
- For a new terminal enumeration helper, keep its miss outside the optimized join and verify the original resume values.
- A richer cross-language effect description needs another frontend with the same obligations. The toolkit's existing dataflow machinery is sufficient for this case.
