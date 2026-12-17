---
Title: Keeping common Lisp reads and calls in generated code
Ticket: CTK-CL-PERF-09
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/native-arithmetic.ts
      Note: Case-sensitive character guards in ordinary, loop and packed paths
    - Path: repo://apps/common-lisp/src/world/native-mid.ts
      Note: Generate guarded paths and preserve the original request
    - Path: repo://apps/common-lisp/src/world/native-reads.ts
      Note: Inputs, evidence lanes, shape checks and nested projections
    - Path: repo://apps/common-lisp/src/world/native-sites.ts
      Note: Recognize and verify specialized operations
    - Path: repo://apps/common-lisp/src/world/native-stack-mid.ts
      Note: Handle primitive operations with suspended callers
    - Path: repo://apps/common-lisp/src/world/native-transfer.ts
      Note: Determine the state demanded before a service
    - Path: repo://apps/common-lisp/src/world/primitives.ts
      Note: Reference semantics of list operations
    - Path: repo://apps/common-lisp/test/native-reads.test.ts
      Note: Native and WebAssembly behavior, diagnostics and negative cases
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Enforce bounded memory access by generated code
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/02-drive.py
      Note: Matched crossover and operation counts
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/03-summary.py
      Note: Audit and summarize paired workers
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/07-worker.mjs
      Note: First-report and nested backend timing intervals
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/09-evidence.py
      Note: Offline audit of checked-in worker tables and guard counts
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/05-paired.tsv
      Note: Slowdown against VM and reduction over the prior operator set
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/06-checkpoint.log
      Note: Common Lisp workspace milestone on both machine targets
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/08-paired.tsv
      Note: First-use cost of the new guards on a restored image
ExternalSources: []
Summary: Design and validate guarded native operations against the sustained Common Lisp report workload.
LastUpdated: 2026-12-16T21:53:33.562582-05:00
WhatFor: Connect a measured primitive call to verified bytecode, generated Mid, packed suspension and application performance.
WhenToUse: Read before selecting, implementing or reviewing an operation family in CTK-CL-PERF-09.
---

# Keeping common Lisp reads and calls in generated code

**Result.** Case-sensitive character relations and guarded simple string and vector reads removed 673 runtime calls per report in the measured library selection. The median elapsed time for 1,000 verified reports fell from 13.239 to 11.704 seconds. The VM completed the same work in 9.639 seconds. Keep the new operators available to selected native code and retain explicit deployment decisions.

Sections 1–3 introduce the application, compiler and runtime contracts. Sections 4–6 explain the design options, implementation procedure and reproduction protocol. Sections 7–9 record the code, experiments, limitations and adoption decision.

## 1. The question and the unit of work

An ordinary call to `CAR` can cost considerably more than reading one field. The caller may have entered generated machine code, created several additional Lisp activations, and suspended each caller while its callee runs. To ask the Lisp runtime for that field, the compiler may have to expose every activation, including the location where each caller will resume. Reducing the duration of the field read alone cannot remove this cost.

This guide starts with a reproducible result, traces the compiler and runtime responsible for it, and describes how to select and implement a sound optimization. The application target is one complete `REPORT` request from the event-report service, including its calls into libraries. The compiler feature must work on arbitrary programs within its stated domain. A service name, input file, library package, or observed answer must never decide the generated semantics.

**Reading the revisions.** The original execution path here describes `23216db`. The implementation record in section 7 starts from `4325d31` and `a56a0ee`. CTK-CL-PERF-07 supplies the sustained measurements. CTK-CL-PERF-08’s application census selects case-sensitive character relations, simple string reads and simple general-vector reads. A control experiment on a recursive function answers a cost question. It cannot select the feature for the application on its own. The final sections separate what the code changed from what clean timing establishes.

### Terms used below

- **CTK** is this Compiler Toolkit repository. Its Common Lisp application includes a bytecode compiler, a virtual machine (VM) and an optional native backend. **SBCL** is Steel Bank Common Lisp, the reference implementation in the earlier service comparison.
- **CL-PPCRE** is the regular-expression library used by the report. Alexandria supplies additional library functions for aggregation. An application request includes execution inside these libraries.
- **IR** means intermediate representation. Core, bytecode and Mid serve different compiler stages. **ABI** means application binary interface. Here it includes how the runtime and generated functions agree on memory lanes, result packets and return points.
- A **guard** is a test that must hold before using a cheaper implementation of an operation. A **projection** copies selected information from the runtime into a bounded region of memory available to a generated function. The generated code rechecks the copied information at the actual call.
- A **program pool** owns the bytecode, Core definitions and literal data for a compilation unit. Calling one eligible function can trigger compilation of its entire pool.

### Trace the request

Start with [parser.lisp](../../../../../../apps/common-lisp/examples/event-report/parser.lisp). The parser expects a line with a timestamp, service, method, path, status and duration. CL-PPCRE supplies a match and a vector of captures. The following code is from the body of `parse-request`.

```lisp
(multiple-value-bind (match fields) (cl-ppcre:scan-to-strings *scanner* line)
  (when match
    (let ((duration (parse-integer (aref fields 2))))
      (make-request :service (aref fields 0)
                    :status (parse-integer (aref fields 1))
                    :duration duration
                    :slow (slow-response-p duration)))))
```

There are three fixed-index reads in the successful branch. The capture vector comes from a library call that produces multiple values. A plan which only accepts a function's first argument misses all three reads. A plan that caches the first successful value at compile time gives incorrect answers on a subsequent line. Each call to `PARSE-INTEGER` can also return control to the runtime before the next read.

[summary.lisp](../../../../../../apps/common-lisp/examples/event-report/summary.lisp) reads the lines and groups requests by service. It computes counts, durations, means and medians, then returns the sorted rows and rejected line numbers as two values. The two values, order within rows, and treatment of rejected inputs are observable. A valid benchmark checks all of them.

```text
REPORT
  summarize
    read-line  ── end of input ──────────────────────────────┐
       │                                                      │
    parse-request                                             │
       ├── scanner → match + fields                           │
       ├── no match → remember rejected line                  │
       └── fields → integer conversion → structure → groups   │
    repeat                                                    │
  sorted keys ←───────────────────────────────────────────────┘
    per group → traverse lists → mean + median
    return packet [rows, rejected]
```

For an application comparison, preserve the scanner, library loading policy, request stream, report format and validation protocol. A dedicated primitive loop is simpler to time, but cannot measure how often compiled code reaches the operation, or how much time is lost elsewhere.

### Establish the cost before changing the compiler

The [sustained service protocol](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/reference/50-measuring-sustained-event-report-service.md) and [worker ranges](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-ranges.tsv) report the following medians across four workers per configuration in run `r11054`. The first timing column is the median of worker medians. Counts are per request except for the links column, which counts linked images per worker. CTK's counters are unavailable on SBCL.

| Configuration | Median ms | VM instruction count | Generated invocations | Words in / out | Links |
| --- | ---: | ---: | ---: | ---: | ---: |
| CTK VM | 14.299 | 25,098.893 | 0 | 0 / 0 | 0 |
| Selective native entry | 15.426 | 23,555.893 | 301 | 577 / 714 | 8 |
| Grouped native entry | 16.042 | 23,555.893 | 301 | 577 / 714 | 4 |
| SBCL | 0.05833 | — | — | — | — |

The native configurations count 1,543 fewer VM instructions per request. In `Machine.drive` this counter increments only in the branch without a linked executable. A native service can still run a machine step, so the difference alone overstates the amount of work removed. They still invoke generated code 301 times. Grouping halves link count with identical reported transfer volume. Neither observation shows that grouping reduces steady-state work. At most 4.89% of elapsed report time in these CTK workers was spent on requests marked with a Lisp collection. Even attributing the entire time of those requests to collection leaves the great majority of the elapsed time unexplained. This does not bound the cost of allocation or the JavaScript collector.

Now compare [four recursive functions](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/24-boundary.lisp) in [run r11047](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-boundary.tsv). Every non-leaf computes `(+ n (recur (1- n)))`. At depth 16 the expected result is 136. The stack configuration here reused the experiment's 8,192-word budget, one 64 KiB page of eight-byte words.

| Leaf expression | Wall µs | Published frames | Generated invocations | Primitive requests | Lisp bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| `0` | 5.73911 | 1 | 1 | 0 | 0 |
| `(car '(0))` | 84.86486 | 17 | 18 | 1 | 0 |
| `(car (nth 0 '((0))))` | 86.76092 | 17 | 19 | 2 | 0 |
| `(car (cons 0 nil))` | 93.02475 | 17 | 19 | 2 | 24 |

In the second row a single primitive request exposes all seventeen frames. The first two rows have no Lisp collection or allocation. The result supports testing whether a read can execute in place. It does not isolate the cost of `CAR` from exit, adoption and resumption, nor establish how often a comparable stack exists in the report. Measure depth, receiver provenance and native coverage in the application before implementing.

### The profile selects indexed reads and character comparisons

PERF-08's x86-64 Gate census `r11137` measured **two** complete reports. Read the [recorded work table](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/01-census-x64.work.txt) and the [per-function target counts](../sources/01-site-summary.tsv). The VM counted 50,388 instruction dispatches, 5,989 host calls and 1,270 frames. Of 43 active functions, two anonymous functions in `/cl-ppcre/repetition-closures.lisp` accounted for 18,936 dispatches, 37.6% of the total. The following source offsets identify this particular census. Do not encode the program IDs in the compiler.

| Unit, local function and source start | Entries | VM instructions | Host calls |
| --- | ---: | ---: | ---: |
| 1561, function 8, offset 32487 | 84 | 11,256 | 1,380 |
| 1553, function 13, offset 7582 | 48 | 7,680 | 912 |

The other major contributors were `/cl-ppcre/closures.lisp` with 12,924 VM instructions and `/cl-ppcre/convert.lisp` with 6,366. The existing application-only entry and group policies left both anonymous functions unchanged. Across the two reports each policy had 47,302 VM instructions and 854 native service requests. The archived PERF-07 entry worker confirms zero packed runs for this configuration. A packed-only read optimization would miss this workload.

| Operation across both reports | Direct VM sites executed | Host dispatches | Decision |
| --- | ---: | ---: | --- |
| `FUNCALL` | 1,234 | 1,234 | Keep generic call behavior, coordinate continuation work with PERF-10 |
| `>=` | 716 | 716 | Existing checked fixnum operation |
| `SCHAR` | 620 | 620 | Guarded indexed character read |
| `+` | 574 | 580 | Existing checked fixnum operation |
| `1+` | 398 | 398 | Existing checked fixnum operation |
| `CHAR<=` | 354 | 354 | Adjacent scalar comparisons |
| `CHAR=` | 230 | 256 | Adjacent scalar equality |
| `<` | 228 | 228 | Existing checked fixnum operation |
| `SVREF` | 144 | 144 | Guarded indexed object read |
| `(SETF SVREF)` | — | 108 | Keep mutation and its barriers with the runtime |

The four chosen operations account for 1,374 host calls and 1,348 statically named calls across the entire VM sample. Only the latter are candidates for direct guarded lowering. A direct call can still fail a guard or occur outside selected functions. These are count bounds. They establish neither the number of hits in the two closures nor a fraction of elapsed time. A follow-up comparison must attribute actual hits within the selected functions.

Use an experiment-local admission predicate to hold the selected compilation units constant. Include the existing application-only policy as a reach control. Compare the same native library admission with the new operators declined, comparisons only, and comparisons plus indexed reads. Confirm the selected functions' instruction and service counts for each configuration. Report the marginal effect of each operation family separately from the effect of compiling additional library code. Production logic must depend on operator semantics, input provenance and current linkage only. An untimed observer can identify the remaining call PCs in ordinary entry mode. Use clean runs for elapsed time.

## 2. How a direct operation reaches the machine

The compiler's unit of execution is a verified bytecode function. A *program counter* (PC) identifies its next instruction. An *activation* holds the arguments, live lexical variables, dynamic control information and operand stack of one invocation. Each stack position contains a *packet* of zero or more Lisp values. When an expression supplies one argument, the caller takes its primary value, using `NIL` when the packet is empty. A multiple-value consumer can use additional values. The distinction matters whenever a guard fails.

### The stage graph

[Native.extend](../../../../../../apps/common-lisp/src/world/native.ts) extends the existing form graph. Core records the semantics of the expanded form. Bytecode supplies executable instructions, bindings and literals. Mid is the toolkit's target-independent intermediate representation for generated code. The compiler also retains the bytecode so the machine can resume at a service. The labels on the graph identify values. An arrow means that computing the destination requires the source.

```text
Core ──→ kernel proof ──────────┐
  │                             ▼
  └──→ bytecode ──→ flow ──→ sites ──→ transfers ──────────┐
                              │                            │
                              └──→ verified ──→ Mid        │
                                   ↑            │          │
                      kernel proof ┘            ▼          ▼
                                          link image ──→ bind to machine
```

- [native-flow.ts](../../../../../../apps/common-lisp/src/world/native-flow.ts) supplies reachable program points, normal successors, active variables and packet depths. [native-abi.ts](../../../../../../apps/common-lisp/src/world/native-abi.ts) distinguishes direct instructions, possible guarded calls and mandatory services. A service is work the machine performs outside generated code.
- [native-sites.ts](../../../../../../apps/common-lisp/src/world/native-sites.ts) visits each statically named call. `inlineOperator(world, name, arity)` recognizes eligible Common Lisp symbols. `nativeSites` consults the specialization callback and records selected operators by PC. A kernel proof can cover an arithmetic entry. [native-loop.ts](../../../../../../apps/common-lisp/src/world/native-loop.ts) has its own loop eligibility rules.
- [native-frame.ts](../../../../../../apps/common-lisp/src/world/native-frame.ts) assigns fixed offsets in a numeric buffer. [native-transfer.ts](../../../../../../apps/common-lisp/src/world/native-transfer.ts) computes which inputs can be read before the next service. It propagates a bit set backwards with `tk.std.dataflow`. A call consumes its operands, including the slot the result will replace. An immediate service can avoid entering generated code at all.
- `verifySites` reconstructs the expected layout and rechecks guards against the bytecode. An author may replace a graph stage. The verifier cannot trust a user-supplied offset or operator spelling. It also cannot repeat a callback with arbitrary user effects.
- [native-mid.ts](../../../../../../apps/common-lisp/src/world/native-mid.ts) emits the ordinary call path. [native-stack.ts](../../../../../../apps/common-lisp/src/world/native-stack.ts) and [native-stack-mid.ts](../../../../../../apps/common-lisp/src/world/native-stack-mid.ts) can execute nested calls in a bounded array of records. [backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts) defines the activation, request and linkage contracts. [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts) owns live state and the ordinary implementation of calls, conditions and control effects.

### An API exercise

Use the existing fluent builder. The excerpts below are intended for an app test module. The same calls appear in [native-loop.test.ts](../../../../../../apps/common-lisp/test/native-loop.test.ts) and [native-sites.test.ts](../../../../../../apps/common-lisp/test/native-sites.test.ts). Use `nativeWindow` for the actual machine targets. The tests' `web` adapter supplies an independent execution of the same Mid program.

```ts
import { nativeWindow } from '@go-go-golems/ctk-run/window'
import { bytecodeCompiler, native, reader, Session } from '../src/index.ts'

const session = new Session().use(native(nativeWindow))
try {
  session.evaluate('(defun double-it (x) (+ x x))', 'example.lisp')
} finally {
  session.close()
}
```

Inspect a separate diagnostic graph before linking any executable. The selector in this example admits only ordinary `+` sites. The input is kept open while the compiler consumes the form.

```ts
const s = new Session()
const input = reader(s.world, '(defun double-it (x) (+ x x))')
try {
  const chosen = native(nativeWindow)
    .specialize(c => c.kind === 'call' && c.operator === '+')
  const graph = chosen.extend(bytecodeCompiler(s.world, input.read()!), s.world)
  const before = graph.stages().describe()
  const calls = graph.get('sites').functions[1].calls
  const after = graph.stages().describe()
  // Inspect before, calls and after in the debugger.
} finally {
  input.close()
  s.close()
}
```

`describe()` is passive. `get('sites')` performs work and can invoke the selector. `.plan(plan)` supplies a Mid optimization plan. `.stack(words)` requests nested entry where supported. `.observe(callback)` runs after publication and before the machine performs the requested effect. It disables packed entry. Consequently a run with a region observer cannot establish the cost or frequency of a packed stack exit. The builder and stage documentation are already contextual. Explain additional candidate kinds there if the public surface changes. The simplest extension reuses the existing `call` candidate and introduces no new user-facing verbs.

## 3. What a valid fast path has to prove

The domain is verified CTK Common Lisp bytecode in one live `World`, with rooted Lisp values supplied through the existing activation ABI. The candidate is a statically named, ordinary call to an installed primitive at supported arity, with one result and no observable side effect in the accepted case. A direct symbol establishes eligibility during compilation. Actual primitive identity and permission to omit host dispatch are runtime facts. Dynamically computed callees, wrong arities, complex sequence representations and effects continue through their existing paths.

### The call guard

Consider `(+ 10 (car x))`. Immediately before `CAR` a simplified stack of packets is `[#+, 10, #CAR, x]`, where `#CAR` represents the *evaluated function object*. The prefix belongs to the surrounding addition. The call has depth four and arity one. Its result goes in slot `4 − 1 − 1 = 2`. If evaluating `x` has changed the function cell, a new lookup might yield a different function. Calling that replacement would violate evaluation order.

```text
before call at PC p                      before next PC on success
┌─────────────┬───────────────────┐       ┌─────────────┬────────────┐
│ #+    10    │ #CAR       x      │ ────→ │ #+    10    │ result     │
└─────────────┴───────────────────┘       └─────────────┴────────────┘
               ↑ guard fails
         keep the original suffix
               │
               └──→ publish activation at p → Machine executes call once
```

The existing `guardedCall` and `Machine.linkage.matches` implement the identity check. For a primitive the latter tests that the current function is the installed one and no tracing hook must observe the call. The Mid condition also compares the original evaluated callee with the cell value. The operation-specific test is an additional requirement.

```text
i ← depth − arity − 1
target, allowed ← packed function cell and permission
valid ← allowed AND primary(packet[i]) = target
candidate ← compute a total result and a predicate from primary operands
publish pending packets before i
if valid AND candidate.predicate:
    replace the call suffix by one packet [candidate.value]
    increment fast count and step past p
else:
    materialize the original callee and all argument packets
    return a request for p without consuming the call
```

“Total” means every candidate calculation is safe even when the predicate fails. Mid may evaluate both operands of a select. A speculative division by zero, unbounded address, or invalid host read is incorrect even if the predicate later rejects the result. The original runtime remains responsible for type conditions, restart behavior, overloaded calls and callbacks. An optimizer must never turn a miss into an invented Lisp result.

### The representation boundary

[heap.ts](../../../../../../apps/common-lisp/src/world/heap.ts) implements `Word` as a signed 64-bit quantity. A fixnum is its integer payload shifted left one bit. A symbol ends in binary `01`. A character has low nibble `1011` and a Unicode scalar shifted left four. Other heap objects require a lookup through the heap's handle table. A handle continues to identify an object across storage movement. It does not encode the current storage address or prove the object's type.

The generated function takes no native pointers. [verifyWindow](../../../../../../packages/run/src/native/window-image.ts) accepts an exported zero-argument, zero-result function operating on a bounded memory window. Its i64 loads and stores need fixed or masked, aligned offsets within the declared extent. The verifier also checks the Mid program. Treating a handle as an address or adding an arbitrary JavaScript callback abandons that proof. A bounded copy of an already checked value can fit the existing ABI.

[primitives.ts](../../../../../../apps/common-lisp/src/world/primitives.ts) applies each list selector step in order. `CAR` returns `NIL` for `NIL`, otherwise it reads field zero of a cons. `CDR` selects field one. A dotted tail is an ordinary result, even when it is not itself a list. Calling `CAR` again on that tail needs another decision. [strings.ts](../../../../../../apps/common-lisp/src/world/strings.ts) implements the corresponding character operations. Use these definitions as the semantic reference. There is no general rule that word equality implements numeric equality for boxed integers, ratios or floating point.

### Packed calls and observation

A packed stack contains a header, function guard cells and an array of fixed-stride frame records. Each record holds a member, PC, continuation and arguments, with further lanes for lexical slots and packet values. `packStack` checks root and peer definitions before using private cells. Entry is currently at PC zero. Named functions with fixed required arguments and no captures can qualify, subject to plan restrictions. Variable arity and a kernel or loop root can exclude a function.

```text
bounded word window
[ordinary lanes][stack counters][cells][optional checked reads][record 0] … [record n]
                                                           ↑ first
in generated code:  caller at its call PC → … → active callee
on publication:     publishStack → suspended frames → Machine.adopt → original effect
```

In the source revision, `optional checked reads` has zero width. Adding data there reduces the available frame budget. Recompute `first`, capacity and the existing masked address proof as a unit. If the required layout cannot fit, use the ordinary execution path. An accepted primitive should stay in the active frame. A rejected one must preserve the same suspended call chain as the unspecialized program. CTK-CL-PERF-10 owns the continuation machinery. Any retained segment that resumes after a host action must refresh a read snapshot or decline that optimization.

## 4. Choose the implementation from measured evidence

### Attribute work before choosing an operation

Collect a diagnostic profile of the complete application separately from timing. Group observations by compilation unit, function, PC, resolved standard operator, arity, caller state and depth. Record whether execution actually reached generated code. A frequent VM operation in an untranslated library does not become faster by changing the native emitter alone.

1. Count executed calls and service requests separately. A direct call may hit, miss a guard, or never receive a native plan.
2. For each read, record the producer of the receiver. Distinguish a root argument, a constant, a live local, a packet returned by another service and an object newly produced inside the segment. Record shape counts rather than retaining objects.
3. Count published frames, resumes, input and output words, and total generated invocations at candidate exits. Include unselected sites and functions which never execute the candidate.
4. Rank by potential avoided work, using paired changes to estimate costs where possible. One caller and all its suspended parents can describe the same exit. Attribute that event once. Do not multiply an inclusive call time by the count of every nested function.
5. Select operations with both measured coverage and a tractable guard. If an earlier service prevents reaching it, document the dependency on entry policy or continuation support. Test that alternative before crediting the emitter with a gain.

For one configuration the elapsed-time change can be estimated as the sum of added entry packing cost, guard cost and residual miss cost, less the cost of avoided service and resumption. Charge packing even for untaken branches and guards even for failed calls. These terms guide the experiment. Only a clean, matched application run can establish the net change.

### Selected design after the profile

Use two complementary mechanisms. A comparison needs only values already inside the window. An indexed read additionally needs heap evidence from the current entry. Keep both in the existing selected-call abstraction. The alternatives below explain their tradeoffs and use other primitives to illustrate the representation rules.

**Character comparisons.** Register the case-sensitive ordered relations `CHAR<`, `CHAR<=`, `CHAR=`, `CHAR>=` and `CHAR>` at positive arity using the existing `comparison` parser in [text-forms.ts](../../../../../../apps/common-lisp/src/text-forms.ts) and the Mid relation table. Also admit `CHAR/=` at one or two operands, where pairwise and adjacent distinctness agree. Each character encoding is `16 × scalar + 11`. The multiplier is positive, and even the largest Unicode scalar fits in a positive signed i64 after tagging. Comparing encoded characters directly therefore preserves Unicode scalar order, including supplementary characters. Require the low nibble of **each** operand to be `11`. Combining words with a bitwise OR before checking the nibble can turn mixed inputs into a false match. Validate every argument even if an earlier comparison was false. A unary relation returns true after the character check. Leave case folding and general all-pairs distinctness to the existing implementation.

```text
valid ← original primitive is still installed and callable without tracing
relation ← true
for each operand x at position i:
    valid ← valid AND (x AND 15) = 11
    if i > 0: relation ← relation AND compare(previous, x)
    previous ← x
return { valid, value = if relation then T else NIL }
```

**Indexed reads.** Support two-argument `SCHAR` on direct simple string storage and `SVREF` on direct simple general-vector storage with an in-bounds nonnegative fixnum index. For the initial fast domain these correspond to `heap.kind(receiver)` equal to `string` or `vector` respectively. [arrays.ts](../../../../../../apps/common-lisp/src/world/arrays.ts) normalizes those forms in `arrayInfo`. A descriptor-backed array, boxed integer, unexpected type or out-of-range index retains the ordinary primitive, including any condition it would signal. A direct element of a general vector can be an arbitrary live Lisp word. Return it unchanged and retain the usual publication rules.

Use a small transfer-specific projection for each statically recoverable read. Trace both primary operands from the read back to the current resume point. An operand may come from an entry packet, argument, live unboxed lexical binding or literal. A global or captured read that has just executed as a service will often leave the operand in an entry packet. Never re-execute the global lookup while packing. When the source is ambiguous, the original call is still available. Begin with straight-line provenance and revisit joins only if the measured coverage warrants it.

```text
compile read site p and incoming entry e:
    derive sources for receiver and index from the verified instructions
    if both available: associate (p, receiverSource, indexSource, lane) with e

prepare before entering native code:
    invalidate previously reused evidence
    resolve receiver and index from current active values
    if direct storage kind matches and index is a bounded fixnum:
        copy receiver, index, field and validity to the assigned lanes

emit read at p:
    require original call guard and valid evidence for p
    require actual receiver and index equal the copied operands
    return copied element on hit, otherwise request p with original operands
```

Four lanes in this sketch store one validity field and the three distinct words required by the identity, index and result checks. A shared lane group must also identify the selected site. The choice between one group per site and reuse depends on measured transfer cost. Never leave evidence usable on a path that did not prepare it. An alternative copies the entire string or vector and emits a masked load. This introduces costs proportional to object size, which a single read cannot justify without measured reuse, and requires a separate proof for both bounds and logical length.

Keep this first indexed-read path in ordinary transfers. The hottest functions are anonymous, outside the named fixed-arity root requirement in `planStack`. A stack body without matching read preparation must decline the projected operator. Character relations remain available to ordinary, packed and eligible loop code because they depend only on existing operands. Record isolated tests for invalid last arguments after a false comparison, high Unicode values, re-entry after a write, receiver rebinding, an out-of-range conditional branch, a service-produced receiver, and nested handles returned by `SVREF`.

### Option A. Operate on immediate words

This is the simplest option when the profile shows many suitable primitive calls. Extend the symbol and arity recognition in [native-arithmetic.ts](../../../../../../apps/common-lisp/src/world/native-arithmetic.ts) and its existing `inline` function. For example `CHAR-CODE` or `CHAR-INT` on a valid character needs a tag test followed by a shift from the character encoding to the fixnum encoding.

```text
isCharacter ← (word AND 15) = 11
scalar ← word unsigned-shift-right 4
result ← scalar shift-left 1
return { valid = previousGuard AND isCharacter, value = result }
```

The largest Unicode scalar is below the fixnum limit, so no bignum allocation is needed for this direction. `CODE-CHAR` in the other direction needs scalar range and surrogate handling and has a different domain. Add only the direction supported by the profile. Verify all consumers of `inlineOperator`. A new spelling that reaches an arithmetic fall-through can silently compute the wrong operator.

Why choose this option? It requires no additional transfers and remains valid across services. Its limitation is reach. A word alone cannot establish the current field of a mutable cons or the storage representation of a capture vector.

### Option B. Project a bounded read at entry

If the costly call is a heap read, consider a *projection*, a copy of a selected field into the verified window together with the facts needed to validate it. Limit the initial implementation to the proven receiver sources and field kinds exercised by the profile. Keep the ordinary call guard. Do not retain the copied field in a compiler cache.

Start with a single fixed-field read. At compile time find a receiver source which can be sampled from live input. A predecessor loading a literal, a required argument or a packet present at this entry can supply a candidate. At a join, require the same source along each admitted path, or keep the call unspecialized there. A source is a way of obtaining a candidate. The actual argument value observed in generated code still decides whether the candidate matches.

```text
plan(call, entry):
    identify one live receiver source and a fixed selector
    if unsupported: retain the service
    reserve a bounded lane group for (valid, identity, field)
    incorporate its offsets in the same layout verifier and transfer plan

prepare(source, selector, heap, lanes):
    invalidate the group at this entry
    receiver ← resolve source from current roots
    if receiver is NIL and selector is a list selector:
        result ← NIL
    else if live receiver has the required shape and field:
        result ← heap field checked by the same representation rules
    else:
        leave invalid
    write identity, result and valid for an accepted read

emit(actualReceiver, lanes):
    ok ← ordinaryCallGuard AND lanes.valid AND actualReceiver = lanes.identity
    commit the saved field only if ok
    otherwise publish the existing service request at the call PC
```

A saved `NIL` field is a real result, so a validity bit must distinguish it from a missing field. A call with a dynamic index also requires equality between the actual and sampled index plus the language's bounds and representation checks. A fixed index embodied in the operation need not occupy another lane. For vector access start with a representation the existing array code can validate without signaling a condition. Retain the ordinary path for cases that require a service. Eagerly running the Lisp primitive while packing is incorrect because that branch may never execute.

An input can itself come from a previous heap service. For `(car (nth i lists))` the result of `NTH` arrives as a packet. Upon re-entry a projection can sample its primary value. For `(car (cdr x))` an inner field may hold another cons. A projection of `x` proves only the first step. Either validate each subsequent receiver separately from a live root, or stop at the ordinary dispatch for that step. Avoid a search over all input objects at every call. Use a statically chosen lane group per admitted source and field, sharing identical groups only when the entry lifetime is identical.

The simplest alternative is to keep requesting the field from the machine. That is correct and may be faster for shallow execution. A full serialized heap or direct physical reads would increase transfer cost, require a new memory proof and tie generated code to storage movement. The checked copy is worth retaining only if measured exits saved exceed packing, guard, and lost stack capacity costs.

### Lifetime and side effects

- Rebuild checked reads from current roots for every entry where used. Never cache a field across `RPLACA`, `RPLACD`, a vector update, host action, arbitrary callback or resumption. Mutating the object invalidates the snapshot even when identity is unchanged.
- Use an existing rooted argument, live local, packet or currently valid program literal. Resolve peer identities before touching a peer's program data. Do not make an obsolete function or dead heap handle live merely because the plan mentions it.
- Keep the first implementation within segments where no mutation, collection or external observation occurs between sample and use. A packed call that transfers control to a service ends that proof. Even a host call that returns the same value can run a handler or invoke Lisp again. If a retained continuation can skip the refresh, disable the projection for that case until the refresh is available.
- Copy only Lisp words when the heap confirms the relevant representation. Generated code may pass a nested heap value on to the machine, which must root the published result before any collection. A validity flag, offset or raw counter is never a root.
- The existing function cell and observed-callee checks precede commitment. A source named `CAR` in another package, a redefinition, a traced primitive or a stale evaluated callee must keep ordinary semantics.

## 5. Implementation sequence and review checkpoints

### First establish reachability

Use the evidence from ticket 08 to locate a selected operator and check a representative PC against `graph.get('sites')`. Inspect `graph.get('transfers')` for the entry at which it can run. Identify whether the function is a native root, a packed peer, a loop helper or VM-only. Confirm the call uses the expected Common Lisp symbol and arity. Compare these facts with the installed primitive's actual implementation. Record the site distribution and the fraction that can use the proposed guard.

If the selected read uses arrays, inspect [arrays.ts](../../../../../../apps/common-lisp/src/world/arrays.ts) at `arrayInfo` and `rowMajorRef` before touching memory. A rank-one array may still have a fill pointer or be displaced into other storage. A string can be backed by a character array. Use the implementation's indexing and element rules. A shape that cannot be sampled safely in the proposed domain should keep the existing call. Never equate the logical length of a sequence with the storage extent for every array operation.

### Make the smallest sufficient code change

1. Add a differential case where the candidate is selected and the existing ordinary path produces the right result. Capture pre-change requests and machine counters. Include another input where the candidate must decline.
2. Extend ordinary call recognition for the measured family. Use `Specialization`'s existing `kind: 'call'` with `id`, `pc`, `name`, `operator` and `arity`. A primitive requiring a projection must have a verified source before it becomes eligible. Keep the context-free recognizer limited to operations that every consumer can implement.
3. For immediate operations, emit the value and predicate alongside the established operators. For a projected read, attach the source to the selected site, prove the corresponding layout and transfer at verification, and lower the hit and miss using `guardedCall`'s convention. The producer of a slot and the emitter of its use must agree on its meaning. Reconstruct those facts independently of any author callback.
4. Audit [native-loop.ts](../../../../../../apps/common-lisp/src/world/native-loop.ts) and the peer path in [native-stack.ts](../../../../../../apps/common-lisp/src/world/native-stack.ts). The stack root uses the selected call map. A peer currently recognizes immediate operators independently. A missing projection must prevent admission on that path. A loop must remain safe to restart under its existing proof. Do not assume declining a single ordinary site disables independent kernel and loop optimizations.
5. If both packed and ordinary entry need projections, share one small preparation function that takes the heap, verified plan and live source values. Keep the layout and offset calculation with the owning emitter. Count the extra words consistently with the current transfer statistics. Verify masked displacements at the new capacity and the ordinary fallback when the budget no longer admits a segment.
6. Update the applicable site documentation and tests. A new public compiler interface would require its own usage, composed extension and passive inspection. Prefer the existing builder and reusable Mid expressions. The current problem requires no second language frontend or target-specific assembly.

### Adversarial cases

The following cases concern programs and graph replacement points already supported by the compiler. Test the chosen family and the guards actually introduced. Keep earlier coverage for unrelated primitives.

| Experiment | What to check | Why this matters |
| --- | --- | --- |
| Ordinary valid operand, a zero result and `NIL` | Exact printed value and packet width, hit where eligible | Neither numeric zero nor `NIL` denotes an invalid lane |
| Empty and multiple-value operands | Primary argument selection and surviving prefix, full caller result | A scalar operation cannot truncate a surrounding packet |
| Dotted list or nested field from a returned cons | Identity of the returned object, next read guarded independently | The field may hold an arbitrary Lisp object |
| Wrong type reached only on one branch | No condition on the untaken branch, ordinary condition on the taken branch | Projection must not execute a primitive eagerly |
| Rebind or trace a function during argument evaluation | Original callee, exactly one visible dispatch and preserved argument effects | Symbol spelling and current function alone are insufficient |
| Mutate a field between two calls with the same receiver | Second call sees the new value | Identity cannot establish freshness |
| Forced collection between entries and after publication | Live field and caller survive, stale private state is never consulted | Moving storage requires the normal root protocol |
| Replaced graph with an altered operator or offset | Verification stops before lowering, selector count unchanged | Replacing a stage must not manufacture a valid access |
| Capacity just fits and the next nested call exceeds it | Correct result, published frames and control bindings at the boundary | The budget is observable through admission and exits |
| Direct, packed and observed execution | Same language behavior and expected tracing, packed path demonstrated without an observer | Instrumentation changes eligibility |

Use [native-sites.test.ts](../../../../../../apps/common-lisp/test/native-sites.test.ts) for replacement tests, [native-transfer.test.ts](../../../../../../apps/common-lisp/test/native-transfer.test.ts) for demand, [native-machine.test.ts](../../../../../../apps/common-lisp/test/native-machine.test.ts) for service behavior, [native-stack.test.ts](../../../../../../apps/common-lisp/test/native-stack.test.ts) for suspended callers and [tracing.test.ts](../../../../../../apps/common-lisp/test/tracing.test.ts) for observation. Compare selected and declined native sites against the VM. Use SBCL for portable language results. Keep CTK-specific tracing and counter assertions within CTK. Check semantic equivalence on x86-64 and AArch64 without requiring byte-identical binaries.

## 6. Reproduction and adoption

### Execute with Gate

Create a private worktree at the revision under examination. Use the [Gate playbook](../../../../../../tools/gate/docs/playbook-feature-tests.md) and [tailnet client notes](../../../../../../ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/01-usage.md). Run long commands inside a named tmux session. Keep ticket-specific scripts under `scripts/`, scheduler definitions under `gate/` and results and receipts under `sources/`. Gate uploads the selected tree. Commit the necessary inputs before a run intended as evidence.

Use the following protocol in a separate worktree. Its driver reuses the PERF-07 service and PERF-08 ledger. The linked recipes cover only the new checks and the timing job. Avoid linking another timing recipe in the same worktree. Use a fresh label if this ticket's prior results are already present.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
here=ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet
npm run -s gate -- link "$here/gate/77-reads.ts"
npm run -s gate -- link "$here/gate/78-operations.ts"
"$route/gate" plan test --base 23216db
"$route/gate" test --base 23216db --suites cl/guarded-reads,cl/operation-service --no-supersede
PATH="$(pwd)/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$(pwd)/$here/sources" tools/bench/uu.sh clperf09-ops-repeat
python3 -B "$here/scripts/03-summary.py" "$here/sources/clperf09-ops-repeat.jsonl"
python3 -B "$here/scripts/03-summary.py" "$here/sources/clperf09-ops-repeat.jsonl" --pairs
npm run -s gate -- unlink 77-reads.local.ts
npm run -s gate -- unlink 78-operations.local.ts
```

The [service timing definition](../gate/78-operations.ts) pins the third-party systems, schedules the correctness probe and submits measured work to uu's isolated timing CPU. For a changed protocol register the recipe in this ticket and link it in isolation. Keep the original controls and assign a distinct label to each run. Check the Gate receipt, tree, target architecture, actual counters, checksums, and work performed before interpreting the time. Use a narrowed `checkpoint --base 23216db --suites test/apps/common-lisp` for the workspace milestone after checking the plan. The workspace suite is registered for both architectures and both check modes. The coordinator handles integrated qualification.

### Separate diagnosis from measurement

First compare request counts, publication depth and bytes with the feature admitted and declined. Use fresh compilation for each policy and ensure both variants execute the intended path. A callback may record static candidates during compilation. Heavy tracing and event observers belong in diagnostic runs. Include a negative control with an unprofitable shape and functions without candidate sites.

Next use the same workload and alternating orders as the archived experiments. Keep worker-level distributions. Adjacent requests in one runtime share compiled code, heap state and caches, so they cannot be treated as independent process repetitions. Report paired worker changes and their range, together with any contradictory result. A change that varies in sign with run order needs more evidence before a speed claim.

| Measurement | Interpretation |
| --- | --- |
| Form compilation, code generation, image size, link count and first request | Cost borne before sustained work |
| Native invocations, fast calls, misses, service requests, published frames, peak depth, words in and out | Evidence for the proposed mechanism |
| Median, p95, p99, throughput, process CPU and peak resident memory | User-visible service behavior and resource cost |
| Lisp allocations, collections and marked request times | Possible changes in runtime pressure |
| VM, prior native configuration, matched new configuration and SBCL | Magnitude and source of any remaining gap |

Retain the optimization on its measured merits. A reduction in exits accompanied by worse complete-service time warrants a negative result and an explanation, including any extra packing borne by unaffected requests. A useful isolated improvement with insufficient application reach belongs behind the existing selection policy until the application experiment supports wider use. Never loosen a correctness check or force a new default to produce a favorable timing.

### What completion means

The final record must name the operator family and input domain, show a representative selected site and a real guard failure, link the tests on both targets, and report controls and application timings from matched trees. It must distinguish a demonstrated result from future work in the continuation and library tickets. Keep the [diary](../log/01-native-operation-design-and-implementation-diary.md) and [task list](../tasks.md) current as evidence changes.

### Later

- CTK-CL-PERF-10 owns general continuation retention and the root protocol across arbitrary host services.
- CTK-CL-PERF-11 owns hot library admission and cache policy, which determine how many service sites become reachable.
- CTK-CL-PERF-12 evaluates the combined changes across clients, including costs that disappear in a single-operator experiment.
- General heap imports, write barriers and arbitrary in-place allocation require a different memory proof. Revisit them only with evidence that checked reads and immediate operations leave the dominant cost unresolved.

## 7. Implementation record and checked evidence

### Where to start reviewing the code

The implementation uses ordinary build-time specialization and leaves program admission to the deployment policy. Two code commits separate the changes so that a reviewer can inspect the character and memory semantics independently.

| Commit | Entry point | Responsibility |
| --- | --- | --- |
| `4325d31` | [native-arithmetic.ts](../../../../../../apps/common-lisp/src/world/native-arithmetic.ts), `inlineOperator` and `inline` | Recognize standard character predicates, validate each argument, emit an unsigned i64 relation |
| `a56a0ee` | [native-sites.ts](../../../../../../apps/common-lisp/src/world/native-sites.ts), `callOperator`, `verifySites` | Restrict indexed primitives to ordinary entries, recheck symbol, arity, PC and offsets |
| `a56a0ee` | [native-frame.ts](../../../../../../apps/common-lisp/src/world/native-frame.ts), `frameLayout` and `pack` | Assign a bounded group for each selected read, then populate it after primary inputs |
| `a56a0ee` | [native-reads.ts](../../../../../../apps/common-lisp/src/world/native-reads.ts), `readInputs` and `packReads` | Recover input sources at build time and sample live heap fields at runtime |
| `a56a0ee` | [native-mid.ts](../../../../../../apps/common-lisp/src/world/native-mid.ts), `guardedCall` | Check validity and both operands before publishing one result |
| `a56a0ee` | [native-stack.ts](../../../../../../apps/common-lisp/src/world/native-stack.ts), `planStack` | Decline packed entry for a root requiring ordinary per-entry projections |
| `a307794` | [service worker](../scripts/02-service.mjs), [driver](../scripts/02-drive.py), [audit](../scripts/03-summary.py) | Hold membership fixed while varying operation selection |

As a minimal policy example, `native(nativeWindow).specialize(c => c.kind === 'call')` admits the ordinary operators and declines independent stack, loop and arithmetic-kernel candidates. A paired control can separately decline the two indexed reads. A graph description is passive. Requesting sites and transfers computes the actual layout and sampling plan.

```ts
const comparisonsOnly = native(nativeWindow).specialize(c =>
  c.kind === 'call' && c.operator !== 'SCHAR' && c.operator !== 'SVREF')
const allCalls = native(nativeWindow).specialize(c => c.kind === 'call')
const graph = allCalls.extend(bytecodeCompiler(world, form), world)
const stages = graph.stages().describe()
const sites = graph.get('sites').functions[functionId]
const offsets = sites.layout.reads
const entries = graph.get('transfers')[functionId]
```

Here `comparisonsOnly` still includes the pre-existing arithmetic and identity operations. It means “only comparisons among the new operations” in the experiment. A policy comparing two configurations must hold all other decisions constant.

### Walk a nested example

The [new test suite](../../../../../../apps/common-lisp/test/native-reads.test.ts) defines `(defun nested-at (v i j) (schar (svref v i) j))`. Supply a vector containing `"a😀b"`, choose element zero and character one. Both reads can be completed by one straight-line projection plan when the arguments are already live.

```text
incoming live v, i, j                       ordinary frame lanes
      v, i ──→ check general vector ──────→ [1, v, i, string-handle]
                                             │
                                      checked result
                                             │
             j ──→ check direct string ←─────┘
                       │
                       └──────────────────→ [1, string-handle, j, #\😀]

in the window
  check actual SVREF and operands → one string-handle packet
  check actual SCHAR and operands → one character packet
```

A literal word is a `bigint`. An input-lane offset is a JavaScript number. The compiler resolves copies through the stack, direct arguments, direct lexical reads, direct stores and bindings. It stops at a conditional control split or a mandatory service. The packet coming back from a service can itself be a new input at the following entry. An arbitrary computed arithmetic expression is not re-evaluated in the packer. An unavailable source leads to the ordinary call.

The engine stores one group for each selected PC. Its four fields are a raw validity flag and three Lisp words. A transfer clears the flags before filling the groups. A dependent read may use the previously sampled value. The packer overwrites the current result with the non-object fixnum zero before attempting the parent read, so a failed parent cannot cause the child to look up a handle left over from the last invocation. A failed parent guard in generated code immediately publishes the original call. No later candidate can consume the speculative child as a committed result.

The primitive's own language behavior still controls negative cases. A traced operation is visible once. A redefinition during index evaluation can change the current cell without changing the previously evaluated callee. An observer may trigger collection at publication, with the activation already owning its live words. A type error after an earlier false character comparison must still report the offending value. The tests exercise these distinctions with native images, execution of the same Mid via WebAssembly and the ordinary Lisp machine.

### Measure how much of the service changed

The [distribution script](../scripts/01-site-summary.py) reads the hashed PERF-08 diagnostic record. Its [output](../sources/01-site-summary.tsv) locates 378 direct `SCHAR` calls inside the two leading functions. `SVREF` and the case-sensitive relations occur in other functions. The experiment therefore uses two admission sets. One includes the functions from the highest-dispatch library file. The wider set includes active functions with at least one observed direct occurrence of a new operator. The latter gave ten function identities and eight linked program pools. The compilation unit is a complete pool. Several function identities can select the same pool.

For each worker the driver makes a private copy of the same image, verifies the input hashes before and after the run and checks the reply to each operation. The [PERF-08 ledger](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/01-ledger.mjs) reconciles host calls with actual machine frames, program ownership and native service requests. It runs only in diagnostics. An application-only control exercises the previous entry policy without admitting the library functions. The native comparison holds the selected identities fixed and disables independent whole-function optimizations.

[Gate r11158](../sources/03-service.log) passed the native and independent execution fixtures and the complete-service census on [x86-64](../sources/03-work-x64.txt) and [AArch64](../sources/03-work-arm64.txt). These work counts are totals for two reports. The architectures agreed on all columns below. Absolute VM instruction counts can vary between independently built images, so each within-image comparison verifies that its paired variants have identical VM instruction and link counts.

| Functions and operations | Native invocations | Services | Fast calls | Guard misses | Words in | Words out |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Application only | 602 | 854 | 38 | 0 | 1,154 | 1,428 |
| Two leaders, previous operators | 2,832 | 3,696 | 1,404 | 0 | 8,256 | 3,936 |
| Two leaders, new operators | 2,454 | 3,318 | 1,782 | 0 | 10,146 | 3,558 |
| Wider set, previous operators | 6,710 | 9,222 | 2,064 | 0 | 18,224 | 12,346 |
| Wider set, add comparisons | 6,564 | 8,638 | 2,648 | 0 | 18,420 | 10,874 |
| Wider set, add indexed reads | 5,802 | 7,876 | 3,410 | 2 | 21,792 | 9,968 |

The wide comparison removes all 354 direct `CHAR<=` calls and all 230 direct `CHAR=` calls. Twenty-six host calls to `CHAR=` remain because they did not originate at direct sites in this example. Indexed reads remove 618 of 620 direct `SCHAR` calls and all 144 `SVREF` calls. The combined total is 1,346 fewer host calls, 1,346 fewer native service requests and 908 fewer generated invocations. Some service continuations were already handled without a generated invocation. These counters need not decrease together.

Transfer volume increases overall by 1,190 Lisp words across those two reports. To calculate it add inputs and outputs in each treatment and subtract the control. This includes changes to the demand for existing arguments and function cells, along with the three new words per successful sample. The counters do not measure traffic in raw control fields or the total bytes copied by the linker. That is why the experiment has a separate timing phase.

### Explain the residual misses before proposing another optimization

The second diagnostic pass [r11181](../sources/04-guard-path.log) attached an observer to the ordinary differential worker and recorded only the bytecode slice and operand kinds at a rejected call. A successful call does not publish an event at its own PC, so the earlier count reconciliation remains necessary. Both [uu](../sources/04-miss-x64.txt) and [bling](../sources/04-miss-arm64.txt) reported the same call once per report.

```text
/cl-ppcre/scanner.lisp    anonymous function 14    source start 17076
resume 153    1-        compute a fixnum from the preceding operand
       154    one       project the primary value
       155    SCHAR     actual operands are string and fixnum
```

The operand types at PC 155 are valid, but the index is the result of a previous guarded call in the same generated region. It was unavailable to the straight-line copy analysis when the activation entered. Supplying the original index would be unsound. Predicting an arithmetic result and validating it on use is possible, but duplicates work in the packer and targets only one call per report in this profile. Retain the ordinary dispatch here. No code in the compiler identifies the scanner.

The same Gate request checked all ordered pairs of six scalar boundaries, including both sides of the surrogate gap and the transition from BMP to supplementary scalars. At each of the 36 pairs, the suite compares the six generated predicates with the ordinary machine. A separate test prepares a valid read, mutates the same vector at the same index, collects, and re-enters through a branch without prepared evidence. It observes the new value. This distinguishes an actual lifetime check from an identity-only test.

## 8. Measuring the net effect

### A complete report in a warm process

The first timing request [r11172](../sources/clperf09-ops.log) used tree `7f362eed71a27735` from `a307794` and the linked ticket configuration. The [machine-state log](../sources/clperf09-ops.state.txt) records CPU 15 on uu, the shared-cache group activity, start and finish clock readings and the host load. The [raw rows](../sources/clperf09-ops.jsonl), [audited workers](../sources/05-workers.tsv) and [paired deltas](../sources/05-paired.tsv) preserve the experiment.

The producer built one checked image. A separate VM census selected the treatment groups by source span and function identity. Each timed worker used its own restored copy. It completed the initial report before timing and then performed 1,000 `REPORT` exchanges and 1,000 `PING` exchanges, alternating the order of the two blocks by position. `PING` returns the cached reply through the same request protocol. Every response was verified. No per-operation ledger, region observer or diagnostic graph walk ran in those measured workers.

The two-leader treatment uses both orders of the two choices. The wider comparison rotates four choices through four positions using PERF-08's order. This yields four workers in the focused comparison and sixteen in the wider one. Process medians, ranges and order effects are the relevant observations. The reports within a worker reuse the same image, scanner and heap.

```text
checked image ──→ VM census ──→ freeze both entry sets
                                   │
                    ┌──────────────┴─────────────────────┐
               two leaders                        wider selection
        previous  ↔  include reads          VM / previous / +chars / +both
             2 orders × 2 modes                 4 orders × 4 modes
                    └──────────────┬─────────────────────┘
                      validate each complete reply
                      compare within each rotation
```

The table shows medians across workers. A latency percentile is computed within a worker before taking the median across workers. `s/1k` includes the response exchange, while the CPU column records the worker process's user and system time over the report block. Peak RSS covers the worker's entire lifetime.

| Configuration | s/1k | CPU s/1k | Median ms | p95 ms | p99 ms | Reports/s | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Two leaders, previous operators | 10.959 | 10.926 | 9.441 | 16.195 | 40.563 | 91.25 | 429.27 |
| Two leaders, new operators | 10.693 | 10.662 | 9.178 | 16.400 | 38.727 | 93.52 | 430.15 |
| Wider comparison, VM | 9.639 | 9.606 | 8.292 | 15.030 | 35.356 | 103.75 | 393.13 |
| Wider set, previous operators | 13.239 | 13.197 | 11.964 | 18.276 | 39.991 | 75.54 | 501.25 |
| Wider set, add comparisons | 12.580 | 12.543 | 11.335 | 17.654 | 39.503 | 79.49 | 498.61 |
| Wider set, add both | 11.704 | 11.667 | 10.453 | 17.145 | 38.744 | 85.44 | 500.71 |

For a paired comparison, first subtract the control worker's block time from the treatment worker's block time in the same rotation. Then take the median of those differences. The median of differences can differ from the difference of medians. It is also unsafe to add separate median treatment effects as if they came from one rotation.

| Treatment relative to control | Paired median ms/1k | Smallest to largest change | Faster rotations |
| --- | ---: | ---: | ---: |
| Two leaders with new operators relative to previous | −266 | −310 to −222 | 2 / 2 |
| Wider set with comparisons relative to previous | −638 | −1,179 to −333 | 4 / 4 |
| Wider set with both relative to comparisons | −654 | −999 to −367 | 4 / 4 |
| Wider set with both relative to previous | −1,502 | −1,729 to −729 | 4 / 4 |
| Wider set with both relative to the VM | +2,065 | +2,019 to +2,372 | 0 / 4 |

### Interpretation

Using the wider selection, the median block fell 11.6% relative to the previous generated operator set. Every paired block was shorter. The CPU change tracked elapsed time, with a paired difference of −1,496 ms per 1,000 reports. Each report saved 673 service requests and 454 native invocations while transferring 1,784 more input words and 1,189 fewer output words. Each treatment recorded exactly 209,076 Lisp allocations and 11 Lisp collections per 1,000 reports. The improvement therefore occurred without an observed decrease in allocation count or collection count.

The tail observations have different strengths. The wider selection improved p99 in all four rotations. Its p95 improved in three of four. The two-leader selection increased p95 by a paired median of 205 µs. Its p99 moved in opposite directions in the two orders. Work outside this service or a claim of predictable tail latency would require additional evidence. A single peak memory improvement is also unsupported. Wider-set peak RSS relative to previous operators ranged from −4.08 to +22.70 MiB across the four rotations.

The wider generated selection still took 21.4% more time per block than the VM, despite executing roughly 80% fewer VM instructions. The median paired increase in lifetime peak RSS over the VM was 107.53 MiB. There were still 2,901 native invocations and 3,938 service requests per report. Membership, selection overhead and continuing runtime services matter. The VM control contains none of the selected library policy's work, so that comparison includes the entire cost of deploying the policy.

**Adoption decision.** Retain the guarded operations for eligible native code. Keep ordinary Lisp entry policy under the caller's control. The evidence does not justify selecting the wider library set by default. The SBCL measurement in section 1 is a historical reference on another tree. There was no paired SBCL worker in this intervention, so these deltas do not support a new claim about the relative speed of the two implementations.

## 9. The cost of compiling the first report

The sustained comparison starts after a complete report has populated native images. To understand what a new worker pays, run an independent first-use experiment. It restores the same application format and selects the same eight program pools through the [shared predicates](../scripts/02-policy.mjs). It does not reuse warmed executables from another process.

### What each measurement includes

The compiler receives Core and verified bytecode from an already restored application. This experiment covers their subsequent native compilation. It excludes source reading, macroexpansion, initial compilation to bytecode, the creation of the application image and the time spent restoring that image. Those stages belong to the earlier application loading study.

- The first report begins on entry to `Session.start` and ends when its result packet returns. The scope includes any first-use compilation of selected libraries. It excludes printing and the reply transport.
- The `compile` interval surrounds each native backend compilation. It includes the graph analyses, generation and optimization of Mid, binding, and the native image link callback.
- The nested `link` interval surrounds `nativeWindow`, including its verification and target code generation, native assembly and loading. It includes toolchain work and is broader than dynamic-loader time alone.
- Subtract those nested links from native backend time within a worker to obtain the residual lowering and binding interval. No graph walk is inserted in this measured region.
- The no-timing diagnostic counts Mid values, generated functions, the maximum window word count per pool and the actual linked file sizes. The sum of pool maxima represents the ordinary scratch space allocated by the binding for these independently linked pools. It does not measure heap occupancy or resident pages.

[The worker](../scripts/07-worker.mjs) captures the first result, checks that later service requests do not add any linked programs and reports the pool observations. [The driver](../scripts/07-drive.py) and [audit](../scripts/08-startup-summary.py) verify image and result identity, pool order, function counts, nested intervals and release counts. The warm protocol's short checked exchanges still validate both `REPORT` and `PING`. Only Gate's timing job enables the first-use clocks.

### Structural cost

The [untimed check](../sources/07-build.log) ran on both targets and exercised the warm and first-use variants of the shared worker protocol. Ten active entry identities selected eight pools containing 82 generated functions. That scope includes functions other than the ones selected by the census because native compilation covers every definition in an accepted pool.

| Selected operators | Mid values | Sum of maximum frame words by pool | x86-64 image bytes | AArch64 image bytes |
| --- | ---: | ---: | ---: | ---: |
| Previous operators | 39,656 | 577 | 599,936 | 615,712 |
| Add comparisons | 40,269 | 577 | 599,936 | 615,712 |
| Add both | 41,176 | 615 | 599,936 | 615,712 |

The Mid count increased by 1,520 values across the pools and the scratch arrays grew by a total of 38 words, or 304 bytes. The observed linked file size did not change on either target. File size alone cannot establish equal machine instruction counts or equal instruction-cache behavior. See the [x86-64](../sources/07-compile-x64.txt) and [AArch64](../sources/07-compile-arm64.txt) shape probes.

### Reproduction

Use a separate worktree or unlink the earlier timing recipe before this run. The startup recipe imports the shared Gate definitions and selects the first-use driver. Run long commands in tmux. The script arguments below use a fresh output label.

```sh
here=ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet
npm run -s gate -- link "$here/startup/79-compiler.ts"
"$route/gate" test --base 23216db --suites cl/operation-compiler --no-supersede
PATH="$(pwd)/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$(pwd)/$here/sources" tools/bench/uu.sh clperf09-startup-repeat
python3 -B "$here/scripts/08-startup-summary.py" "$here/sources/clperf09-startup-repeat.jsonl"
python3 -B "$here/scripts/08-startup-summary.py" "$here/sources/clperf09-startup-repeat.jsonl" --pairs
npm run -s gate -- unlink 79-compiler.local.ts
```

### First-use results and decision

Gate timing [r11224](../sources/clperf09-startup.log) ran the first-use protocol from `97aeac6` on uu. The [host state](../sources/clperf09-startup.state.txt) shows CPU 11 in its reserved group with no more than 0.3% activity on any other sibling during the run. Other Gate work was active outside that group, unlike the warm study. The [raw records](../sources/clperf09-startup.jsonl), [16 worker measurements](../sources/08-workers.tsv) and [paired comparisons](../sources/08-paired.tsv) preserve the inputs, pool identities and time intervals.

Each row below gives the median of four fresh processes in the corresponding treatment, with one appearance in each order position. The component columns are independently aggregated. Their medians need not sum to the median of the encompassing interval.

| Configuration | First report ms | Native backend ms | Of which nativeWindow ms | Lowering and binding ms |
| --- | ---: | ---: | ---: | ---: |
| VM | 79.799 | 0 | 0 | 0 |
| Previous operators | 5,272.446 | 5,199.289 | 3,025.864 | 2,173.425 |
| Add comparisons | 5,258.690 | 5,185.761 | 3,035.551 | 2,161.088 |
| Add both | 5,698.751 | 5,630.585 | 3,352.298 | 2,278.287 |

Compared with the previous operators, both additions together made the first report slower in all four rotations. The paired median increase was 238.602 ms, with changes from +135.073 to +717.536 ms. Backend time increased by a paired median of 242.480 ms. The nested target generation and link callback accounted for a paired increase of 149.737 ms. The residual lowering and binding time rose by a paired median of 92.743 ms. Comparisons alone changed the first report in both directions across the four rotations. Do not infer an independent first-use improvement for comparisons from the configuration medians.

An approximate lifetime calculation can help a caller choose between **two already native** policies. Let `F` be the paired first-report penalty, `W` the observed warm saving per additional report and `n` the number of reports after the first one. The estimated elapsed difference is `F − n × W`. Here `F = 238.602 ms` and `W = 1.502 ms`. The point estimate reaches zero at about 159 additional reports. This is an extrapolation. The first-use and warm experiments ran in separate processes and on different reserved CPUs. The first interval excludes response transport, and the warm interval includes it. The timing ranges are large enough that a deployment should validate the estimate on its own request mix.

There is no corresponding positive crossover relative to the VM in these measurements. The wider native configuration was slower on both the first report and the sustained block. The main remaining costs are visible in the compilation scope and service counts. Compiling eight whole pools for ten active identities generated 82 functions. Even after the guarded operations, the worker invoked native code 2,901 times per report. These observations support experiments with selective compilation and continuation retention. They do not by themselves identify the speedup of either change.

### Recheck the evidence from a checkout

Run `python3 -B ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/09-evidence.py` from the repository root. This command reads the checked-in records without running Lisp. It verifies the warm and first-use cohorts, reproduces the four summary tables, reconciles the observer and ordinary diagnostic counts on both architectures, and prints the configuration medians. The [audit output](../sources/09-review.txt) records the result. The command requires the PERF-07 and PERF-08 ticket scripts in this checkout.

[Checkpoint r11190](../sources/06-checkpoint.log) ran the reached Common Lisp workspace and operation study. Both architectures passed 935 tests with checks disabled and 935 with checks enabled. The [subsequent harness probe](../sources/07-build.log) validated the first-use wrapper, shared admission predicate and original report controls on both targets. Timing used x86-64 only. Integrated qualification remains a separate responsibility.

### Scope to carry forward

- **Selection.** Retain the ordinary call-selection callback for admissible operators. Do not infer a default policy from total call frequency.
- **Mutable data.** A projection cannot survive a service. Any future retained-stack implementation needs a refresh from valid roots before reusing evidence. A selected projected read currently excludes that root from the packed path, even if a particular input never takes the read branch.
- **Generalization.** The arithmetic-derived index remains an ordinary call. Reconsider more general source analysis only when its measured coverage and transfer costs justify it.
- **Compilation.** The eight pools' file sizes remained equal within each architecture. First-use time still increased. Recording only artifact size would miss the cost of analysis, generation and linking.
