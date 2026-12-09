# rtq: the runtime language (step 4)

Dec 7, 2026 · @Manuel Odendahl

rtq is the language in which the engine's runtime is written: the operations that JavaScript code calls into, such as adding two values of unknown type, converting a number to a 32-bit integer, or loading a property. It is shaped after V8's Torque but defined over this project's own object model, and it compiles to mid, so its functions run on mid's interpreter and can be inlined into compiled JavaScript. This document specifies the language and plans its implementation as step 4.

## 1. What the runtime is, and why a language of our own

The runtime is every operation a JavaScript program needs that is not a single machine instruction. `a + b` on two values of unknown type is the standard case: the operands may be small integers, boxed doubles, strings, BigInts or objects, and each pair needs different work. Conversions such as ToNumber and ToInt32, property loads that miss the inline cache, allocation, and library functions such as `Math.floor` or `Array.prototype.push` are runtime operations too.

Three kinds of code call the runtime, and each one constrains how it is built:

- **The interpreter.** Today ign's evals implement generic ops with the host's own JavaScript (`HostRuntime` in `runtime.ts`): ign's `add` is the host's `+`. That stops working in step 5, when values live on our own heap, because the host cannot read that heap.
- **Compiled code.** tjs speculates and checks. Where a value's type is not known, compiled code calls a generic operation instead of emitting a machine instruction.
- **The runtime itself.** Add calls ToPrimitive, which may call a JavaScript `valueOf`, which may call Add again.

Three requirements follow. The runtime must compile to mid, because it has to run wherever compiled code runs (the mid interpreter, a Wasm module, a native `.so`), and because a call from compiled code into the runtime should be an ordinary mid call that mid's inliner can open. It must handle tagged values without mistakes: tell a small integer from a pointer, load fields at the right offsets, never use a tagged word as the integer it encodes. And it must scale. V8 12.4 holds 243 Torque files, about 40,400 lines, defining 618 builtins and 919 macros; the language must make code of that size cheap to write and to review.

### Why not TypeScript against the mid builder

The builder is the bottom layer of rtq (section 2), and runtime code can be written against it directly: `src/rtq/number.ts` does so for NumberAdd. It takes 32 lines against the 20 of the rtq source in section 3, but length is not the problem. The 32 lines carry no types. Swapping two branch targets, or reading the `value` field of a Smi, builds valid mid that runs and returns garbage. At 40,000 lines, a type checker that knows which values are tagged and which class each pointer refers to is the difference between a runtime that works and one that is debugged forever.

### Why not Torque itself

Torque compiles to C++ that calls V8's CodeStubAssembler, and TurboFan's backend makes machine code from that. Its sources rest on that contract: at tag 12.4.254.21 they declare 673 `extern macro`s and 132 `extern runtime` functions, each bound to V8's C++, and their classes describe V8's object layout. Compatibility with V8 is not a goal of this project, so every one of those bindings would be re-implemented against a different heap. Porting Torque would keep its syntax and lose everything its syntax is attached to.

### Why not Typed

`apps/typed` is a statically typed language already built on the toolkit, but it has no tagged values, no unions, no labels, and it targets RV32 rather than mid. Adding those is most of the work of a new language, on a front end designed for a different job.

### What rtq keeps from Torque

Torque's ideas are what make runtime code safe and fast, and they do not depend on V8's C++. rtq keeps these and drops the rest:

| Kept from Torque | What it does in rtq | Section |
| --- | --- | --- |
| Types over tagged values: `Smi`, `HeapObject`, classes, unions | the checker rejects a field load on a value not known to be of that class | 4 |
| Classes that declare heap layout | one declaration gives offsets, sizes, maps and the host's accessors | 4 |
| `macro` (inlined) and `builtin` (called) | the author decides what is inlined; the optimizer does not guess | 5 |
| `extern` declarations | rtq names an operation; the TypeScript library implements it | 5 |
| Labels and `otherwise` | fast paths and slow paths without exceptions | 6 |
| `typeswitch` | a dispatch on type that tests only what the type does not already say | 6 |
| Implicit `context` and `transitioning` | the context is passed without plumbing; calls that may run JavaScript are marked | 7 |

Dropped: the generated C++, the CodeStubAssembler, V8's object layout, Torque's split between `constexpr` and run-time types, and (for now) generics beyond specialization at each use.

## 2. Two layers: the library and the language

rtq is built in two layers, and the lower one exists. The **library** is TypeScript that builds mid for runtime operations. The **language** is compiled to calls on the library. Nothing below the library knows that rtq exists, and nothing in rtq knows how mid spells a tag check.

![Where rtq sits: two paths into one mid module](img/rtq-where-it-sits.png)

The left column is the runtime, the right column is the program. They meet as functions of one mid module, so mid's optimizer and every backend treat runtime code and compiled JavaScript alike.

### The library

`src/rtq/lib.ts` (246 lines) has two classes. `RuntimeModule` holds a mid module of runtime functions: `declare` and `define` them by name, and `finish` returns the module with its WebAssembly description (one page of memory, and globals `top` and `limit` for the allocator). `Rt` builds one function. Its methods, as the prototype has them:

| `Rt` method | What it builds | The mid it emits |
| --- | --- | --- |
| `isSmi(t)` | 1 when `t` is a Smi | `i32.and t, 1`, `i32.eqz` |
| `smiUntag(t)`, `smiToFloat64(t)` | the integer a Smi holds | `i32.shr_s t, 1`, `f64.convert_i32_s` |
| `trySmiAdd(a, b, overflow)` | the tagged sum, or a jump to `overflow` | `i32.add`, a sign test, `br` |
| `loadInt32Field(o, k)`, `loadFloat64Field(o, k)` | the field at byte offset `k` of the object `o` points to | `i32.load` / `f64.load o offset=k-1` |
| `allocateRaw(n)`, `allocateHeapNumber(x)` | bump allocation from the heap's free space | `global.get`, a limit test, `global.set`, stores |
| `label(name, types)`, `bind`, `goto`, `branch`, `branchOut` | blocks with typed parameters, and edges to them | block parameters, `jump`, `br` |
| `call(name, ...args)` | a call to another runtime function | `call` |

The library assumes an object model, written down in `src/rtq/heap.ts` (91 lines). A tagged value is an i32. A **Smi** (small integer) is a 31-bit integer shifted left by one, so its low bit is 0. A pointer to a heap object is the object's address plus one, so its low bit is 1. Every heap object begins with its **map**, a pointer to an object that describes its type. A **HeapNumber**, the box for a double, is 16 bytes: the map, four unused bytes, and the f64 at offset 8. `HeapView` is the host's side of the same model: it writes the fixed maps into memory, turns a JavaScript number into a tagged value, and reads one back. This model is the prototype's. Step 5 decides the real one, and the library is where that decision lands.

### The language

The rtq compiler parses `.rtq` files, checks their types, and lowers each construct to library calls. A `builtin` becomes `RuntimeModule.define`. A label becomes `Rt.label`. `o.value` becomes `loadFloat64Field(o, 8)`, the offset coming from the class declaration. An `extern macro` becomes the library method it is bound to. Section 8 describes the compiler; sections 4 to 7 describe what it accepts.

### Why two layers

- The library can be built and tested before the compiler, and it has been: NumberAdd, written against it by hand, runs on mid's interpreter and as WebAssembly and agrees with the host's `+` on 256 pairs of numbers (section 3).
- The compiler's lowering becomes mechanical. Each construct maps to a library call that was tested alone.
- The library is the one place that knows the object model and how mid encodes it. When step 5 changes the tagging or step 6 adds a collector, the library changes and the rtq sources do not.
- Hand-written TypeScript stays available for operations the language expresses badly, such as a family of thirty near-identical Smi operations generated by a loop. `extern macro` makes them callable from rtq like any other macro.

## 3. A worked example: NumberAdd

NumberAdd adds two Numbers, where a Number is a Smi or a HeapNumber. It is V8's `Add` builtin restricted to Numbers: Torque's `Add` in `src/builtins/number.tq` has these same four Smi and HeapNumber cases, plus cases for BigInts, strings and objects. The source below is in the proposed syntax, and nothing parses it yet. Its lowering, written by hand against the library, is `src/rtq/number.ts`, and every listing and result in this section comes from running that file.

### The source

```
class HeapNumber extends HeapObject { value: float64; }
type Number = Smi | HeapNumber;
extern macro TrySmiAdd(Smi, Smi): Smi labels Overflow;
extern macro SmiToFloat64(Smi): float64;
extern macro AllocateHeapNumber(float64): HeapNumber;

builtin NumberAdd(a: Number, b: Number): Number {
  try {
    typeswitch (a) {
      case (a: Smi): {
        typeswitch (b) {
          case (b: Smi): return TrySmiAdd(a, b) otherwise goto Float64s(SmiToFloat64(a), SmiToFloat64(b));
          case (b: HeapNumber): goto Float64s(SmiToFloat64(a), b.value);
        }
      }
      case (a: HeapNumber): {
        typeswitch (b) {
          case (b: Smi): goto Float64s(a.value, SmiToFloat64(b));
          case (b: HeapNumber): goto Float64s(a.value, b.value);
        }
      }
    }
  } label Float64s(x: float64, y: float64) {
    return AllocateHeapNumber(x + y);
  }
}
```

Four constructs carry the function:

- `typeswitch (a)` dispatches on the type of `a`. Inside `case (a: Smi)`, `a` has type Smi, so `SmiToFloat64(a)` type-checks; in the HeapNumber case it would not.
- `TrySmiAdd` has two exits. It returns the sum, or it leaves through its label `Overflow`. `otherwise goto Float64s(…)` says where `Overflow` goes, and with which values.
- `try { … } label Float64s(x: float64, y: float64) { … }` declares a label local to the function, with two float64 parameters. Every `goto Float64s(…)` jumps there.
- `b.value` reads the field `value` that the class declares. The checker accepts it only where `b` is known to be a HeapNumber.

### The lowering

The compiler turns each construct into library calls. Here is the `case (a: Smi)` arm of `number.ts`:

```ts
rt.bind(aSmi);
const bSmi = rt.label('b_Smi');
const bHeapNumber = rt.label('b_HeapNumber');
rt.branch(rt.isSmi(b), bSmi, bHeapNumber);

rt.bind(bSmi);
const overflow = rt.label('Overflow');
rt.ret(rt.trySmiAdd(a, b, overflow));
rt.bind(overflow);
rt.goto(float64s, rt.smiToFloat64(a), rt.smiToFloat64(b));

rt.bind(bHeapNumber);
rt.goto(float64s, rt.smiToFloat64(a), rt.heapNumberValue(b));
```

| rtq | Library call | mid |
| --- | --- | --- |
| `label Float64s(x: float64, y: float64)` | `rt.label('Float64s', ['f64', 'f64'])` | block `Float64s1` with two f64 parameters |
| `typeswitch (a)` over `Smi \| HeapNumber` | `rt.branch(rt.isSmi(a), …)` | one tag test and a `br` |
| the last case, `case (a: HeapNumber)` | `rt.bind(aHeapNumber)` | nothing: no test |
| `X otherwise goto L(args)` | a fresh label passed to `X`, whose block jumps to `L` | `Overflow6: … jump Float64s1(…)` |
| `b.value` | `rt.heapNumberValue(b)` | `f64.load %1 offset=7` |
| `return e` | `rt.ret(e)` | `ret` |

### The mid

This is the function as the library builds it, printed by mid. `%0` is `a` and `%1` is `b`.

```
fn NumberAdd(%0, %1) {
  entry:
    %4 = i32.const 1
    %5 = i32.and %0, %4
    %6 = i32.eqz %5
    br %6, a_Smi2(), a_HeapNumber3()
  Float64s1:
    %2 = arg
    %3 = arg
    %35 = f64.add %2, %3
    %36 = global.get global=0, ty="i32"
    %37 = i32.const 16
    %38 = i32.add %36, %37
    %39 = global.get global=1, ty="i32"
    %40 = i32.gt_u %38, %39
    br %40, heap_full10(), ok11()
  a_Smi2:
    %7 = i32.const 1
    %8 = i32.and %1, %7
    %9 = i32.eqz %8
    br %9, b_Smi4(), b_HeapNumber5()
  a_HeapNumber3:
    %26 = i32.const 1
    %27 = i32.and %1, %26
    %28 = i32.eqz %27
    br %28, b_Smi8(), b_HeapNumber9()
  b_Smi4:
    %10 = i32.add %0, %1
    %11 = i32.xor %0, %10
    %12 = i32.xor %1, %10
    %13 = i32.and %11, %12
    %14 = i32.const 0
    %15 = i32.lt_s %13, %14
    br %15, Overflow6(), ok7()
  b_HeapNumber5:
    %22 = i32.const 1
    %23 = i32.shr_s %0, %22
    %24 = f64.convert_i32_s %23
    %25 = f64.load %1 offset=7 align=8
    jump Float64s1(%24, %25)
  Overflow6:
    %16 = i32.const 1
    %17 = i32.shr_s %0, %16
    %18 = f64.convert_i32_s %17
    %19 = i32.const 1
    %20 = i32.shr_s %1, %19
    %21 = f64.convert_i32_s %20
    jump Float64s1(%18, %21)
  ok7:
    ret %10
  b_Smi8:
    %29 = f64.load %0 offset=7 align=8
    %30 = i32.const 1
    %31 = i32.shr_s %1, %30
    %32 = f64.convert_i32_s %31
    jump Float64s1(%29, %32)
  b_HeapNumber9:
    %33 = f64.load %0 offset=7 align=8
    %34 = f64.load %1 offset=7 align=8
    jump Float64s1(%33, %34)
  heap_full10:
    unreachable
  ok11:
    global.set %38, 0
    %41 = i32.const 33
    i32.store %36, %41 align=4
    f64.store %36, %35 offset=8 align=8
    %42 = i32.const 1
    %43 = i32.add %36, %42
    ret %43
}
```

Three things in it are worth checking against the source:

- **The Smi path never untags.** `b_Smi4` adds the tagged words: `(x << 1) + (y << 1)` is `(x + y) << 1`, and the 31-bit range overflows exactly when the 32-bit addition does, so the overflow test is the usual sign test on `%10`. `ok7` returns `%10` as it is.
- **No map is loaded.** Number has two members, so once the Smi test fails the checker knows the value is a HeapNumber, and the last case of each typeswitch costs nothing. With a third member, such as String, the lowering would load the map and compare it.
- **The label is a block.** `Float64s1` takes the two doubles as block parameters, and all four paths that need floating point jump to it. It adds them, takes 16 bytes from the allocation space (`heap_full10` traps when the space is used up), stores the HeapNumber map (tagged pointer 33) and the double, and returns the address plus one.

mid's optimizer (`optimizeMid`) takes this from 57 values to 53, folding each `i32.eqz` into the branch after it and sharing a constant.

### Running it

On mid's interpreter, with the host's `HeapView` making the operands:

| `a` | `b` | Result | Held as |
| --- | --- | --- | --- |
| 1 | 2 | 3 | Smi |
| 1073741823 | 1 | 1073741824 | HeapNumber at 4096 |
| 0.5 | 1 | 1.5 | HeapNumber at 4112 |
| 1 | 0.25 | 1.25 | HeapNumber at 4128 |
| -0 | -0 | -0 | HeapNumber at 4144 |
| NaN | 1 | NaN | HeapNumber at 4160 |

1073741823 is the largest Smi, 2³⁰ − 1. The sum is an integer but it is boxed, which is V8's rule as well: the result is a Smi only when both operands are Smis and the sum stays in range. -0 is never a Smi, because a Smi of 0 is +0.

`test/rtq.test.ts` runs NumberAdd on every pair from a grid of 16 numbers: both Smi bounds and one past each, fractions, -0, NaN, both infinities, 1e308 and the smallest denormal. All 256 results agree with the host's `+` under `Object.is`, on mid's interpreter and as WebAssembly (a 267-byte module), and each is a Smi exactly when V8's rule says it should be. Two more tests check that a boxed result takes 16 bytes and a Smi result none, that a full allocation space traps, and that the function loads no map.

A compiled function such as `function f(a, b) { return a + b + b }`, on values of unknown type, becomes two calls to NumberAdd. mid's inliner leaves them as calls, since NumberAdd has 53 values and the inliner's limit is 40. That is the right result for a generic operation. Inline Smi arithmetic in compiled code comes from tjs's speculation, and inlining inside the runtime comes from `macro`, which the author chooses (section 5).

## 4. Types

Every rtq value has a type, and every type is either a machine type or a tagged type. A machine type is a number the processor computes with. A tagged type is a word that encodes a JavaScript value. Getting from one to the other always takes an explicit operation, and that rule is what the type system is for.

### Machine types

| rtq type | mid type | Meaning |
| --- | --- | --- |
| `int32` | i32 | a signed 32-bit integer |
| `uint32` | i32 | an unsigned 32-bit integer |
| `int64`, `uint64` | i64 | 64-bit integers |
| `float64` | f64 | a double |
| `bool` | i32 | 0 or 1 |
| `intptr` | i32 | an integer the size of an address: 32 bits for the address space Wasm and the native backends use today |
| `RawPtr` | i32 | an untagged address of heap memory, for allocation code in the library and its callers |

`int32` and `uint32` are the same mid type, but the checker chooses different operations for them: `<` lowers to `i32.lt_s` on `int32` and to `i32.lt_u` on `uint32`, and likewise for division, remainder and `>>`. In hand-built mid, a signed comparison on an unsigned value is an easy bug to write and a hard one to find.

### Tagged types

`Object` is any tagged value. It has two direct subtypes: `Smi` and `HeapObject`. Every class extends `HeapObject`, directly or through other classes. `JSAny`, every value a JavaScript program can see, is a union: `Smi | HeapNumber | BigInt | String | Symbol | Oddball | JSReceiver`, where an Oddball is `undefined`, `null`, `true` or `false`, and a JSReceiver is an object or a function.

In the prototype, every tagged type is one i32 in mid. The difference between `Smi`, `HeapNumber` and `JSAny` exists only in the checker, and the lowering erases it, so the types cost nothing at run time.

A value of type S may be used where type T is expected when S is a subtype of T: a class is a subtype of the classes it extends, `Smi` and `HeapObject` are subtypes of `Object`, each member of a union is a subtype of the union, and a union is a subtype of T when all its members are. There are no implicit conversions. An `int32` is not a `Smi`; `SmiTag`, `SmiUntag` and `Convert<T>` go between them, and the library implements them.

### Unions and narrowing

`type Number = Smi | HeapNumber;` names a union. A variable's type narrows in three places:

- Inside `case (x: T)` of a `typeswitch (x)`, `x` has type T. After each case, the type still to be matched loses T.
- `Cast<T>(x) otherwise L` has type T. It tests, and leaves through `L` when the test fails.
- In the `then` branch of `if (Is<T>(x))`, `x` has type T. (Torque does not narrow here; rtq proposes it.)

A test is the cheapest one that tells the case's type from the rest of the type still to be matched:

| Case type, against what remains | Test |
| --- | --- |
| `Smi`, against heap objects | the low bit of the word |
| a class with one map, such as `HeapNumber` | load the map, compare it with the class's map |
| a class with subclasses, such as `JSReceiver` | load the map, load its instance type, compare against a range |
| the only member left | none |

The range test works because the compiler numbers instance types so that each class's subclasses are contiguous, as V8 does. `UnsafeCast<T>(x)` asserts a type without a test. With `TK_CHECKS=1` the lowering emits the test anyway and traps when it fails, so a wrong cast fails in the tests instead of corrupting the heap.

### Classes are heap layouts

A class declaration is the one place a heap object's layout is defined:

```
class HeapObject { map: Map; }
class Map extends HeapObject { instanceType: int32; }
class HeapNumber extends HeapObject { value: float64; }
class String extends HeapObject { length: int32; }
class OneByteString extends String { chars[length]: uint8; }
```

For each class the compiler computes field offsets, aligning each field to its size: `HeapNumber.value` lands at 8, after `map` at 0 and four bytes of padding. It also computes the instance size and an instance type, and places the class's map among the fixed maps. From those it generates four things:

1. The constants the library reads: what `FIELD`, `SIZE` and `LAYOUT` in `heap.ts` hold today, by hand.
2. The host's accessors in `HeapView`.
3. The load or store that `o.f` and `o.f = v` lower to: `o.value` on a HeapNumber is `f64.load o offset=7`.
4. The tests that `typeswitch` and `Cast<T>` emit for the class.

`chars[length]` is an indexed field: the object's size depends on its `length`, and `s.chars[i]` loads the byte at the header size plus `i`. `new HeapNumber{value: x}` allocates, stores the map, and stores each field. Once classes exist, NumberAdd's `AllocateHeapNumber(x + y)` becomes `new HeapNumber{value: x + y}`, and the extern goes away.

Torque rejects a field that is not aligned. rtq inserts the padding instead, and `rtq layout` prints the result, so the author sees each offset without computing it.

### Literals

An integer literal takes its type from where it is used: `int32` by default, `Smi` where a Smi is expected (a compile error if it does not fit in 31 bits), `float64` where a double is expected. `1.5` is a `float64` and `true` is a `bool`. Torque has a separate family of `constexpr` types for values known while compiling; rtq has none.

## 5. Callables: macros, builtins and externs

rtq has four kinds of callable, and they differ in where the body ends up in mid. A macro's body is copied into each caller. A builtin is one mid function. An extern macro is TypeScript that runs while compiling and builds mid in the caller. An extern runtime function belongs to the host and is imported.

| Callable | Its body in mid | Labels | Called from |
| --- | --- | --- | --- |
| `macro` | copied into each caller | yes | rtq |
| `builtin` | one function in the runtime module | no | rtq, compiled JavaScript, the interpreter |
| `extern macro` | built in the caller by a library function | yes | rtq |
| `extern runtime` | a host function, imported by the module | no | rtq |

### macro

A call to a macro is lowered by lowering the macro's body in place. Its parameters are bound to the argument values, its labels to the caller's blocks, and each `return` becomes a jump to a block that continues the caller. Two things follow. A macro costs no call. And labels work: `goto Overflow` inside a macro is a jump to whichever block of the caller was bound to `Overflow`, which a real call could not do.

```
macro NumberToFloat64(n: Number): float64 {
  typeswitch (n) {
    case (s: Smi): return SmiToFloat64(s);
    case (h: HeapNumber): return h.value;
  }
}
```

Each use of `NumberToFloat64` puts one tag test and two short blocks into the caller. The checker rejects a macro that calls itself, directly or through other macros, since copying it would never end. Every use copies the body, so a large body belongs in a builtin.

### builtin

A builtin is one mid function, defined in the runtime module with `RuntimeModule.define`. Its parameters become mid parameters in order, preceded by the implicit context when it takes one (section 7). It returns one value or none, and it has no labels, because a function returns to its caller and cannot jump into the caller's blocks. A builtin that can fail returns a value that says so, or throws a JavaScript exception (section 7).

Builtins are what the rest of the engine calls. Compiled JavaScript calls NumberAdd for a `+` that tjs could not speculate, and once values live on our heap the interpreter's evals call the same builtins. mid's inliner may still inline a builtin of up to 40 values: the author decides what is meant to be inlined, and the optimizer decides what is small enough.

A `javascript builtin` is a builtin that JavaScript calls as a function, such as `Math.floor` or `Array.prototype.push`. It takes its receiver and arguments in JavaScript's calling convention, which step 7 defines. Until then rtq has plain builtins only.

### extern macro

An extern macro is declared in rtq and implemented in TypeScript. The bindings live in one table, `src/rtq/externs.ts`, proposed as:

```ts
export const EXTERN_MACROS: Record<string, ExternMacro> = {
  TrySmiAdd: (rt, [a, b], [overflow]) => rt.trySmiAdd(a, b, overflow),
  SmiToFloat64: (rt, [s]) => rt.smiToFloat64(s),
  AllocateHeapNumber: (rt, [x]) => rt.allocateHeapNumber(x),
};
```

The binding receives the `Rt`, the argument values, and one `Label` per declared label. The checker requires a binding for every declaration. The lowering checks that the binding returns a mid value of the declared result's mid type, and trusts the tagged type. This is the role Torque's 673 `extern macro`s play against the CodeStubAssembler's C++; here they bind to `Rt`.

### extern runtime

An extern runtime function is a call out of the module into the host. The runtime module imports it, and the host supplies it: TypeScript for the interpreter and Wasm, C for the native host. It is for what rtq cannot do or should not do yet: running the collector when the allocation space is full, printing, regular expressions until they are ported. The arguments are tagged values on our heap, which the host reads with `HeapView`. The prototype has none, which is why NumberAdd's `heap_full10` traps instead of collecting.

### Generics

`macro Cast<T: type>(o: Object): T labels CastError;` declares a generic macro. Each use with a type argument, such as `Cast<HeapNumber>(o)`, lowers its own copy for that type, as in Torque. The compiler generates the specialization of `Cast` for each class from the tests of section 4. Builtins are not generic. Generics arrive in phase 4 (section 10).

## 6. Control: labels, typeswitch, deferred paths

rtq's statements are `let` and `const`, assignment, `if`, `while`, `for`, `break`, `continue`, `return`, `goto`, `try … label`, and `typeswitch`. All of them lower to mid blocks and edges. None of them needs exceptions, and none needs a value that lives outside SSA.

### Variables become SSA values

A `let` that is assigned in a loop has a different value on each iteration, and mid has no variables. The lowering keeps, for each block, the current value of each variable, and gives a block parameter to each variable whose value differs between the block's predecessors. This is mid's `SsaBuilder` (Braun et al.), which `apps/js/src/translate.ts` already uses to put ign's registers into SSA form. rtq's lowering uses it the same way, with rtq variables in place of registers.

### Labels

A label is a named exit with typed parameters. Labels are declared in three places:

1. **In a macro's signature.** `macro TrySmiAdd(a: Smi, b: Smi): Smi labels Overflow` has a normal exit, its return, and one more. Every caller must say where `Overflow` goes.
2. **In `try { … } label L(x: T) { … }`.** The label is local to the function. `goto L(v)` anywhere in the `try` body runs the label's body with `x = v`; afterwards control continues after the whole statement, unless the label's body returns or jumps.
3. **At a call, with `otherwise`.** For a callee with one label, `F(a) otherwise L` sends that label to `L`, `F(a) otherwise goto L(v)` sends it to `L` with values computed on the failure path, and `F(a) otherwise return v` returns from the caller.

Each label is one mid block, with one parameter per label parameter. `goto L(v)` is a `jump` to that block. Since macros are lowered in place, a label passed into a macro is still a block of the same function. That is the reason builtins cannot take labels: a builtin is a separate function, and a mid function can only return.

### typeswitch

`typeswitch (x) { case (y: T1): … case (y: T2): … }` tries the cases in order, and the first that matches runs. The checker tracks the type still to be matched: it starts as the type of `x` and loses each case's type after that case. A case whose type has nothing left to match is an error, since it can never run. So is a typeswitch that leaves something unmatched, unless its last case is a catch-all such as `case (HeapObject)`. A case need not name a variable: `case (HeapObject): …` matches without binding.

The lowering is a chain of the tests from section 4, one per case, in order. The last case has no test, because the checker has proved that whatever reaches it has its type. In NumberAdd that rule removed both map loads.

### Deferred paths

`deferred` marks code that runs rarely: `if (c) deferred { … }`, or `label L deferred { … }`. It changes no meaning. It tells the backends where not to spend effort:

- The backends already lay out cold blocks last: `layoutBlocks` in `packages/backend/src/common/layout.ts` takes a predicate for cold blocks and today treats a block that only traps as cold. The lowering marks each block of a deferred region, and the predicate accepts marked blocks too.
- mid's inliner should not count deferred blocks against a callee's size, so that a builtin whose fast path is small inlines even when its slow path is large. This is an open item (section 11).

In NumberAdd, the overflow path and `Float64s` would be deferred in a real runtime, since most additions in most programs are on Smis.

## 7. The context, effects, and calls that may run JavaScript

A runtime operation interacts with the rest of the engine in three ways the type of its result does not show: it may need the current JavaScript context, it may change the heap, and it may run JavaScript. rtq makes each one explicit, because compiled code and the optimizer have to know about all three.

### The implicit context

Many operations need the **context**: the realm's built-in objects (`Object.prototype`, the `Array` constructor) and the current function's chain of scopes. In V8 it is an ordinary parameter, declared implicit so that calls pass it without naming it:

```
transitioning builtin Add(implicit context: Context)(a: JSAny, b: JSAny): JSAny { … }
```

A call passes the caller's binding named `context` to the callee's implicit parameter of that name, and the parameter never appears at call sites. rtq keeps this rule unchanged. In mid, the context is a builtin's first parameter; a macro, lowered in place, simply uses the caller's value. What a Context object holds is decided with closures and scopes in step 7.

### Effects

The checker gives each callable an **effect**, the most it may do, from its body and from what it calls. Extern declarations state theirs.

| Effect | The callable may | What compiled code may still assume after the call |
| --- | --- | --- |
| `pure` | compute only | everything: an unused call is removed, a repeated one reused |
| `reads` | load heap fields | values it holds; loads may move past the call |
| `writes` | store heap fields | values it holds, but not heap fields |
| `allocates` | take memory, and so run the collector | values, if they are roots (below) |
| `transitioning` | run JavaScript | nothing about the heap: maps, fields and prototypes may all have changed |

Each effect includes the ones above it. NumberAdd is `allocates`: it calls nothing that runs JavaScript, but `Float64s` allocates.

Compiled code needs the effect at each call. tjs can delete an unused call to a `pure` builtin, keep a map check valid across a call that is not `transitioning`, and put the lazy deoptimization test (the invalidation word read after a call, in the tjs document) only after calls that are `transitioning`. Today mid's `call` op has the single effect `call`. Carrying a callee's effect on the call is a mid extension, listed in section 11.

### transitioning

Torque's `transitioning` marks a callable that may run JavaScript, and so may break any assumption about the heap. rtq keeps the keyword and Torque's rule: a callable that calls a `transitioning` one must be declared `transitioning` itself, and the checker enforces it. The effect is declared rather than inferred on purpose. When a change deep in the runtime adds a call to JavaScript, every caller fails to compile until its author has looked at it, and those callers are where the broken assumptions would be.

Torque also has **transient types**, such as a view of an array that is valid only while its elements stay in the fast layout. A value of a transient type cannot be used after a `transitioning` call, and the checker rejects the use. rtq adopts them in phase 4.

### Roots for the collector

A collector that runs during an allocation must find every tagged value that is live across that allocation, and a moving collector must also update them. mid's `gcroots` pass keeps such values in shadow-stack slots, chosen conservatively, and never reloads them; the tjs document proposes extending it to reload after calls, given the set of tagged values. rtq knows that set exactly: it is every value whose rtq type is tagged. The lowering records it in a side table (`tk.attr`), and `gcroots` reads it, for compiled runtime code as for compiled JavaScript. Library methods that return tagged values record them in the same table, so hand-written runtime code is covered too.

NumberAdd holds no tagged value across its allocation, only the double it is about to store. It needs no roots, and the checker can report that.

### Throwing

A runtime operation throws a JavaScript exception by calling a builtin such as `ThrowTypeError(MessageTemplate::kNotIterable)`, which is `transitioning` and has the result type `never`. A call to a `never` callable ends its block, and the lowering puts `unreachable` after it. How the exception reaches a JavaScript handler in compiled code is step 8's decision. Until then the throw is an extern runtime call: the host throws, and the exception unwinds the WebAssembly frames, or the interpreter's, back to the host.

## 8. The compiler: parser, checker, lowering

The rtq compiler has three passes, each in its own file, and the library underneath. The parser turns source into a syntax tree with a position on every node. The checker gives every expression a type and every callable an effect, and rejects programs that break the rules of sections 4 to 7. The lowering walks the checked tree and calls `Rt`. Only the lowering knows about mid, and only through `Rt`.

| File | Job | Estimated lines |
| --- | --- | --- |
| `src/rtq/ast.ts` | the syntax tree's node types, each with a source position | 200 |
| `src/rtq/syntax.ts` | lexer and recursive-descent parser, Pratt parsing for expressions | 700 |
| `src/rtq/types.ts` | types: machine types, classes, unions; subtyping, and the difference used by narrowing | 250 |
| `src/rtq/classes.ts` | layouts from class declarations; generates the heap constants and `HeapView` accessors | 250 |
| `src/rtq/check.ts` | declarations, then bodies: names, types, narrowing, labels, effects | 900 |
| `src/rtq/lower.ts` | the checked tree to `Rt` calls; macros lowered in place; provenance | 500 |
| `src/rtq/externs.ts` | the bindings of `extern macro` to the library | 150 |
| `src/rtq/lib.ts`, `heap.ts` | the library and the object model (they exist) | 337 |
| `runtime/*.rtq` | the runtime itself, starting with `number.rtq` | — |

The CLI in `src/cli.ts` gains three commands: `rtq check FILE` reports errors, `rtq mid FILE [NAME]` prints the mid of a builtin, and `rtq layout FILE` prints every class's offsets.

### The grammar

The core of the proposed grammar, enough for sections 3 to 7:

```
file        = { decl }
decl        = typeDecl | classDecl | callableDecl | externDecl
typeDecl    = "type" Name "=" type ";"
classDecl   = ["transient"] "class" Name ["extends" Name] "{" { field } "}"
field       = Name ["[" Name "]"] ":" type ";"
callableDecl= ["transitioning"] ("macro" | "builtin") Name [typeParams] signature [labels] block
externDecl  = "extern" ["transitioning"] ("macro" | "runtime") Name signature [labels] ";"
signature   = ["(" "implicit" params ")"] "(" params ")" ":" type
labels      = "labels" Name ["(" types ")"] { "," Name ["(" types ")"] }
type        = Name ["<" types ">"] { "|" Name ["<" types ">"] }
stmt        = let | assign | if | while | for | return | goto | try | typeswitch
            | break | continue | block | expr ";"
try         = "try" block { "label" Name ["(" params ")"] ["deferred"] block }
typeswitch  = "typeswitch" "(" expr ")" "{" { "case" "(" [Name ":"] type ")" ":" stmt } "}"
call        = Name ["<" types ">"] "(" args ")" ["otherwise" (Name | "goto" Name "(" args ")" | "return" expr)]
```

### The checker

The checker makes two passes. The first collects every declaration: types, classes with their layouts, and each callable's signature. The second checks each body. Expressions are typed bottom-up, except literals, which take their type from what is expected (section 4). Operators are resolved by operand type: `+` on two `int32`s is `i32.add`, on two `float64`s `f64.add`, and on tagged types it does not exist, so Smi arithmetic is always an explicit macro such as `TrySmiAdd`. `==` on tagged values compares the words, which is identity.

The environment maps each variable to its type at each point of the program, so that narrowing (section 4) can change it. Each `goto` and `otherwise` must name a label in scope whose parameter types match, and each call to a callee with labels must bind all of them. Effects are computed by iterating over the call graph until nothing changes, since builtins may be mutually recursive; then every `transitioning` rule is checked. Finally, every path through a callable must end in a `return`, a `goto` or a call to a `never` callable.

Errors name the position and the reason. A proposed message for the most common mistake:

```
number.rtq:13:57: b.value: b has type Number, and Number has no field value (HeapNumber has; use a typeswitch or Cast<HeapNumber>)
```

### The lowering

Each builtin becomes `RuntimeModule.define(name, params, results, body)`, its parameters mapped to mid types by the table of section 4. Inside, each statement builds blocks with `Rt` and each expression returns a mid value. Variables go through `SsaBuilder` (section 6). The other constructs:

- **A macro call** opens a scope in which the macro's parameters are the argument values and its labels are the caller's `Label`s. A fresh `Label`, with one parameter of the result type, receives every `return`. Building continues at that label.
- **An extern macro call** looks up the binding in `EXTERN_MACROS` and calls it with the `Rt`, the argument values, and the labels.
- **A typeswitch** becomes the chain of tests of section 4, the last case untested.
- **Provenance.** Before each statement and call, the lowering sets `b.loc` to its position and source text, as the ign and tjs translations do. `trace()` on any mid value of a builtin then prints the rtq line it came from.

The lowering does not optimize. mid's optimizer runs on the runtime module, and again on each module where runtime code meets compiled JavaScript.

## 9. Testing runtime code against the host

Every builtin implements a JavaScript operation that the host already has, and that is its test oracle. NumberAdd is `+`. A ToInt32 builtin is `x | 0`, NumberLessThan is `<`, and a string search builtin is `String.prototype.indexOf`. A runtime test makes operands on our heap, runs the builtin, reads the result back, and compares it with the host's answer for the same JavaScript values. `test/rtq.test.ts` does exactly this for NumberAdd.

### The harness

`checkGrid` in `test/rtq.test.ts` generalizes to one helper, proposed as `test/rtq-harness.ts`:

```ts
checkAgainstHost({
  builtin: 'NumberAdd',
  host: (a: number, b: number) => a + b,
  grid: [NUMBERS, NUMBERS],
  representation: (a, b, r) => isSmiNumber(a) && isSmiNumber(b) && isSmiNumber(r),
});
```

For each tuple from the grid it makes the operands with `HeapView`, runs the builtin on mid's interpreter and as WebAssembly (and, from step 10, through the native host), and checks three things:

1. The result equals the host's under `Object.is`, so that -0 and NaN are compared correctly.
2. Where the engine cares about representation, the result has the right one: a Smi exactly when V8 would make one. JavaScript cannot tell, but compiled code that speculates on Smi results can.
3. The heap is consistent afterwards: allocation stayed within the space, and every new object has a valid map.

### Grids, then random inputs

A grid holds each type's boundary values. For Numbers it is the 16 of `rtq.test.ts`: 0, 1, -1, 3, the largest and smallest Smi, one past each, 0.5, -2.25, -0, NaN, both infinities, 1e308 and `Number.MIN_VALUE`. Boundaries find most bugs because most runtime code branches on them. After the grid, the harness runs a few thousand random inputs from a seeded generator, and prints the seed when a check fails so the failure can be reproduced.

### The library against the compiler

When phase 2 compiles `number.rtq`, two NumberAdds exist: the one written by hand in `number.ts` and the compiled one. The test runs both on the grid and compares their results with each other as well as with the host. It also compares their mid: the same blocks with the same operations, in any order. Agreement shows the lowering does what section 3 says it does. After that, `number.ts` stays as a test of the library alone.

### Checked runs

`npm test` runs every test twice, the second time with `TK_CHECKS=1`. In that run, `UnsafeCast` emits its test and traps when it fails (section 4), and the runtime module goes through `legalizeMid`'s bounds checks before it runs, so a field load at a wrong offset traps instead of reading another object's bytes.

### End to end

Once ign's evals call rtq builtins on our heap (step 5), the corpus tests check the runtime from the outside: each corpus program must print what node prints. Test262's sections on Number, Math and String follow as builtins for them are written.

## 10. Implementation plan

Step 4 is done when the Number part of the runtime is written in rtq and passes the host harness on mid's interpreter, as WebAssembly and natively. That part is: Add, Subtract, Multiply, Divide, Modulus, the bitwise operators and the comparisons on Numbers, ToNumber and ToNumeric, ToInt32 and ToUint32, and ToBoolean, on Numbers and Oddballs. It gets there in five phases, each ending at a gate that a test checks. Phase 0 is done.

1. **Phase 0: the library prototype (done).** `src/rtq/heap.ts`, `lib.ts` and `number.ts`, and four tests in `test/rtq.test.ts`: NumberAdd agrees with the host on 256 pairs on the interpreter and as WebAssembly, allocates 16 bytes per boxed result, traps on a full space, and loads no map. The package's suite is 49 tests, passing with and without `TK_CHECKS`.
2. **Phase 1: the library's breadth, still in TypeScript.** Smi subtraction and multiplication with an overflow label, division and remainder with labels for a zero divisor and for -0, `Float64ToNumber` (a Smi when the double is an integer in range and not -0), ToInt32 on doubles (truncation modulo 2³²), comparisons, and Oddballs as heap objects with fixed maps. Gate: each passes the harness.
3. **Phase 2: parser, checker and lowering for the core.** Types and unions, `macro`, `builtin`, `extern macro`, labels with `otherwise` and `try … label`, `typeswitch`, `if`, `while`, `let`, `const`, `return`. Gate: `number.rtq` compiles and agrees with `number.ts` (section 9), and a test checks the error message for each of the ten most common mistakes, starting with the one in section 8.
4. **Phase 3: classes.** Layouts, the generated constants that replace the hand-written ones in `heap.ts`, the host's accessors, field access, `new`, `Cast<T>` for every class, instance type ranges, map tests in `typeswitch`. Gate: a three-member typeswitch works, tested with ToNumber on `Number | Oddball` against the host's `Number(x)` (undefined gives NaN, null gives 0, true gives 1).
5. **Phase 4: context and effects.** Implicit parameters, effect inference, the `transitioning` rule, transient types, generics, `never`, `extern runtime` as module imports, and the side table of tagged values that `gcroots` reads. Gate: the definition of done above.

Phase 5 belongs to step 5 more than to step 4: once values live on our heap, ign's evals call rtq builtins for generic ops, tjs lowers each op it could not speculate to a builtin call, `deferred` regions become cold blocks, and calls carry their callee's effect. Its gate is the corpus, with values on our heap.

### Tasks

- [ ] Phase 1: `TrySmiSub`, `TrySmiMul` (with the -0 case), `SmiDiv` and `SmiMod` with labels, in `lib.ts`.
- [ ] Phase 1: `Float64ToNumber` and `NumberToInt32` in `lib.ts`, with ToInt32's truncation tested against `x | 0`.
- [ ] Phase 1: Oddballs in `heap.ts`: maps, instance types, fixed addresses for undefined, null, true and false; `HeapView` reads and writes them.
- [ ] Phase 1: `test/rtq-harness.ts` with `checkAgainstHost`, grids, and seeded random inputs.
- [ ] Phase 1: run the harness through the native host as well (`native/build.ts` and its line protocol).
- [ ] Phase 2: `ast.ts` and `syntax.ts`, with parser tests on every example in this document.
- [ ] Phase 2: `types.ts` and `check.ts` for the core, with one test per error.
- [ ] Phase 2: `externs.ts` with the bindings phase 1 needs.
- [ ] Phase 2: `lower.ts`, with `SsaBuilder`, macro lowering in place, and `b.loc` provenance.
- [ ] Phase 2: `runtime/number.rtq` with NumberAdd; the differential test against `number.ts`.
- [ ] Phase 2: `rtq check` and `rtq mid` in the CLI.
- [ ] Phase 3: `classes.ts`, generated heap constants, `rtq layout`, `new`, `Cast<T>`, map and range tests.
- [ ] Phase 4: implicit context, effects, `transitioning`, transient types, generics, `never`, `extern runtime`.
- [ ] Phase 4: the tagged-value side table, and `gcroots` reading it (with the tjs document's reload extension).
- [ ] Phase 4: the rest of the Number runtime in rtq; the definition of done.

## 11. Decisions, alternatives and open questions

### Decisions

| Decision | Alternative not taken | Why |
| --- | --- | --- |
| A language of our own, shaped after Torque | port Torque's sources; write the runtime in TypeScript against the builder; extend Typed | Torque's sources are bound to V8's C++ and layout; builder code has no types; Typed lacks tagged values, unions and labels (section 1) |
| Compile to mid through a TypeScript library | emit mid straight from the syntax tree | the library is testable before the compiler, and it is the one place that knows the object model (section 2) |
| Macros lowered in place by rtq | leave all inlining to mid's inliner | labels need it, and inlining chosen by the author is predictable (section 5) |
| Class declarations define heap layout | layout in TypeScript, classes declared `extern` | one source of truth, from which the host's accessors are generated (section 4) |
| The compiler pads fields to their alignment | reject unaligned fields, as Torque does | `rtq layout` shows the offsets; nobody computes them by hand |
| No arithmetic operators on tagged types | operators on Smi that wrap, as Torque's `SmiAdd` does | overflow is always handled where it can happen (section 8) |
| `transitioning` is declared, not inferred | infer it from the call graph | a new call to JavaScript deep in the runtime surfaces at every caller (section 7) |
| No compatibility with V8's object layout | follow V8's layout | the project needs JavaScript to work, not V8's binary formats |

### Open questions

- **How wide is a tagged value?** The prototype uses an i32 with 31-bit Smis. An i64 with 32-bit Smis makes every int32 a Smi and removes most boxing in integer code, at twice the memory per field. Step 5 decides. The library absorbs the change; rtq sources change only where they name the Smi range.
- **Does the collector move objects?** If it does, no `RawPtr` may live across an allocation and `gcroots` must reload roots after calls. Step 6 decides.
- **How do JavaScript functions call builtins?** `javascript builtin` waits for step 7's calling convention.
- **How do exceptions reach handlers in compiled code?** Step 8. Until then a throw unwinds to the host.
- **How do callee effects reach mid?** Either an attribute on `call`, which every mid pass that reorders calls must read, or a side table that only the passes which benefit read. The inliner should also stop counting `deferred` blocks against a callee's size.
- **How far do generics go?** Specialization at each use is planned. Constraints such as `T extends HeapObject` may be needed for the collection builtins.
- **One runtime module, or the runtime merged into each compiled module?** A WebAssembly module cannot inline a function of another module. Merging the runtime into each compiled module lets mid inline builtins into JavaScript code, at the cost of compiling them again. The proposal is to merge for now and measure code size.

## Sources

- [Torque](https://v8.dev/docs/torque), V8's documentation of the language: callables, labels, `transitioning`, implicit parameters, class layouts.
- [`src/builtins/number.tq` at tag 12.4.254.21](https://github.com/v8/v8/blob/12.4.254.21/src/builtins/number.tq), Torque's `Add` builtin; read from a clone of V8 at that tag, which is also where the counts of files, builtins, macros and externs in section 1 come from.
- Braun, Buchwald, Hack, Leißa, Mallon, Zwinkau, [Simple and Efficient Construction of Static Single Assignment Form](https://doi.org/10.1007/978-3-642-37051-9_6), CC 2013: the algorithm of mid's `SsaBuilder`.
- [apps/js: an Ignition bytecode front end for compiler-toolkit](01-milestone-1-guide.md), the milestone 1 guide and the roadmap this document is step 4 of.
- [tjs: a typed JavaScript IR between ign and mid (step 3)](02-tjs-typed-js-ir-step-3.md), for deoptimization, lazy deoptimization and the `gcroots` extension referred to in section 7.
- The prototype, in the spike patch: `apps/js/src/rtq/heap.ts`, `lib.ts`, `number.ts`, and `apps/js/test/rtq.test.ts`.
