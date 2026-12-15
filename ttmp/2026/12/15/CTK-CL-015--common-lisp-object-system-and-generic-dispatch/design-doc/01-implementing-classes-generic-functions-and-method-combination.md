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
    - Path: repo://apps/common-lisp/src/world/expand.ts
      Note: Definition macros and lexical context
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Tracing class, slot and method identities
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Callable closures and packet control
    - Path: repo://apps/common-lisp/src/world/primitives.ts
      Note: EQL specializer comparisons
    - Path: repo://apps/common-lisp/src/world/unit.ts
      Note: Literal capture and instantiation
    - Path: repo://apps/common-lisp/src/world/world.ts
      Note: Function namespace and canonical writers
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
