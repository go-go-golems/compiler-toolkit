# Java 21 integer bytecode to Mid

`@go-go-golems/ctk-jvm-frontend` translates a previously verified class to a Mid program. The example consumes bytes from a caller, executes a method with no callees, then emits a new Java class with [the separate JVM backend](../../packages/jvm/README.md). Use `--conditions=ctk-source` in this workspace.

```ts
import { importJvm } from '@go-go-golems/ctk-jvm-frontend';
import { compileJvmMid } from '@go-go-golems/ctk-jvm';

const program = importJvm(inputBytes);
const [answer] = program.ir.run('score', [-4], {});
const outputBytes = compileJvmMid(program, 'Output');
```

For a sample `inputBytes`, compile the following with `javac --release 21 -g:none Input.java` and read `Input.class` into a `Uint8Array`.

```java
public final class Input {
    public static int score(int x) { return (x < 0 ? x - 3 : x + 5) * 2; }
}
```

The example returns −14. Direct calls within a class are preserved by the compiler. To execute methods with callees using the Mid evaluator, provide the ordinary Mid call context.

```ts
const ctx: { call(index: number, args: unknown[]): unknown[] } = {
  call: (index, args) => program.ir.run(program.module.names!.get(index)!, args, ctx) as unknown[],
};
```

## Input profile

Supply trusted, previously verified Java 21 version 65.0 classes that extend `java/lang/Object` directly, with no interfaces, fields or class initializer. Constructors are ignored. Each remaining method must be static, concrete, unsynchronized, named uniquely, and take zero or more `int` arguments and return one `int`. Public methods become exports. The supported constant pool contains UTF-8 strings, integers, class names, method references and name-and-type pairs.

Supported instructions include `nop`, integer constants, `bipush`, `sipush`, integer `ldc` and `ldc_w`, integer locals and increments including `wide` forms, `dup`, `pop`, `ineg`, add, subtract, multiply, bitwise operations, shifts, signed integer conditions, `goto`, `goto_w`, same-class `invokestatic` and `ireturn`. The frontend preserves operand-stack joins through typed block arguments. It computes local initialization and translates mutable slots through Mid's SSA builder.

The importer does not verify arbitrary class files, preserve class attributes, or implement object, exception or runtime linkage semantics. Do not use it as a verifier or expose it directly to untrusted uploads.

## OpenJDK verification

The shared gate schedules `jvm/openjdk` and `jvm/jtreg` on x64 when a change reaches the JVM workspace. The [OpenJDK driver](conformance/01-openjdk.mjs) uses Java 21 to verify generated classes in both toolkit modes, including a branch to the method entry after local initialization. The [jtreg comparison](conformance/03-jtreg.mjs) checks selected integer methods against javac. The gate fetches a pinned Linux x64 Temurin 21.0.13.1+2 JDK into its third-party cache. The initial download uses curl and tar. The drivers use the JDK on PATH when run directly. The [manifest](conformance/jtreg.json) identifies the upstream files.
