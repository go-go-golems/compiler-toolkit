---
Title: From JVM bytecode to Mid and back to verified class files
Ticket: CTK-JVM-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/translate.ts
      Note: Compare the stack translator and locals handling
    - Path: repo://packages/mid/src/control.ts
      Note: Typed control flow and joins
    - Path: repo://packages/mid/src/numeric.ts
      Note: Check arithmetic compatibility
    - Path: repo://packages/mid/src/program.ts
      Note: Declare methods and build a typed Mid artifact
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:06:26.748914896-05:00
WhatFor: ""
WhenToUse: ""
---

# From JVM bytecode to Mid and back to verified class files

## A method with two destinations

A Java class file stores executable instructions, a table of constants, descriptions of fields and methods, and metadata that a Java Virtual Machine (JVM) uses when loading and running the class. A compiler can read one of these files without seeing the original source code. A compiler can also produce one without ever reading Java. This distinction gives compiler-toolkit two useful projects with a shared test.

The **frontend** takes a method from a class file and expresses its computation in Mid, the intermediate representation shared by several compilers in this repository. The **backend** takes a Mid function and makes a class that a Java program can call. The first target for both is a static method accepting one 32-bit integer and returning another. A static method has no implicit receiver. Its first argument occupies local variable slot zero. The [JVM specification on frames](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html#jvms-2.6) describes both the local slots and the separate operand stack where instructions obtain their inputs.

Consider the complete body of a method called `score`.

```java
public static int score(int x) {
    return (x < 0 ? x - 3 : x + 5) * 2;
}
```

At `x = -4`, the negative arm produces −7 and the method returns −14. At zero, the other arm produces 5 and the method returns 10. The multiplication applies to either result. Immediately before the multiplication, the JVM must have the chosen value available on its operand stack. Mid must have a definition of that value which is valid along both incoming paths. The two formats express this requirement in different ways.

A **basic block** is a sequence of instructions entered at the beginning and ending at a transfer of control. A **join** is an entry reached from more than one predecessor. Mid uses *static single assignment* (SSA), which assigns one definition to each value. A block may declare parameters. An incoming control-flow edge supplies actual arguments, much as a function call supplies values for function parameters. At this join the frontend gives the multiplication block one integer parameter. The backend must recover the same incoming value on each path and tell the JVM what its type will be there.

```mermaid
flowchart LR
    A[Java source] -->|javac| B[Input class]
    B -->|decode method and translate stack| C[Mid function]
    D[Independent Mid builder] --> E[Second Mid function]
    C --> F[Mid evaluation]
    E --> F
    C --> G[JVM backend]
    E --> G
    G --> H[Generated classes]
    H --> I[Java verification and execution]
```

The independent builder in the diagram is an important control. A backend that accidentally consults the original class, or a pair of compiler mistakes that cancel each other, could pass a round-trip test. Comparing input Java execution with Mid, and independently emitting a function produced entirely within CTK, gives each direction a separate check.

## Scope of the first decision

The recommended entry point is a class file, rather than Java source or a textual disassembly. The [class file format](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.1) specifies byte offsets, descriptors, constant-pool references and attributes precisely. Java source would add overload resolution, type inference and source-language desugaring to the task. A disassembler provides a readable inspection view, but its printed syntax is a poor substitute for the binary contract.

The experiment accepts trusted, locally compiled Java 21 fixtures. Its selected method has descriptor `(I)I`. Within this descriptor, `I` means JVM `int`, parentheses delimit the parameter list, and the trailing type is the result. The proof concerns integer expressions and forward edges with a stack join. It does not imply support for arbitrary Java libraries, class initialization with side effects or untrusted class uploads. The production design below explains the additional work required for those boundaries.
