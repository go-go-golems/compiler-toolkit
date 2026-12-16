---
Title: Implementing classes generic functions and method combination
Ticket: CTK-CL-015
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/class-layouts.ts
      Note: Slot indexing and layout ownership
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Condition slot storage and accessor definitions
    - Path: repo://apps/common-lisp/src/world/expand.ts
      Note: Definition macros and lexical context
    - Path: repo://apps/common-lisp/src/world/generic-cache.ts
      Note: Guarded reusable selections
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Tracing class, slot and method identities
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Callable closures and packet control
    - Path: repo://apps/common-lisp/src/world/method-call.ts
      Note: Lifetime of a method invocation
    - Path: repo://apps/common-lisp/src/world/output.ts
      Note: PRINT-OBJECT and stream destination
    - Path: repo://apps/common-lisp/src/world/primitives.ts
      Note: EQL specializer comparisons
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Session lifetime and initialization phases
    - Path: repo://apps/common-lisp/src/world/structures.ts
      Note: Nominal structure identity
    - Path: repo://apps/common-lisp/src/world/types.ts
      Note: Existing class registry and ordering algorithm
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: Literal capture and instantiation
    - Path: repo://apps/common-lisp/src/world/world.ts
      Note: Function namespace and canonical writers
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md
      Note: Paired benchmark evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/01-class.lisp
      Note: Baseline program for class detachment and redefinition
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/01-before.txt
      Note: Reference class inventory and results
ExternalSources: []
Summary: Plan class identity, precedence, effective slots, initialization, generic dispatch, method combination and live redefinition.
LastUpdated: 2026-12-15T10:04:59.36051335-05:00
WhatFor: Prepare a reviewed design for the Common Lisp implementation roadmap.
WhenToUse: Before starting implementation, recheck the proposed interfaces against the preceding tickets.
---

# Implementing classes generic functions and method combination

A class describes objects with common structure and behavior. An instance is one such object. A slot is a named storage location accessed through an instance. A generic function has one name and a collection of methods. A method supplies executable code for some arguments to that function. The operation that chooses applicable methods, orders them and decides which ones run is called generic dispatch.

Here is an acceptance program for the proposed implementation.

```lisp
(defclass reading ()
  ((amount :initarg :amount :accessor amount)
   (unit :initform :ms :allocation :class :reader unit)))

(defclass corrected (reading)
  ((offset :initform 1 :accessor offset)))

(defgeneric measure (sample scale))

(defmethod measure ((sample reading) (scale number))
  (values (* (amount sample) scale) (unit sample)))

(defmethod measure ((sample corrected) (scale number))
  (multiple-value-bind (n u) (call-next-method)
    (values (+ n (offset sample)) u)))

(defmethod measure ((sample corrected) (scale (eql :raw)))
  (values (amount sample) :raw))

(defparameter *sample* (make-instance 'corrected :amount 8))
(measure *sample* 3)       ;; 25 and :MS
(measure *sample* :raw)    ;; 8 and :RAW
```

AMOUNT and OFFSET are accessors. They supply a reader and a writer usable with SETF. UNIT supplies a reader only. Its :CLASS allocation makes the value shared by instances inheriting that definition.

A **specializer** constrains one required argument. In the second method CORRECTED and NUMBER are class specializers. Both arguments of the first call satisfy that method and the READING method. The method for CORRECTED is more specific because CORRECTED inherits from READING. It calls the next method, obtains 24 and :MS, adds the offset and returns both results. The second call demonstrates an EQL specializer. It matches the particular keyword :RAW. It does not match every symbol.

A single function stored on the receiver's class cannot implement this example. The scale also participates in dispatch. This guide follows the example through definition, allocation, method entry and a later change to the class.

## Domain and reference implementation state

Target synchronous Common Lisp in an existing session, including compiled and loaded files, interactive definitions, multiple inheritance, ordinary and shared slots, redefinition, generic functions specialized on any required parameters, EQL specializers, standard and user-defined method combinations, and condition integration. Support the standard built-in, structure and ordinary class categories and the standard generic function and method objects. Include class-name lookup, accessor methods, initialization hooks, method introspection and changes to existing instances. This ticket targets the [Common Lisp object protocol](https://www.lispworks.com/documentation/HyperSpec/Body/07_f.htm). Additional implementation-specific metaclass programming belongs to a separate decision.

At `ca43b40` the machine recognizes ordinary Lisp closures and host functions. The source tree does not yet provide this class and dispatch system. The earlier roadmap tickets are expected to change some of these interfaces. Read the existing files under `apps/common-lisp/src/world/` in this order.

| Entry point | Consequence for the design |
|---|---|
| `heap.ts`, `Heap.allocate('record', fields)`, `roots`, `scope` | A Word identifies a Lisp value. Records trace their fields through collection. A host map containing a Word does not keep the object alive. |
| `world.ts`, `World.symbol`, `World.setter`, `Cell.set` | Global function bindings and compound SETF names already have canonical identities. Use them for generic functions and accessors. |
| `expand.ts`, `MacroRuntime` and `syntax.ts`, `functionName` | Compile definition macros, parameter syntax, implicit blocks and local functions into ordinary Lisp. |
| `machine.ts`, `Machine.invoke`, `arguments`, `call` | One call path handles ordinary invocation, FUNCALL and APPLY. A packet is an ordered array of zero or more return values. |
| `primitives.ts`, `eql` and FUNCTIONP | Compare EQL specializers with the language's equality operation. Keep function recognition consistent with invocation. |
| `unit.ts`, `UnitBuilder.capture` and `CompiledFile.instantiate` | Files relocate literals into the receiving world. Arbitrary record and closure pointers cannot be copied from the compiler session. |

Expected dependencies are the CL-013 `world.types` service for conditions, CL-014B type specifiers and class membership, CL-014C stream and printer interfaces, and CL-014D structure descriptors and load-time initialization. Use one class identity for each registered type that denotes a class. Many type specifiers, such as a bounded integer interval, have no corresponding class. Keep that distinction explicit in FIND-CLASS, TYPEP and SUBTYPEP.

## The class graph and its storage

Distinguish class identity from the current description of its slots. FIND-CLASS retrieves a class object associated with a symbol. A redefinition of an ordinary standard class revises the existing class. Operations which merely change the name association must not rewrite every method that captured a particular class object. Use the class Word for identity, and a versioned layout record for the structure of instances.

```text
world.types: CORRECTED symbol --> corrected class Word
                                    | direct parent --> reading class Word
                                    | current layout           | shared UNIT cell
                                    v                          v
*sample* --> instance --> layout at creation              value :MS
                    |         | AMOUNT -> local slot 0
                    |         | OFFSET -> local slot 1
                    |         | UNIT   -> shared cell
                    v
             local values [8, 1]
```

The numbers in this example are illustrative offsets. Only the effective layout defines their meaning. The instance retains an explicit class reference, its layout, a vector of local values and boundness information. An unbound slot is observably different from a slot containing NIL. Use a separate boundness bitmap or a private identity unavailable to Lisp. Local vectors allow a class change without changing the instance Word. Retain obsolete layouts only while instances or executing methods still reference them.

Proposed internal operations have the following responsibilities. They extend the existing type service and use the machine of the active session. They do not create a second TypeScript class for each Lisp class.

```ts
interface Classes {
  find(name: Word): Word | undefined
  classOf(value: Word): Word
  precedence(cls: Word): readonly Word[]
  ensureCurrent(instance: Word): void
  read(instance: Word, slotName: Word): Word
  write(instance: Word, slotName: Word, value: Word): Word
}
```

Register built-in classes and their direct relationships first. Allocate identities for the mutually referring objects CLASS, STANDARD-CLASS and their necessary built-in ancestors before filling their links. Attach existing structure and condition identities. Establish initial generic functions and system methods through private registration operations. Once initialized, expose the public protocol through those same objects. This avoids attempting to implement MAKE-INSTANCE by calling itself to make its own generic function.

### Class precedence

Each class has an ordered list of direct superclasses. Its **class precedence list** orders the class and all its ancestors, most specific first. CL uses [local precedence constraints](https://www.lispworks.com/documentation/HyperSpec/Body/04_ce.htm) with a [defined tie rule](https://www.lispworks.com/documentation/HyperSpec/Body/04_cea.htm). A depth-first walk can place a shared ancestor before one of its subclasses.

Here an edge X to Y means X must precede Y. A class is ready once all of its required predecessors have already been selected.

```text
precedence(root):
    gather root and its transitive superclasses
    for each class c:
        add adjacency edges in [c, ...directSuperclasses(c)]
    result = []
    while unchosen classes remain:
        ready = remaining classes with no incoming edge from a remaining class
        if ready is empty: report inconsistent precedence constraints
        if ready contains one class: choose it
        otherwise:
            scan result from right to left
            choose a member of ready that is a direct parent of the class visited
            stop at the first match
        append chosen to result and remove its outgoing edges
    return result
```

Consider `D(B C)`, `B(A)` and `C(A)`, where A is an ordinary root under STANDARD-OBJECT. D precedes B, B precedes C, and both B and C precede A. The result begins D, B, C, A. For a tie, replace C's parent with a distinct E. After D and B, both A and C may be ready. B is the rightmost selected direct subclass of a ready class, so A goes next. Test these separately from a graph whose local orders demand both A before B and B before A. Preserve unresolved superclass names for forward definitions, then finalize relationships before an operation needs the effective layout.

### From direct slot declarations to effective slots

A direct slot belongs to one DEFCLASS form. An effective slot combines all direct definitions with the same symbol along the precedence list. Follow the [slot inheritance rules](https://www.lispworks.com/documentation/HyperSpec/Body/07_ec.htm).

- Use the allocation of the most specific definition, defaulting there to :INSTANCE. For :CLASS retain the defining class's shared cell. A subclass can shadow that definition.
- Select the first definition supplying an :INITFORM. Compile a function that retains the defining lexical environment. Repeated allocation can produce distinct mutable values.
- Combine :INITARG names by union and declared types by intersection. Track the source of each generated :READER, :WRITER or :ACCESSOR method so future redefinition can remove the generated methods it owns.
- Compile accessors with slot names. A cached offset can be used only after validating the actual layout. A method inherited from READING can run on a subclass whose storage differs.

Implement SLOT-VALUE and its writer, SLOT-BOUNDP, SLOT-MAKUNBOUND and SLOT-EXISTS-P. SLOT-EXISTS-P returns false for a missing name. For other slot operations on missing names route the operation through SLOT-MISSING. For reads of a present but unbound slot call SLOT-UNBOUND. WITH-SLOTS and WITH-ACCESSORS expand to a single evaluated instance binding and symbol macros. WITH-ACCESSORS calls the named generic functions, preserving writer dispatch.

## Construction and reinitialization

The class forms in the example define the amount initializer name :AMOUNT, the shared UNIT cell initialized to :MS, and a per-instance offset default. No default is needed for AMOUNT when :AMOUNT 8 is supplied. The [MAKE-INSTANCE protocol](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ins.htm) allows programmer-defined methods to participate throughout creation.

```text
make_instance(classOrName, supplied):
    class = resolve class designator and finalize its layout
    arguments = supplied followed by applicable missing default initargs
    validate names against slots and participating initialization methods
    instance = allocate_instance(class, arguments)
    initialize_instance(instance, arguments)
    return instance

default initialize_instance(instance, arguments):
    shared_initialize(instance, T, arguments)
```

A default initialization argument and a slot initializer have different roles. The former supplies an absent keyword/value pair. It can be consumed by a method even when no slot uses it. The latter supplies a value for an eligible unbound slot. Retain the ordered pairs. [Initialization argument rules](https://www.lispworks.com/documentation/HyperSpec/Body/07_ad.htm) give precedence to the leftmost supplied pair naming a slot, even when the names differ. Converting to a dictionary before checking aliases loses that order.

[SHARED-INITIALIZE](https://www.lispworks.com/documentation/HyperSpec/Body/f_shared.htm) applies explicit arguments and uses initializers for eligible unbound slots. T selects all slots. REINITIALIZE-INSTANCE passes a selection that ordinarily preserves existing slots without applying unrequested defaults. Updates after class changes select the newly added slots. Distinguish per-instance initialization from creation of a shared cell. A shared initform runs when the class establishes that shared storage. Constructing a second instance must not reset a value changed by the first.

Test this protocol by defining an INITIALIZE-INSTANCE :AFTER method that records a supplied keyword, allocating two instances and changing shared state. Include an unbound local, an explicitly supplied NIL, two aliases and a default form that closes over a local variable. Count value-producing evaluations as well as checking the final slots.

## Generic functions are callable Lisp objects

A generic function owns its lambda list, argument precedence order, active methods and combination policy. A method owns its qualifiers, one specializer per required argument, ordinary parameter binding code and a body closure. Qualifiers specify roles such as :BEFORE. Method selection uses the required arguments. Optional defaults execute only on entry to each invoked method.

Use one ordinary VM closure per generic function, produced by a compiled factory that captures a traced descriptor. Its body calls a shared dispatch operation with that descriptor and the arguments. Giving each function a new permanent JavaScript procedure entry would retain every deleted generic function through the host procedure array. Ordinary closures already support collection and FUNCALL. Extend class recognition to identify the generic-function closure from its descriptor or a weak association. A weak index must not root discarded closures. Count argument-list allocations from the wrapper when measuring performance.

[DEFGENERIC](https://www.lispworks.com/documentation/HyperSpec/Body/m_defgen.htm) establishes a binding or revises an existing generic function through ENSURE-GENERIC-FUNCTION. A first [DEFMETHOD](https://www.lispworks.com/documentation/HyperSpec/Body/m_defmet.htm) may create it implicitly. Evaluate EQL specializer expressions once in the method definition's environment. Keep qualifier order. Installing a method replaces the method agreeing in qualifiers and specializers. Preserve unrelated definitions when replacing methods originating in DEFGENERIC options. Implement FIND-METHOD, METHOD-QUALIFIERS, ADD-METHOD, REMOVE-METHOD and COMPUTE-APPLICABLE-METHODS against these objects.

Check [lambda-list congruence](https://www.lispworks.com/documentation/HyperSpec/Body/07_fd.htm) at installation. Required and optional counts agree, presence of trailing arguments must be compatible, and every method must accept the generic function's advertised keywords. During a call validate the [accepted keyword set](https://www.lispworks.com/documentation/HyperSpec/Body/07_fe.htm) against the generic function and applicable methods together. A keyword allowed by one applicable method cannot be rejected by another method's ordinary binder. Lower method entry with an open keyword check after generic validation. Do not add a visible :ALLOW-OTHER-KEYS pair to the argument list.

### Selection and ordering

```text
select(generic, arguments):
    verify required count
    methods = methods whose specializers all match
    if empty: return the result of NO-APPLICABLE-METHOD on generic and arguments
    sort methods by comparing required positions in generic precedence order
    validate the call's accepted keyword arguments
    return combine(generic.policy, methods)
```

For a class specializer, membership means that the class appears in the actual argument's precedence list. An EQL specializer uses the existing Lisp equality operation. Compare the first differing position in the requested order. A matching EQL specializer precedes matching class specializers. Two matching class specializers follow the order in that argument's precedence list. When the specializers agree at all positions, method combination distinguishes their qualifiers. The [standard ordering rule](https://www.lispworks.com/documentation/HyperSpec/Body/07_ffab.htm) uses argument order by default.

Add a method specialized on READING and INTEGER to the example. For the arguments CORRECTED and 3, the CORRECTED/NUMBER method wins if SAMPLE has priority. If SCALE has priority, READING/INTEGER wins. Counting the number of specialized positions or summing distances gives no general way to implement this ordering.

### Standard combination and next methods

An effective method is the executable combination for this ordered selection. Compile it to ordinary Lisp closures or verified Core. Implement [standard combination](https://www.lispworks.com/documentation/HyperSpec/Body/07_ffb.htm) with the following control flow.

```text
most specific :around
    CALL-NEXT-METHOD -> remaining :around chain
        :before methods from most to least specific
        most specific primary
            CALL-NEXT-METHOD -> next primary, if requested
        save complete primary result packet
        :after methods from least to most specific
        restore primary packet
    return the outer method's chosen packet
```

For the numeric call in the example, add an around method that records entry and exit, one before method and one after method. Expect entry, before, the CORRECTED primary, the READING primary, after and exit, in that order, with 25 and :MS still available to the caller when the around method forwards both values.

Around methods can decline to call the rest. Before and after results are discarded. An after method runs on normal completion. UNWIND-PROTECT would incorrectly run it during a transfer out of the primary. Distinguish absence of applicable methods from an invalid standard combination with no primary. A request past the end of a valid next-method chain invokes NO-NEXT-METHOD.

Compile [CALL-NEXT-METHOD](https://www.lispworks.com/documentation/HyperSpec/Body/f_call_n.htm) and NEXT-METHOD-P as lexical functions in the method body. Capture the original argument sequence and the remaining plan in an immutable invocation record. Keep method defaults outside their scope. No-argument calls forward the original actuals, even if the method assigned to parameters. Repeated calls start from the same remaining plan. The functions can escape in a closure, so a mutable variable on the current machine frame would give them the wrong lifetime. With explicit new arguments, recompute applicability and order and check the exact ordered methods against the original selection before continuing. Pass the new actuals to the next entry for ordinary defaulting.

The method wrapper can be a closure of an invocation record whose inner lambda has the original parameter bindings. Generate the implicit method block from the function name, using the accessor symbol for SETF methods. Use the existing VM for repeated and recursive calls. A host dispatcher can return the machine's existing redirected-call form to enter a compiled plan, avoiding recursion through a host evaluator for each method.

### Other combination policies

The [built-in alternatives](https://www.lispworks.com/documentation/HyperSpec/Body/07_ffd.htm) include +, AND, APPEND, LIST, MAX, MIN, NCONC, OR and PROGN. Model them through the short form of [DEFINE-METHOD-COMBINATION](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_4.htm). Honor primary qualifiers, around handling, the requested order and the single-argument identity option. Preserve operator semantics. Evaluating all methods into an array before combining would run unnecessary effects under AND and OR.

The long form needs a combination-time environment with a named generic function, combination options and ordered method groups. Match qualifier patterns and predicates, enforce required groups and requested order, and bind :ARGUMENTS in the generated effective method. Compile the resulting form with lexical CALL-METHOD and MAKE-METHOD support. CALL-METHOD names a method and an explicit list of successors. MAKE-METHOD supplies a synthetic method body. Use the same invocation record, source spans and lexical control machinery as standard combination. Surface INVALID-METHOD-ERROR and METHOD-COMBINATION-ERROR through the active condition service.

## Redefining a class while instances survive

Return to the existing `*SAMPLE*`. Redefine CORRECTED to add a local slot REVISION initialized to 2 while preserving OFFSET. A reference to `*SAMPLE*` obtained earlier must still designate the same object. Check the layout at the first access after redefinition, which may be the call to AMOUNT below. AMOUNT remains 8, OFFSET retains its current value, and an unchanged inherited UNIT still refers to the shared cell.

```lisp
(defclass corrected (reading)
  ((offset :initform 1 :accessor offset)
   (revision :initform 2 :reader revision)))
(values (amount *sample*) (offset *sample*) (revision *sample*))
;; => 8, 1, 2
```

Prefer lazy migration to finding all instances on each definition. Recompute affected subclass precedence and effective slots, publish revised layouts and invalidate dependent plans. On access, compare layout identity. Preserve enough information to distinguish a retained slot from a name dropped and later reintroduced. A transition from an old layout to its successor can carry the slot mapping. The current class need not keep an unbounded backward history.

- Follow [instance structure modification](https://www.lispworks.com/documentation/HyperSpec/Body/04_cfa.htm). Keep retained local values and boundness. When a previously shared slot becomes local, retain the former shared value and boundness for that instance.
- Compute added and discarded names under the standard rules and preserve the bound values of discarded local slots in a property list. Do not choose one arbitrary old instance as the source of a new shared value.
- Publish the instance's new storage before invoking [UPDATE-INSTANCE-FOR-REDEFINED-CLASS](https://www.lispworks.com/documentation/HyperSpec/Body/f_upda_1.htm) so a callback can access the updated slots. Protect the old storage and discarded values for as long as needed. Support MAKE-INSTANCES-OBSOLETE even when the slot names do not change.
- [CHANGE-CLASS](https://www.lispworks.com/documentation/HyperSpec/Body/f_chg_cl.htm) changes one object's class, preserving its identity and common local slot values. Pass a distinct previous-state object and the updated instance to UPDATE-INSTANCE-FOR-DIFFERENT-CLASS. Keep the previous state available throughout that protocol.

### Condition and file integration

Adopt the condition hierarchy established by CL-013. Preserve its slot values, inherited accessors, report functions and class identities. A handler for a parent condition and a method specialized on the same parent must agree about a child. A :REPORT function and PRINT-OBJECT write to the supplied CL-014C stream. Debugger callbacks can select a restart across a method activation. Use the existing dynamic control records to unwind interactions with the debugger. Keep per-call arguments, pending packets and restart references rooted throughout.

Expand definitions to operations that construct the class, method and generic function objects in the receiving world. Reuse CL-014D initializer sites where the language requires delayed values. Explicitly test definition-time EQL side effects, earlier class visibility during file compilation, loaded accessor identity and references to forward classes. For literals representing user-defined instances, implement [MAKE-LOAD-FORM](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ld_.htm) and [MAKE-LOAD-FORM-SAVING-SLOTS](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_l_1.htm) with separate creation and initialization stages. Coordinate those stages with the file loader so shared and circular references can resolve before initialization. CL-017 must persist definitions and references independently of host heap addresses.

## A measured optimization after direct search

Keep the direct selection routine as the only source of plans. Begin with no memoization. After conformance cases pass, compare that version with a cache of its output. Every cache hit must still perform call-specific keyword validation, current-layout checks and the actual method execution.

A key containing only class identities is unsound. Both :RAW and :OTHER have the same class. Only the former matches the opening EQL specializer. For each argument position with EQL specializers, record which registered specializer matches, or an explicit absence. Use the matching specializer's identity after Lisp EQL comparison. Retaining every actual argument in a cache would keep arbitrary user objects alive.

```text
key = generic identity and revision, combination revision,
      ordered actual class identities and precedence revisions,
      matching EQL-specializer identities at relevant positions
value = immutable effective method, ordered selected methods, keyword policy
```

Clear affected entries when methods, class relationships, precedence order or combination definitions change. Keep live table entries in traced storage or register and release their external roots explicitly. Keep an active invocation's plan reachable through its own record. A simple whole-world dispatch generation is a valid initial invalidation scheme if measured churn remains acceptable. A more precise dependency index would add bookkeeping for every method update. Count redefinitions, retained plans, hit and miss counts, method comparisons, allocations and end-to-end time on homogeneous inputs, alternating classes, EQL alternation and repeated class edits. Use Gate's timing protocol on the same corpus. Record regressions and choose cache retention limits from observed memory and hit behavior. If no useful gain appears, retain direct search.

### Build and qualify in order

1. Bootstrap the class registry and precedence computation. Compare the two example graphs and inconsistent local order, then check built-in types, package-distinct slot names, structures and conditions.
2. Add layouts, generated accessors and slot protocols. Exercise unbound and shared slots, lexical initforms and aliases. Force collection between construction steps.
3. Install generic function objects, ordinary methods and direct dispatch. Run the opening program, swapped precedence, SETF callables and keyword-union cases through both evaluated and loaded code.
4. Exercise before/after/around order, changed arguments, recursion, escaped and repeated next functions, empty and multiple packets, conditional short-circuiting, custom groups and transfers through cleanup or a debugger restart.
5. Add class updates and changes of class. Preserve object identity through multiple revisions and method replacement. Check that obsolete layouts and unreferenced methods become collectible.
6. Extend the pinned ANSI selection following `apps/common-lisp/test/ANSI.md` and add reviewed SBCL comparisons through Gate. Compare observable order, identities and values. Exercise the application checks in both modes and the reached checkpoint on both hosts. Benchmark direct and cached plans only after the same behavior passes.

### Recheck before implementation

Reconcile the type registry, condition representation and structure identity with their actual owners after CL-014D. Inspect the internal callback entry and bytecode verifier after earlier reviews. Resolve how effective method forms refer to captured method objects without embedding unrecoverable literals in files. Record the selected class bootstrap order and measure the wrapper allocation cost before introducing a new callable representation.

### Later

- RET4 assesses whether the object, type and control protocols share appropriate implementation boundaries.
- CL-016 proposes guarded native calls using the same identity and invalidation rules.
- CL-017 persists the file-level construction and initialization references.
- A separate metaclass extension proposal can assess nonstandard metaobject protocols.

## Integration design after the library qualification

This section updates the prospective design above at `9eb47fc`. The compiler through CL-014D passed [the 283-item checkpoint](../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/d14-checkpoint.txt) and [the replay](../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/d14-all-wait.txt). The language now has **13,999 paired registrations out of 21,829**. The object chapter contributes zero of its 805 names. There are 780 located original bodies and 25 registered names marked generated or unlocated by the baseline classifier. The remaining registrations in other chapters include programs waiting for generic functions. A complete result for this ticket combines implementation of the protocols described above, a review of individual bodies and generated fixtures, forced collection and cross-host evidence. Aggregate percentages cannot establish the behavior of a particular protocol.

### Follow one request through the current implementation

A session constructs a World and a Machine. A World owns one heap, canonical symbols and type and structure services. The Machine implements the calling convention and handles nonlocal transfers. The compiler builds syntax in an owning evaluation scope, resolves it under an Environment and lowers the resulting Core through the existing form graph. A new top-level defining macro can therefore emit an ordinary call to a private CTK procedure with quoted data and lexical functions. The compiler can put the defining unit in a file without serializing a host object.

Read these source facts before tracing the example at the top of the guide. All paths are relative to `apps/common-lisp/src/world`.

| Current file and operation | Constraint on the new implementation |
| --- | --- |
| `session.ts`, `KernelSession.process` | A form may be executed immediately, stored as a graph for loading or both. Preserve the current dynamic scope for evaluation and the separate lexical scope of load-time initializers. |
| `types.ts`, `Types.linearize`, `precedence` and `derives` | The tie-breaking algorithm already exists. Keep one implementation of the precedence rule for condition and standard classes. |
| `structures.ts`, `Structures.of` and `installStructures` | A nominal structure stores a type name and a separate class identity. Its class operations must move to the common registry. Retain the structure's own layout and constructor rules. |
| `condition-classes.ts`, `ConditionClasses.install` and `make` | Condition records have name/value pairs, report functions and inherited accessors. They already support default forms and shared cells. Make them visible to the same class and slot protocols. |
| `machine.ts`, `binder`, `invoke`, `call` and `drive` | A single registered host entry can produce independently collectible closures. The closure's second word is its capture. Direct calls, APPLY and FUNCALL use the same function object. |
| `heap.ts`, `attach`, `roots`, `scope` | One metadata provider belongs to each owner with side data. The collector follows declared edges without allocating. Pending words across callbacks require explicit temporary ownership. |
| `unit.ts`, `UnitBuilder.add`, `snapshot` and `link` | The reusable artifact contains both verified stages. Each linked graph owns its copies and uses target words. Literal capture is file-wide. Executable closures, mutable host state and addresses cannot be copied as constants. |
| `output.ts`, `printer.ts` and `streams.ts` | A printer needs the active destination stream and the surrounding print scope. Calling a formatter that independently renders a string can lose recursion and sharing context. |

```mermaid
flowchart TD
    S["DEFCLASS or DEFMETHOD source"] --> E["Existing syntax expander"]
    E --> G["Form graph with compiled lexical functions"]
    G --> C["Execute now when required"]
    G --> U["UnitBuilder with relocations"]
    U --> D["Link in destination session"]
    C --> I["Definition operation in its own world"]
    D --> I
    I --> T["Class identities and precedence"]
    I --> A["Accessors and generic function cells"]
    A --> R["Select ordered methods"]
    T --> R
    R --> P["Invoke the effective method"]
    P --> M["Machine frames and packets"]
    M --> H["Conditions and nonlocal exits"]
```

### Names, identities and ordering

A class object has three uses which a symbol alone cannot satisfy. It is the result of CLASS-OF, the stored specializer of a method and a value that can remain live after an entry is removed from FIND-CLASS. The [name association](https://www.lispworks.com/documentation/HyperSpec/Body/f_find_c.htm) and the [reported name](https://www.lispworks.com/documentation/HyperSpec/Body/f_class_.htm) can change independently. Keep these concepts separate. A fresh definition after detachment can produce a new identity. An existing class definition revised in place must retain its identity.

Expose the following **internal** services. A Word is the existing bigint handle. Symbol arguments and class arguments share this host type, so use parameter names that disclose which kind the caller must supply.

```typescript
interface ObjectTypes {
  findClass(name: Word): Word | undefined
  requireClass(name: Word): Word
  className(cls: Word): Word | undefined
  classOf(value: Word): Word
  classPrecedence(cls: Word): readonly Word[]
  defineStandard(name: Word, supers: Word[]): Word
  readonly classVersion: number
}
```

`defineStandard` receives superclass **names** in source order and supplies STANDARD-OBJECT when none is present. A subclass can mention an as yet unresolved parent. Preserve that edge and revisit it when its target becomes known. Reject inconsistent local precedence when finalizing a dependent graph. A class previously used as a parent must retain its identity after unbinding a name. `classPrecedence` returns class objects, includes the queried identity first and T once at the end. The ordinary symbol-based condition and type entry points remain available. Both use the same linearization code, with the ordered direct edges of their domain. Invalidation is a monotone revision of the class graph. Relinking a symbol or adjusting a class changes that revision. A derived layout or decision must be recomputed when an affected ancestor changes.

Choosing class identities as the universal type representation would discard interval membership, array shape, SATISFIES and arbitrary DEFTYPE expansion. Keep those operations in the type algebra. Conversely a subtype proof that one particular integer lies in a range cannot create a legal method specializer out of an arbitrary range. A type with no associated class has no FIND-CLASS entry. For an object with an implementation-specific nominal classifier, use the corresponding registered class or a representative ancestor. Keep this projection separate from the more precise TYPE-OF answers used by the existing numerical and sequence programs.

### The measured starting point

The [probe](../scripts/01-class.mjs) executes [a copy of the introductory example](../scripts/01-class.lisp) on SBCL through a Gate job. It inspects all external symbols in the reference package and compares the classes with those available in a new session. It also compiles a lexical closure in that session and checks its result after a collection. The [baseline](../sources/01-before.txt) on tree `36d4bebf6e10a63b` reports SBCL 2.2.9.debian. Of 85 reference class names only STRUCTURE-OBJECT and STRUCTURE-CLASS initially resolved. The machine had SLOT-VALUE for conditions, with no bindings for DEFCLASS and DEFMETHOD. The following output specifies a useful program history independently of the implementation.

```text
ORDINARY (25 :MS)
EQL (8 :RAW)
DETACHED T CORRECTED (25 :MS)
REVISED T :NEW (25 :MS)
```

To obtain the third line the test saves the CORRECTED class, removes the association with the symbol and invokes MEASURE on the old object. The old class is still its class. The fourth line reinstates the association, revises the class with a different OFFSET initializer and adds TAG. Reading TAG updates the object. The previous OFFSET value of one survives, so the primary answer remains 25. A system that blindly executes every initializer again yields the wrong answer. Repeating a nominal membership test by symbol after detachment also yields the wrong answer. Reproduce this sequence under stress collection and repeat it after loading the definition units into a second world.

The SBCL metaclass names in the probe include implementation-defined choices. In particular, the reference uses an internal condition metaclass and a system metaclass. Do not require those internal names to match. The [language class rules](https://www.lispworks.com/documentation/HyperSpec/Body/04_c.htm), public identity observations and the tested class ordering determine the obligations here.

### One interface for generated and system methods

A system operation such as CLASS-NAME or INITIALIZE-INSTANCE can have a programmer-supplied method. The bootstrap installs the default through the same method table that a later DEFMETHOD changes. A generated writer is an ordinary method of a generic function whose canonical name comes from `World.setter`. It has two required arguments, with the value specialized on T and the instance specialized on the defining class. A generated reader has one argument. A subsequent class declaration removes only the methods it previously installed, preserving a replacement supplied by a program.

The seam between the independent source files is small. This sketch fixes argument roles for implementation and testing. Keep it internal to the application. The first arguments called `name` below are canonical symbols. The entries of `specializers` are class objects, not their names.

```typescript
type SystemMethod = {
  optional?: number
  rest?: boolean
  keys?: Word[]
  allowOtherKeys?: boolean
  captures?: Word[]
}
interface MethodTable {
  builtin(name: Word, specializers: Word[],
          body: (args: Word[]) => Word[], options?: SystemMethod): Word
  remove(method: Word): void
  keywords(name: Word, required: Word[]): Set<Word> | undefined
  call(name: Word, args: Word[]): Word[]
}
```

`builtin` returns the method object. The generated accessor uses `captures` for slot names or other Lisp references used in the host callback. The callback cannot be registered as a new permanent entry in the machine on every class revision. Retain it in the method's metadata and release the index entry on retirement. `remove` retires a binding only if the method is still installed. `keywords` takes the actual required arguments and reports the union declared by applicable methods. An undefined result here means that an applicable declaration permits arbitrary keywords. A method which only takes a rest parameter does not, by itself, add keyword names. `call` goes through the current function binding so an override is visible.

Construct `Generics(world, machine, macros)` in `generics.ts` and pass it to `Classes(world, machine, macros, generics)` in `classes.ts`. Class data belongs to the World or to a live object in that World. Machine invocation and macro expansion use the current session. The session is responsible for installation and closing either subsystem's external roots. Use `Heap.attach` on the generic callable and method owner for outgoing edges and index cleanup. A generic function is an ordinary closure created with the existing `Machine.binder`. Supply the same callback code for all of them. Extend that existing entry to return a redirected call when the selected body can run in the VM directly. Put the capture and all other metadata on one ownership path. A weak recognition index for the callable can be maintained by registering and retiring its word with the type service. A separate callable heap representation would add branches to FUNCTIONP, APPLY, the collector and the bytecode verifier for no new behavior.

An instance uses a record prefix containing the class name and a class identity, followed by the storage description owned by the class subsystem. The prefix is recognizable by the identity of a registered standard class. A structure is still handled by its descriptor. The layout fixes a mapping from effective local names to indices, binds shared storage to the defining class and carries lexical thunks. Use a reference to swappable storage for local data. The record handle can then stay constant while the class and slot vector change. Keep the current layout alive at the class and the applicable historic layout at each outstanding instance. An obsolete class history retained indefinitely at the class root would prevent collection of old initializers and their lexical environments.

```text
class definition
    collect direct slots and compile default thunks
    compute precedence with the registered parent identities
    group direct slots by name, in precedence order
    initialize a new shared cell once at the defining class
    publish the effective layout and its accessor methods

first use after a revision
    locate the newest layout for the actual class
    compare old and current slot specifications by symbol identity
    collect discarded names and the bound values of discarded locals
    install replacement local storage with surviving values
    invoke UPDATE-INSTANCE-FOR-REDEFINED-CLASS
    continue the operation on the instance
```

A slot changing allocation requires more than copying the intersection of local names. Handle the [class redefinition rules](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm) explicitly for local-to-shared and shared-to-local transitions. A shared value inherited from another class may become the source of an instance's new local value. Conversely, a former local value may appear in the discarded property list. Preserve both unboundness and a value of NIL. For CHANGE-CLASS expose a separate previous-state record while changing the current object's class and storage. The [different-class protocol](https://www.lispworks.com/documentation/HyperSpec/Body/07_b.htm) lets user code read the prior state. Test a hook that itself calls a generic operation on the new state. Publishing the layout before the hook prevents a second migration on reentry.

### Initialization, condition and print protocols

The standard creation path first identifies the class and combines default and supplied initargs. It validates the ordered arguments against applicable slots and the relevant method signatures. There is a subtle distinction between the protocol lambda list and the names methods contribute. A built-in method can accept arbitrary initargs on entry for forwarding without legitimizing every possible name in the initialization check. The [initialization rules](https://www.lispworks.com/documentation/HyperSpec/Body/07_a.htm) define the participating methods. Use a request for method keywords at the creation, reinitialization and update sites. A probe object used in pre-allocation analysis must not become a Lisp-visible second allocation or invoke user hooks twice.

- A missing slot uses [SLOT-MISSING](https://www.lispworks.com/documentation/HyperSpec/Body/f_slt_mi.htm), with the operation symbol and, for a write, the supplied value. A present unbound slot follows the unbound protocol instead. Test how many values reach a caller. An arbitrary user-defined hook can return multiple values even when the public operation has a single result.
- Keep the condition implementation's report lookup and the creation of a condition from a compound type designator. Reuse the ordinary public slot operations and class identities. Where an internal condition record still contains literal name/value pairs, dispatch to the existing representation at the point of slot storage. Avoid saving the old global SLOT-VALUE function and calling it by accident for an unrelated class. Each condition accessor must be usable as a method and a class-based handler must agree with method selection.
- [PRINT-OBJECT](https://www.lispworks.com/documentation/HyperSpec/Body/f_pr_obj.htm) is an extensible operation with two required arguments. Use the currently bound stream. Keep the default primitive as the body of a method. The default body must not redispatch the very same request. A nested WRITE of a different object must still be able to select a user method. Exercise PRIN1-TO-STRING, FORMAT, an explicit stream, nested output, shared references and a custom condition report.

### Writing and qualifying effective methods

A method can execute after a later definition has replaced the one known to the caller. Its body can mutate a local variable, call its next method twice, return a closure that calls the next method tomorrow or raise a condition that leaves via a restart. The values needed to do this belong to a particular invocation. The selected method list lives independently of the generic's mutable list of current methods. Store both the original arguments and the ordered remainder in a traced record or in captures of ordinary compiled closures. A call to a next function creates a new continuation for the method it invokes. It must leave its own remaining sequence unchanged.

An effective method here means the selected code and control flow for a particular ordered set of applicable methods. Use the existing compiler when an effective method is constructed as source. For long-form combinations, evaluate the combination body in its definition environment with the ordered groups and options. The returned form can refer to methods, leave groups empty, synthesize a method with MAKE-METHOD and refer to the actual arguments through :ARGUMENTS. Turn live method references into lexical references in the generated callable. A saved executable file contains the combination definition and the method definitions. It must not contain a snapshot of a runtime dispatch cache.

```text
function applyGeneric(g, args)
    determine the current required argument classes and EQL matches
    select an ordered set using g's argument precedence order
    if the set is empty, invoke NO-APPLICABLE-METHOD
    check keyword names for this call
    select the combination policy
    enter the resulting invocation with the original arguments

function next(invocation, replacementArgs)
    use supplied arguments if present, else the original argument packet
    for replacements, check the ordered applicable method identities
    if the remainder is empty, invoke NO-NEXT-METHOD
    invoke the remaining plan without mutating invocation
```

For ordinary standard combination a direct primary with no auxiliary methods is a useful control. Repeated recursive calls through `Machine.call` would retain a host frame for every generic dispatch. The existing redirected call returned by FUNCALL can enter such a compiled primary without recursive host execution. The same pattern can enter a compiled combination plan. For callbacks which require synchronous results, retain the explicit frame and dynamic boundary of `Machine.call`. A stress test involving many recursive calls can distinguish these choices. Measure both maximum VM depth and whether the host stack is exhausted.

For altered calls, [CALL-NEXT-METHOD](https://www.lispworks.com/documentation/HyperSpec/Body/f_call_n.htm) constrains the ordered applicable methods. Check a changed argument crossing an EQL boundary, a changed argument of the same class that remains admissible, and an invalid call from the last method. Check the [keyword rules](https://www.lispworks.com/documentation/HyperSpec/Body/07_fe.htm) with a primary that reads &REST and a :BEFORE method declaring a keyword only that method knows. Verify the primary sees the exact supplied list. A test where all methods declare the same keywords would miss the binder defect.

### Creating and filling an object in a compiled file

[MAKE-LOAD-FORM](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ld_.htm) can return two expressions. The first computes the future object. The second can contain a literal reference to the source object and must see the already-created target object. [MAKE-LOAD-FORM-SAVING-SLOTS](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_l_1.htm) can synthesize such a pair. Save bound slot values and preserve unbound slots, without rerunning initforms. Code which only assigns the values after MAKE-INSTANCE has run cannot undo effects performed by that call.

Reuse the file's literal identity table and initializer destinations from CL-014D. Introduce a work list for the creation and completion of each newly encountered externalizable instance. The builder asks for its forms in the active compiler, compiles them as forms with a fresh lexical environment and preserves any definitions needed by the target. Allow two instances to refer to each other during initialization. A circular dependency among their creation forms is outside the supported domain of the language operation. Validate the dependencies while constructing the file.

```mermaid
flowchart LR
    Capture["Reserve literal slots for A and B"] --> A["Construct A"]
    Capture --> B["Construct B"]
    A --> FillA["Install A.next = B"]
    A --> FillB["Install B.next = A"]
    B --> FillA
    B --> FillB
    FillA --> User["Consumer sees a cycle"]
    FillB --> User
```

Compare (1) a class with an effectful slot initializer, (2) a method returning only a creation form, (3) a shared literal across top-level units, (4) a pair of cyclic instances and (5) two loads in different worlds. These cases distinguish the one-form path, the two-form path, identity within a file and isolation between loads. Ordinary #S files retain the checked structure signature introduced by the preceding ticket. Permit a user method to take responsibility when it specializes the generic protocol for a structure. Keep the existing direct representation for ordinary structural constants that need no user code.

### Experiments and completion evidence

The first comparison is a direct search among the active methods. Count the number of methods tested, number of plans made and number of entries retained for each generic. Add a reusable decision at the point where direct search would otherwise run. For a first comparison, retain the last key and plan per generic. One entry is the minimum that tests reuse and has constant retention per generic. A repeated class and a repeated EQL match can hit this entry. An alternating two-class call sequence will miss on every transition. Test a second choice only if the observed change in repeated work justifies it. The required key contains the generic revision, the class graph revision, the combination definition and the matched EQL **specializer** identities for the relevant positions. An arbitrary argument is never retained as a key. Replacement of a parent, removal of a method and a change of qualifier groups all require fresh selection.

Use the uniform calls, the alternation and class edits above as separate rows. Preserve the input sequence and checksum in every variant. Add a method with an expensive body to distinguish the share of end-to-end cost due to lookup. Compile and construct the session outside the dispatch interval and measure construction in a separate row with CL-014D's startup protocol. Report the number of selected methods, redefinitions and hits along with instructions, allocations, collections, retained heap and elapsed time. Timing belongs in `tools/bench/uu.sh` on uu. Use ordinary Gate items for all correctness probes and for validating the timing inputs. An elapsed-time observation is not a pass condition.

Check the following observable boundaries before closing this ticket.

| Boundary | Evidence required |
| --- | --- |
| Recognition | Registered public classes, class/name separation, precedence ties, forward parents, package-distinct names, condition, structure, method and generic-function TYPEP and CLASS-OF. |
| Storage | Subclass accessors, read/write and MAKUNBOUND, default precedence, local, shared and inherited slots, the prior object during CHANGE-CLASS, updated descendants and forced obsolescence. |
| Calls | The opening program, the four reference observations above, lambda-list congruence, keyword union, EQL and argument order, before/primary/after and around methods, short and long combinations, escaped next functions, return values and transfers. |
| Code lifetime | Replacing a method while a call is active, dropping the last ordinary reference, collecting and checking the old closure survives only while a retained method or continuation needs it. |
| File and output | Fresh-world definition replay, two-phase object literals, stable sharing, existing streams, reports and print scopes. |
| Historical evidence | Preserve all earlier paired names, review the object chapter against the pinned input and SBCL, record non-paired observations separately and run the merged checkpoint on both architectures. |

The development base is `9eb47fc`. The first probe used `npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/class-probe` with this ticket's `gate/40-class.ts` linked for that request. Use the numbered configurations for the class, method, object archive and integration suites. Keep submitted command transcripts, reducers and comparison scripts in this ticket. The [prior coverage calculation](../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/42-evidence.py) documents the registered identity union. Extend that calculation with a disjoint new cohort and retain the exclusion reasons. A printed match in an unreviewed fixture does not establish a new paired identity.

### Later

- RET4 reviews the distinction between the condition storage format, standard instance storage and structural layout after the public protocols work.
- CL-016 checks the same method and definition invalidations at native call boundaries.
- CL-017 validates persisted units and runs them in an independent process with explicit host capabilities.
- CL-018 handles the remaining conformance fixtures and the integrated release criteria.
- Portable CLOS is the scope here. A separate MOP proposal would require a stated compatibility target and programs that depend on it.

## Additional prerequisite from the object fixtures

The initial source review uncovered a dependency on `universe.lsp`. Its random-state collection is instantiated with MAKE-RANDOM-STATE. That object participates in checks of class identity and predicates. Supplying NIL or a dummy record in a reduced fixture would change that domain. Bring the standard operations forward from the remaining data work into CL-015. This change also tests whether the newly bootstrapped library can supply a readable standard data representation and its operations without adding a special kind to the collector.

[MAKE-RANDOM-STATE](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_rnd.htm) makes a fresh object, either copying the selected state (including the dynamic default on NIL) or seeding it when the argument is T. [RANDOM](https://www.lispworks.com/documentation/HyperSpec/Body/f_random.htm) accepts a positive integer or positive finite supported float and an optional state. Results are nonnegative, strictly below the limit and of the corresponding numeric kind. The [printing requirement](https://www.lispworks.com/documentation/HyperSpec/Body/22_acj.htm) calls for a state that the same implementation can read back. The reference's private sequence or printed representation is not part of the result.

Use the existing ordinary DEFSTRUCT mechanism for RANDOM-STATE with a single unsigned 64-bit counter. The system can then use its existing constructor, predicate, read syntax, checked slot writer, target-world structure relocations and managed storage. A private helper obtains an initial seed from two 32-bit host samples. The minimal Node probe verified that the combined bigint lies in the unsigned 64-bit interval. This is ordinary pseudorandomness. There is no security application in this task.

Implement the generator and sampling in `apps/common-lisp/lib/random.lisp`, registered in `lib/manifest.json`. The fixed-increment [SplitMix64 generator](https://prng.di.unimi.it/splitmix.c) supplies the word transition, mixing constants and shift distances. Every counter value is valid. A counter copy therefore gives an exact independent sequence. Delegating every draw to a host random function would make the state uncopyable. An application-local copy of the binary float layout is also unnecessary. The current INTEGER-DECODE-FLOAT operation returns the exact integer significand and power-of-two exponent, including subnormal floats, as implemented in `src/world/real.ts` and `floats.ts`.

```text
below integer n
    draw enough generator words for integer-length(n - 1) bits
    keep that many bits
    reject and draw again if the candidate is at least n
    return the candidate

below floating n
    decode n as m times 2 raised to e
    sample an integer q below m
    convert q to the format of n and scale by 2 raised to e
```

The integer method avoids modulo bias and uses the least bit width covering the range. With that width the acceptance probability exceeds one half under uniform draws, or is one for a power of two. The float sample is exactly representable because it uses fewer than or as many bits as the finite significand and the same power of two. Even when the limit is the smallest subnormal the operation remains defined and returns zero. The algorithm uses an evenly spaced grid, not a uniform distribution over float encodings.

Check a known sequence from a fixed counter, two independent copies under alternating integer and float limits, mutation isolation under a dynamic binding, the smallest subnormals, a limit spanning more than one generator word, a read/write round trip with reader evaluation disabled and a file link into an independent session. SBCL comparisons should use bounds, types and reproducibility properties. Recheck the earlier library suite as well as the original object fixtures. The shared state adds one unit of library work to the integrated startup comparison.

### Ordering load forms in the existing literal graph

The design in the compiler integration section now has a concrete ordering rule. The supported source programs include literal named classes, instances with user-provided MAKE-LOAD-FORM methods, ordinary structures with or without a more specific method, and references through conses, vectors, arrays and structure slots. Creation dependencies must be acyclic. Initialization dependencies can contain cycles. One file can refer to an object more than once. Each distinct load reconstructs it once. The existing compact structure layout with loader checks remains the implementation-defined representation when no user specialization applies.

The simplest implementation would emit all constructors before all initializers. This fails when a constructor inspects another object's initialized contents. The rules in [MAKE-LOAD-FORM](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ld_.htm) require prompt initialization wherever dependencies permit. A depth-first recursive implementation risks exhausting the host stack on long chains. The toolkit already provides an iterative Tarjan implementation, `tk.std.scc(tk.view.graph({ nodes, succ }))`, used for call graphs in `packages/mid/src/opt/inline.ts`. The same graph operation can order compiler-generated forms without adding a general-purpose scheduler.

The compiler expands the two forms in the null lexical environment. The method itself gets the dynamically scoped compiler environment handle for its call. Reserve the original word's file slot before looking at its generated forms. Both existing LOAD-TIME-VALUE expressions and MAKE-LOAD-FORM produce a program with that slot as destination. A second program has no destination. Its effect is to fill the object produced by the first program.

```text
consumer references A
    A.create       requires B.create and prefers B.initialize
    B.initialize   requires B.create and A.create
    B.create       has no prerequisites
    A.initialize   requires A.create

possible emission     B.create   A.create   B.initialize   A.initialize   consumer
```

A mandatory edge points from a program to the creator of every referenced result, even when reached through data. Each initializer also requires its own creator. Add a preferred edge for the corresponding initializer whenever another object is used. Compute strongly connected components over both edge kinds, then order each cyclic group using only mandatory edges. A mandatory cycle means that some creation form requires its own result. The compiler reports `circular creation forms` while ordering the programs. All emitted units go through the existing graph linker and visitor. No Lisp object address, temporary environment handle or method body is captured by the file.

The acceptance cases include an initialized child inspected by a parent creator, mutual references through a vector, class lookup in a second world, a load-time site nested in a generated form, reloading after collection, and a creation cycle. Persisting the resulting verified unit and restoring it in a second process remains in CL-017.

## What landed and how to verify it

The application checkpoint uses `791f3fd`. The separate compiler and program study is in `801f441`. Use the public `Session` in `apps/common-lisp/src/index.ts` for the examples. The following code exercises dispatch, then resolves contextual help without invoking a Lisp method.

```ts
const s = new Session()
try {
  s.evaluate("(defmethod marker ((x integer)) (1+ x))")
  const dispatch = s.dispatch()
  dispatch.clear()
  s.evaluate("(list (marker 1) (marker 2))")
  const initial = dispatch.describe()
  const detail = dispatch.help()
  dispatch.policy('last').doc(({ params }) => ({ summary: params.mode }))
  const next = dispatch.help()
} finally {
  s.close()
}
```

The policy switch takes effect at the next call in that session. Only `help` runs the documentation callback. Both `clear` and `policy` empty the selection entries and reset counters. A public `DispatchControl` omits the internal selectors and retirement callbacks even after a fluent call. The type examples in `test/generic-cache.test.ts` check this distinction.

### The actual representation

The standard instance holds four fields. Its separate vector permits resizing and permits the previous-state view passed to the change-class method. The layout is a traced cell with a link to its successor. A class descriptor keeps its latest layout alive. An old instance can retain several intermediate revisions. Access traverses them in order so removing and subsequently reintroducing a slot does not recover a discarded value. The measured edit workload retained 9,728 extra arena words before a final slot query and none after the query and collection. RET4 will examine this effect.

```text
name association ----> class identity ----> descriptor
                              ^                    |
standard record   [marker, class, layout, locals]   |
                                    |       |      v
                                    |       |   current owner
                                    |       |      ^
                                    v       |      |
                                 old owner  |      |
                                    |       v      |
                                    |    values    |
                                    +----> ... ----+
```

Read `class-forms.ts` for declarations, `class-layouts.ts` for the effective slot map and migration, `classes.ts` for the protocol and `object-protocol.ts` for condition and structure access. A standard record and its vector cost six words plus the local slots, including both headers. The condition record still stores its type followed by alternating name and value fields. Shared fields and the special representation of unbound slots require semantic tests in either representation.

### Applying and caching a method

`generic-dispatch.ts` computes ordered applicability. `generic-cache.ts` memoizes that answer on a generic function while the method revision, class version and combination cell version agree. The key includes a class for each required parameter and a matching specializer in each relevant EQL position. A nonmatching argument never becomes part of the retained key. `method-call.ts` gives each activation a traced next-method context. `method-effective.ts` and `method-combinations.ts` let user combinations generate executable forms. Both system and ordinary methods use the same applicability and keyword rules.

- The two-entry policy is the default. With alternating classes the one-entry case missed 13,312 times and two entries missed twice. On the repeated + combination the median paired speedup over direct search was 17.888. With a larger method body the factor was 1.020.
- On 4,864 class edits both calls per iteration missed. The second was a system protocol call. Treating the total as one call per source operation gave a false failure in the first workload assertion.
- The [performance report](../analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md) gives the exact engine, machine, startup, compile, load, throughput, GC, size and memory boundaries. The repeated startup study in [cl15-startup.csv](../sources/cl15-startup.csv) shows 3,117 retained words for a library session compared with 1,964 at CL-014D.

### Evidence and outstanding work

The [checkpoint](../sources/cl15-r7401.txt) completed 286 items. Common Lisp ran 632 tests in each mode on each architecture. The [additional campaign](../sources/cl15-r7407.txt) completed 79 items. Reproduce the named campaign with `bash ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/05-replay.sh` from the repository root and run `python3 ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/42-evidence.py` to rebuild the [registration ledger](../sources/42-coverage.tsv) from archived observations.

| Cohort | Executed registrations | Comparable outcomes | New identities |
|---|---:|---:|---:|
| Objects | 805 | 805 | 805 |
| Structures | 1,394 | 1,394 | 95 |
| Class clients | 84 | 84 | 84 |
| Documentation | 58 | 57 | 57 |

The union now covers 15,040 of 21,829 distinct names. The remaining 6,789 include DOCUMENTATION.FUNCTION.T.9 which encounters APROPOS first in a list with 26 missing bindings. Its outcome is unresolved. The supplemental 28 long-combination examples exercise a file outside this denominator. The transition matrix satisfies all 42 specified expectations. The retained unbound shared slot disagrees with the local SBCL 2.2.9.debian observation. Review [CLHS 4.3.6](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm), [the observations](../scripts/11-records.tsv) and [the class diary](../log/04-standard-class-layout-and-instance-maintenance-diary.md) before changing that expectation.

### Later

- RET4 evaluates common slot metadata and revision costs against the evidence above.
- CL-016 must preserve method contexts, multiple values and active transfers when compiled code calls generic functions.
- CL-017 owns the durable file format and system function availability.
- CL-018 must account for the remaining named programs, including the incomplete documentation case.
- User metaclasses and a full Metaobject Protocol need a separately specified extension surface.
