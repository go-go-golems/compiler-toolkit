---
Title: Compile Java 21 integer methods through Mid and back
Ticket: CTK-JVM-002
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:25:14.446839607-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile Java 21 integer methods through Mid and back

## The contract

The [prior study](../../CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/design-doc/01-from-jvm-bytecode-to-mid-and-back-to-verified-class-files.md) demonstrated a stack join in one method. The implementation replaces fixture-specific assumptions with a shared class model, typed Mid construction and independently callable compilation functions.

Use `importJvm(bytes)` on a trusted, previously verified Java 21 class with static integer methods in a single class. Use `compileJvmMid(program, className)` on a closed Mid program with integer signatures to obtain class bytes. Class names are internal JVM names, so a package component uses `/`. There is no dependency on a JDK in either compiler. A separate conformance test invokes javac and java.

The initial profile describes static methods with distinct names, zero or more `int` arguments and one `int` result. It admits integer arithmetic, bitwise operations, shifts, signed comparisons, branches, loop-carried locals and direct calls within the same class. It excludes fields, initializers, object operations, handlers and synchronization. A javac constructor can be present because no instance is constructed by these methods. Both compiler directions require the resulting methods and constant pool to fit the [Java 21 class file limits](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.11).

## Decisions before implementation

- Use `packages/jvm` for the target and a `./classfile` subpath. Sharing the codec here lets the frontend in `apps/jvm` depend on an independent package. Adding a subpath to the existing backend workspace would couple ordinary target builds to this new code.
- Read class bytes in TypeScript. A Java helper could use the newer Class-File API but would require another process and a JDK upgrade. A bounded reader operates on `Uint8Array` and reports unsupported parts of the profile.
- Retain stack values as explicit typed block parameters and use `SsaBuilder` for local variables. Materializing an array of locals in memory would prevent direct use of the toolkit's SSA optimizations.
- Materialize definitions in JVM locals. Load all edge values before writing destinations in reverse order. This implements parallel copies even for cycles, with no scratch register allocator. The cost of the extra locals and instruction bytes is observable and must be reported. Preserving a uniform integer type for all initialized slots makes stack map generation tractable.
- Check Java verification and arithmetic behavior separately. The earlier study showed that substituting addition for subtraction passes the JVM verifier. Compare newly generated classes with Java reference methods and an independent Mid builder.

## Later

- General class loading and object initialization require a managed runtime and linking contract.
- Division needs explicit handling of the Java and Mid disagreement at the minimum integer divided by −1.
- Exceptions, floating-point and wide values require additional verification types and frame rules.
- Optimized stack scheduling should follow behavioral measurements of the conservative target.
