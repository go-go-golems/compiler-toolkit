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
RelatedFiles:
    - Path: repo://apps/jvm/src/decode.ts
      Note: Instruction and dataflow checks
    - Path: repo://apps/jvm/src/index.ts
      Note: Operand stack and local-variable SSA
    - Path: repo://packages/jvm/src/classfile.ts
      Note: Bounded class model and constant pool
    - Path: repo://packages/jvm/src/code.ts
      Note: JVM branch patching and stack maps
    - Path: repo://packages/jvm/src/index.ts
      Note: Mid instruction and edge lowering
ExternalSources: []
Summary: Implementation, reproducible checks and measured costs of the static integer Java 21 frontend and Mid backend.
LastUpdated: 2026-12-13T17:25:14.446839607-05:00
WhatFor: Use the compiler APIs and understand the initial scalar domain.
WhenToUse: When reviewing emitted class files, extending JVM support or rerunning the differential test.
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

## Implementation report

### One interface for each direction

The implementation in `436efd0` exposes two operations. The first is a compiler frontend. Its output is a regular `MidProgram`, carrying the module description, SSA functions and feature information. The second is a target that consumes such a program and returns a `Uint8Array`. There is no requirement that the input program came from the JVM.

```ts
import { importJvm } from '@go-go-golems/ctk-jvm-frontend';
import { compileJvmMid } from '@go-go-golems/ctk-jvm';
import { readClass } from '@go-go-golems/ctk-jvm/classfile';

const program = importJvm(inputBytes);
const result = program.ir.run('score', [-4], {});
const outputBytes = compileJvmMid(program, 'Imported');
const classInfo = readClass(outputBytes);
```

For the input below, `result` contains −14. The JVM frontend exposes public static methods as Mid exports. Nonpublic methods can be called by other methods in the same program. Their emitted versions are private static methods. Calls use the declared Mid function index. This matters when a caller is defined before its callee and when an exported method has a different name from the one in the IR. The compiler does not copy the input class name or its constructor.

```java
public final class Input {
    public static int score(int x) {
        return (x < 0 ? x - 3 : x + 5) * 2;
    }
}
```

The input reader accepts Java 21 version 65.0 classes in the [frontend profile](../../../../../../apps/jvm/README.md). The [target profile](../../../../../../packages/jvm/README.md) is expressed separately in Mid terms. For example, Mid `select` is accepted by the target although no single JVM bytecode instruction performs this operation. The target emits a conditional and two paths that push one integer. Reimporting that class gives an ordinary Mid join. Correct outputs can have different graphs from their inputs.

### How the class reader identifies a computation

The class-file model is in [classfile.ts](../../../../../../packages/jvm/src/classfile.ts). `Reader` bounds each read against the surrounding byte range. Every attribute payload becomes a bounded subarray, and the reader for `Code` works only on that subarray. Constant pool entries are inspected by tag before use. A reference to a static method is resolved through its owner and `NameAndType` pair to a name and a descriptor. A descriptor specifies the input and output types. In this implementation `(II)I` consumes two integers and returns one. The decoder checks that the call names a method in the same class with that descriptor.

The [JVM class-file representation](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.4.7) uses modified UTF-8, which encodes a zero code unit in two bytes and a supplementary character as two encoded surrogate code units. The reader and writer implement this directly. The [class-file tests](../../../../../../packages/jvm/test/classfile.test.ts) exercise zero, non-ASCII and supplementary characters, wrong constant kinds, descriptor limits and every strict prefix of a generated identity class.

The reader assumes verified input. It does not compare incoming `StackMapTable` entries against an independent implementation of the full JVM verification rules. Unneeded attributes are skipped. It cannot preserve reflection metadata, source lines, annotations or constructors across a translation. These are meaningful limitations for a class transformer. Here the API extracts executable scalar functions into an IR and builds a fresh class for selected computations.

### Stack parameters and evolving local slots

In `score` the conditional consumes `x`, and each arm leaves one integer on the operand stack. The frontend must preserve both the height of the stack and the identity of the value that arrived. [The decoder](../../../../../../apps/jvm/src/decode.ts) determines instruction boundaries and divides the code into basic blocks. It computes each reachable block's stack height and the set of locals that have a value on every incoming path. A worklist propagates the states. Stack heights must agree at a join. The set of initialized locals becomes the intersection over all incoming paths.

For the supported instructions, every operand takes one word and has verification type `int`. This is what makes a height sufficient for the operand stack in this profile. The initialized-local intersection answers a different question. A slot may have the same type on the paths where it has a value, while some path has never assigned it. The importer must diagnose an uninitialized read before constructing Mid. The shared SSA helper otherwise supplies a zero for variables read before their first write.

[The translator](../../../../../../apps/jvm/src/index.ts) creates open labels through `MidControl`. Each label has one explicit integer parameter per stack entry. An incoming edge supplies the current stack, in order, after the branch instruction has consumed its operands. As a result, the two arithmetic paths through `score` lower to the following operations, shown with descriptive names.

```text
negative(x)       jump chosen(x - 3)
nonnegative(x)    jump chosen(x + 5)
chosen(value)     ret value * 2
```

Now consider the second method.

```java
public static int sumTo(int n) {
    int sum = 0;
    while (n > 0) { sum += n; n--; }
    return sum;
}
```

The stack at the loop header is empty. Both `sum` and `n` change after an iteration. They require loop parameters even though neither arrives on the operand stack. The frontend registers local writes with `SsaBuilder.writeVar` and obtains their current definitions using `readVar`. It seals the open labels after building the predecessor edges. In this example the header has an initial transfer carrying `(n, 0)` and a backedge carrying `(n − 1, sum + n)`. For `n = 3` these states are `(3, 0)`, `(2, 3)`, `(1, 5)` and `(0, 6)`. The final iteration test exits with 6. A separate unit fixture jumps back to bytecode PC 0. The frontend creates a Mid prologue so that this jump targets the first bytecode block while the Mid function entry remains predecessor-free.

This separation between operand stack and local slots makes dataflow visible to the toolkit without introducing a memory region for Java locals. Both `tk.std.verifySSA` and `verifyMid` run before the frontend returns.


### Why the independent program exchanges two arguments

The [JDK comparison](../scripts/01-openjdk.mjs) independently builds a Mid function with three loop parameters. A nonzero count jumps back to the same block, exchanging the first two parameters and decrementing the count. The exit returns the difference between the first two parameters.

```text
entry(x, y, n)      jump loop(x, y, n)
loop(a, b, count)   br count, loop(b, a, count - 1), exit(a, b)
exit(left, right)   ret left - right
```

The test uses nonnegative counts obtained by masking the input to four bits, which bounds the number of loop iterations and includes zero, odd and even counts. This is a correctness test of the order of updates. A compiler that stores `b` in the slot for `a` before loading the old `a` loses one value. Its result after a single iteration would be zero instead of `y − x`.

The [target](../../../../../../packages/jvm/src/index.ts) emits each nonconstant definition into its own local slot. On a transfer it loads all arguments in order and only then stores them in reverse order. For the loop edge, the operand stack contains `[b, a, count − 1]` at its deepest point. Storing the third, second and first slots in that order implements the simultaneous update. The measured maximum stack depth for this method is three. Constants can be loaded directly wherever needed and require no permanent slot. Calls stay in their original order and execute once per visit, including when later arithmetic uses the result multiple times.

### Byte offsets, local types and stack maps

The [instruction writer](../../../../../../packages/jvm/src/code.ts) treats a label as a target whose byte offset can be supplied later. An unconditional transfer emits `goto_w` with a placeholder. At finalization the writer patches the signed displacement relative to the opcode. An ordinary conditional has a signed 16-bit range. The target uses it only to skip one five-byte `goto_w`. The fixed displacement is eight bytes, accounting for the three-byte conditional itself. The desired arm is adjacent to this pair. The other arm can be anywhere in the method. This trades space for one-pass layout even if the ultimate destination is too far for a short branch.

A stack map describes the types at a branch target before the first instruction at that target executes. Parameters already have integer slots. The prologue initializes the other slots with zero so that every target sees the same local types. This initialization is independent of the frontend's check for uninitialized Java locals. In the backend it creates a uniform verifier state for a graph already checked by Mid. Every actual use reads a dominating definition or an incoming block parameter.

The first explicit map is a `full_frame`. Later entries use `same_frame_extended` when the operand stack is empty and `same_locals_1_stack_item_extended` when joining a materialized comparison or selection result. The [StackMapTable specification](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.7.4) encodes the first PC directly, with later deltas equal to the new PC minus the previous PC minus one. All entries are computed from final code positions. The JDK test lets an independent verifier check the result.

## Measured behavior

### What ran

The coordinator ran gated on local x64. The [workspace result](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-second.txt) includes both type checks and both test modes. The [frontend log](../sources/2f5eb3-j4.txt) records five passing tests per mode. The [backend log](../sources/2f5eb3-j5.txt) records six, including the class-file cases. The [JDK verdict](../sources/jdk.txt) and [full execution transcript](../sources/openjdk-run.txt) record a separate differential test on OpenJDK 21.0.13.1.

The input has three public methods and two private helpers. `score` exercises a nonempty stack join. `sumTo` exercises mutable locals at a loop. `mix` calls `score`, a private shift and XOR calculation and a zero-argument helper returning −70,000. This constant needs an integer constant-pool entry. The shift cases exercise signed and unsigned right shifts and negative or oversized shift counts. The independent `swap` function has no input class dependency.

The driver compiles Java source with `javac --release 21 -g:none` and compiles a second Java class that directly calls the generated methods. It then invokes `java -Xverify:all`. The fifteen base inputs include both signed endpoints, both sides of zero, and adjacent values around overflow in the two arms of `score` and in the final multiplication. Derived arguments use a bounded loop count and a shift count computed from the base value. Each mode therefore covers 60 method/input combinations across four methods. Some derived loop counts repeat. This is a targeted sample, not an exhaustive enumeration.

For each Java method the script compares the original JVM result against three measurements, namely execution of the generated class, evaluation of the imported Mid and evaluation of Mid obtained by importing the generated class. For `swap`, the expected result is the signed 32-bit difference in the order selected by count parity. It checks JVM execution, execution of the independently built graph, and execution after reimport. All comparisons passed in each toolkit mode. For example, `x = −4` gives `score = −14`, `sumTo(12) = 78`, `mix = 1,610,682,722` and `swap = 31`.

### A deliberate miscompilation

I temporarily changed only the JVM instruction chosen for `i32.xor` from exclusive OR to inclusive OR. Both consume two integers and leave one integer, so the JVM accepted the class. The [ordinary importer comparison](../sources/7970a6-j2.txt) reported −1 instead of 69,999. Independently, [the Java comparison](../sources/7970a6-j3.txt) obtained 69,985 where the reference `mix` at −4 returned 1,610,682,722. The [fault verdict](../sources/jdk-fault.txt) rejected both checks. I restored the implementation and verified the compiler sources matched the committed version. [The repaired five-suite run](../sources/jdk-repaired.txt) passed all nine gate items. This is evidence that both checks can distinguish a structurally valid but incorrect target operation.

### The cost of materializing SSA definitions

The measured values below come from the class-file reader on the actual compiler outputs. The table distinguishes method code bytes from the size of the surrounding class.

| Method | javac code bytes | CTK code bytes | javac stack | CTK stack | javac locals | CTK locals |
|---|---:|---:|---:|---:|---:|---:|
| `score(I)I` | 16 | 87 | 2 | 2 | 1 | 6 |
| `sumTo(I)I` | 18 | 86 | 2 | 2 | 2 | 6 |
| `mix(II)I` | 15 | 49 | 3 | 2 | 2 | 7 |
| `scramble(II)I` | 13 | 55 | 3 | 2 | 2 | 8 |
| `bias()I` | 3 | 9 | 1 | 1 | 0 | 0 |
| `swap(III)I` | independent | 86 | — | 3 | — | 10 |

The five imported methods contain 65 code bytes in the input and 286 after emission. The complete classes contain 451 and 747 bytes respectively. The independent class is 248 bytes. The class sizes include different constant pools, stack maps and method inventories because the input includes a constructor. These are observations about bytecode size. The experiment did not measure JVM throughput.

The zero-argument `bias` shows a specific source of overhead. javac can emit a two-byte `ldc` and a one-byte return. The frontend's prologue transfers to the first bytecode block, which currently costs five bytes for `goto_w`. The target then emits a three-byte `ldc_w` and the one-byte return. This accounts for all nine bytes despite there being no local slots to initialize. For a method with several definitions, each local adds a prologue store, a defining store and later loads. Lower stack usage in `mix` and `scramble` does not offset those extra instructions.

The next target optimization should remove unconditional jumps to an adjacent successor, including the prologue transfer. Then share an analysis for legal single-use expressions with the Wasm stackifier and measure changes to local counts. Comparing byte sizes before and after those changes is useful. Requiring exact agreement with javac would make valid branch layouts fail.

## Reproduction

Run these commands from the workspace root in a tmux session after installing the workspace dependencies. The Java comparison requires a Java 21 JDK. The ticket suite uses the local x64 gate. Its link is local to the checkout. The reference base identifies the tree before implementation.

```sh
ticket=ttmp/2026/12/13/CTK-JVM-002--implement-a-java-21-class-file-frontend-and-scalar-jvm-backend
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base bbaa365 \
  --suites test/packages/jvm,typecheck/packages/jvm,test/apps/jvm,typecheck/apps/jvm,jvm/openjdk
npm run -s gate -- unlink 73-jvm.local.ts
```

The [suite](../gate/73-jvm.ts) calls [the script](../scripts/01-openjdk.mjs) in both toolkit modes. It creates a fresh temporary directory and removes it when finished. The Java tool versions and all class measurements appear in the job log. The Java tools are not included in the gate's standard tool fingerprint list. Keep the recorded version with the result and force a fresh comparison after changing JDKs.

## Later

- General class loading and object initialization require a managed runtime and a linking contract.
- Division needs explicit handling of the Java and Mid disagreement at the minimum integer divided by −1.
- Exception handlers, floating-point and wide values require additional verifier types and frame rules.
- Arbitrary class uploads require a complete trust boundary and input resource limits beyond this verified-input compiler.
- JVM execution in the workbench and native execution of imported classes need separate runner integration.
- Persisting JDK conformance in shared CI requires a declared JDK toolchain and gate fingerprint.

## Additional coverage from OpenJDK

OpenJDK uses [jtreg](https://github.com/openjdk/jtreg) to run regression tests. Its [FAQ](https://github.com/openjdk/jtreg/blob/master/src/share/doc/javatest/regtest/faq.md) distinguishes the HotSpot, JDK and language-tool suites. The HotSpot compiler cases are the most direct source of small integer methods for this target. The JDK library tests presume an implementation of library services. Language-tool tests primarily exercise Java source processing. Neither is the current purpose of the bytecode importer.

The new `jvm/jtreg` comparison takes integer method bodies from [OpenJDK C2 IR tests at revision `f563cf09856563245a02ed11a56265597d214b24`](https://github.com/openjdk/jdk/tree/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests). Each selected file declares GPL version 2 only in its header. The [manifest](../scripts/jtreg.json) records the upstream path, immutable revision, individual SHA-256 digests, explicit exclusions and expected method counts. [The fetcher](../scripts/02-fetch.mjs) downloads the originals to the gate's third-party cache. The repository carries the selection and comparison code. None of the original test files or generated Java classes are vendored.

| Upstream file | Methods selected | Explicit exclusions |
|---|---:|---:|
| [AddINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/AddINodeIdealizationTests.java) | 25 | 4 |
| [AndINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/AndINodeIdealizationTests.java) | 2 | 0 |
| [LShiftINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/LShiftINodeIdealizationTests.java) | 23 | 7 |
| [MulINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/MulINodeIdealizationTests.java) | 13 | 1 |
| [OrINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/OrINodeIdealizationTests.java) | 3 | 0 |
| [RShiftINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/RShiftINodeIdealizationTests.java) | 4 | 6 |
| [SubINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/SubINodeIdealizationTests.java) | 21 | 0 |
| [URShiftINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/URShiftINodeIdealizationTests.java) | 2 | 0 |
| [XorINodeIdealizationTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/XorINodeIdealizationTests.java) | 18 | 3 |
| [DeMorganLawIntTests.java](https://github.com/openjdk/jdk/blob/f563cf09856563245a02ed11a56265597d214b24/test/hotspot/jtreg/compiler/c2/irTests/DeMorganLawIntTests.java) | 4 | 0 |
| **Total** | **115** | **21** |

The counts concern the selected declaration pattern in these ten files. They do not describe the full HotSpot suite. Excluded cases reference fields of the harness, runtime-generated constants, helper objects or external methods such as `Math.min` and `Math.max`. A further extension would need an explicit linking model for these dependencies.

### What changes when adapting the tests

[The comparison](../scripts/03-jtreg.mjs) keeps each selected method's body and parameter list. It puts the declarations into a temporary class, changes instance methods to static methods, and retains the original file header. The harness annotations, driver code and C2-specific assertions are omitted. The temporary source is compiled by `javac --release 21 -g:none`. This exercises actual upstream expressions. It does not execute jtreg or test whether HotSpot produces a particular internal optimization.

The application is validated on thirteen deterministic argument vectors. The list includes uniform zero, minimum and maximum integer tuples, all four sign combinations of 10 and 20, the two orders of the signed endpoints, and shift counts of 31, 32, 33 and −1. These exercise the effective shift distance on either side of the JVM's five-bit mask, including a negative count. The last vectors include alternating bit patterns. The deterministic inputs replace the upstream random component. A method receives only the prefix matching its arity, so several rows can exercise the same effective arguments for a unary method.

For each row, a Java driver calls the javac-produced wrapper and the class emitted from its Mid translation under `java -Xverify:all`. The original Java result is also compared to both the imported Mid and the Mid obtained by reimporting the emitted class. Both toolkit modes run these comparisons. The score is a count of method and input combinations checked by this adaptation. It is neither a Java compatibility certification nor a count of upstream assertions executed.

### Reproduce the upstream comparison

The first invocation requires access to the pinned upstream source. After that the fetcher rechecks the cache. Run the following from the repository root with a JDK 21 installation, curl and the workspace dependencies available.

```sh
ticket=ttmp/2026/12/13/CTK-JVM-002--implement-a-java-21-class-file-frontend-and-scalar-jvm-backend
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base bbaa365 --suites jvm/jtreg
npm run -s gate -- unlink 73-jvm.local.ts
```

The [initial run](../sources/jtreg-initial-run.txt) checked 114 methods in each toolkit mode. Reviewing the selected declarations exposed that `combineConstants` in the multiplication file places its opening brace immediately after the closing parenthesis. The extractor now accepts either spacing and the manifest requires that method in the count.

[The expanded gate](../sources/jtreg-expanded.txt) passed in six seconds on tree `67ed926ede62427e`. [Its full transcript](../sources/jtreg-expanded-run.txt) lists each selected method and confirms **115 methods × 13 vectors = 1,495 rows in each toolkit mode** on javac 21.0.13.1. The two runs exercise the same programs. The number of distinct source methods is 115.
