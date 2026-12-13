# Java 21 class files from Mid

`@go-go-golems/ctk-jvm` emits one class from a closed scalar Mid program. It uses no Java process or Node API. Load the workspace sources with `--conditions=ctk-source`.

```ts
import { mid } from '@go-go-golems/ctk-mid';
import { compileJvmMid } from '@go-go-golems/ctk-jvm';
import { readClass } from '@go-go-golems/ctk-jvm/classfile';

const m = mid.program();
const i = m.declare('twice', ['i32'], ['i32']);
m.exportFunction('twice', i);
m.define(i, (b, x) => b.ret(b['i32.add'](x, x)));
const bytes = compileJvmMid(m.finish(), 'example/Arithmetic');
const info = readClass(bytes);
```

Store `bytes` in `example/Arithmetic.class` relative to the class path root. Java callers can use `example.Arithmetic.twice(21)`. A public export names the corresponding static method. Unexported functions are private static helpers. Method names must be unique and each function can have at most one export.

The supported program contains only `i32` parameters, one `i32` result per function and no external imports, globals, tables, memory, start function or exception tags. Use integer constants, wrapping add/subtract/multiply, bitwise and/or/xor, shifts, signed comparisons, equality, `i32.eqz`, `select`, direct calls, `jump`, `br` and `ret`. Branches may carry arguments, including on loop backedges. Trapping division and remainder are outside the profile. The class name uses internal slash-separated form. The result must fit JVM class-file limits, including the 65,535-byte method code limit.

The `./classfile` subpath shares the Java 21 scalar class model with [the frontend](../../apps/jvm/README.md). Its reader expects trusted, previously verified input and recognizes only the documented profile. Stack map attributes are generated for outgoing code. A JDK conformance run is separate from the ordinary workspace tests.
