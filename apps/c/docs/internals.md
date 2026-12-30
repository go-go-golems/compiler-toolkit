# How ctk-c works

This page follows a program through the compiler: the front end, the memory layout and calling convention, the
lowering to mid, the facts the lowering states, setjmp and longjmp, and what the targets do after the lowering. The
[README](../README.md) has the overview and a map of the source tree; this page has the detail.

## The front end

**The preprocessor** (`src/front/pp.ts`, on the tokens of `src/front/lex.ts`) works on tokens from the start. Each
token carries its *hide set*, the names of the macros whose expansion produced it, and a macro is not expanded inside
its own expansion: this is Prosser's formulation of C11 6.10.3.4, the one the standard's text is written from.
Arguments are expanded in isolation before they are substituted, except next to `#` and `##`; an empty argument next to
`##` is a placemarker. `#if` evaluates in 64-bit integers, signed or unsigned by the usual rules, and does not report a
division by zero in a branch that is not evaluated. The tests check the standard's own examples (6.10.3.5, examples 3,
4, 5 and 7) token for token. Files reach the preprocessor through a resolver that the caller passes in
(`src/front/resolve.ts` reads them from disk), so the compiler itself never touches the file system.

**The parser** (`src/front/parse.ts`, producing `src/front/ast.ts`) is recursive descent, with precedence climbing for
the binary operators. The only context it needs is which identifiers are typedef names, which it tracks in a scope
stack: `T * x;` is a declaration when `T` is a typedef and a multiplication otherwise. Declarators are kept as
written, a name and a list of parts from the name outward (`int (*f[3])(void)` is array of 3, pointer, function), and
semantic analysis folds them into a type.

**Semantic analysis** (`src/sema/sema.ts`) turns the syntax tree into the typed tree of `src/sema/tast.ts`. It gives
every expression a C type (`src/sema/types.ts`) and makes every implicit step explicit: a conversion is a `cast` node,
reading an lvalue is `rval`, and the decay of an array or a function to a pointer is `decay`. It lays out structs,
including bit-fields; evaluates constant expressions (`src/sema/const.ts`); and flattens every initializer into a list
of (offset, type, value) items, from which both the data segments and the code for local initializers are made. Types
carry `volatile` and `restrict` (`qualify` interns qualified types, so that two equal qualified types are one object);
the type of an rvalue has no qualifiers, and `compatible` ignores them at the top level.

The analysis is one class, `Sema`, whose methods call each other through `this`. `sema.ts` holds the class (its state,
the walk's entry, the scopes); the rest of its methods are grouped by the part of the language they handle, one module
each: declarations and the types written in them (`decl.ts`), initializers (`init.ts`), statements (`stmt.ts`),
expressions (`expr.ts`), builtins (`builtins.ts`). Each module is an object of methods, which `sema.ts` attaches to the
class (`Object.assign(Sema.prototype, …)`) and declares on it (`interface Sema extends Methods<typeof declMethods>, …`);
a module imports the class only as a type, so the modules form no import cycle. The lowering's two classes are split
the same way.

**Linking** (`src/link/link.ts`) happens on typed trees: each translation unit is analyzed on its own, then their
external symbols are unified by name, as a static linker would ([the rules](libc.md#linking)). The C library is an
archive (`src/link/archive.ts`) whose members are taken only when the program needs them.

## Memory and the calling convention

The layout and the calling convention follow clang's wasm32 ABI where that costs nothing:

- Linear memory holds the static data from address 1024 (strings and globals, the smallest first), then a 64 KiB
  stack growing down from `__stack_pointer` (global 0), then the heap from `__heap_base`. A gap separates every
  static object from the next, the stack from the heap, and an `alloca` block from its neighbours (see
  [facts](#facts) for why).
- A scalar local whose address is never taken, and that is not `volatile`, is an SSA value. Everything else (arrays,
  structs, locals whose address is taken, volatile locals, compound literals, the argument buffers below) is a
  `stack.slot` of the function's frame (`frame.enter` … `frame.leave`), which mid's legalization lays out on the
  shadow stack.
- Scalars are passed as parameters. A struct argument is passed as a pointer to a copy in the caller's frame; a
  struct result is written through a hidden first parameter (sret). Variadic arguments are stored in a buffer in the
  caller's frame, each at its own alignment, and the buffer's address is the last parameter.
- A function pointer is an index into the module's table (`func.addr`); slot 0 is null.
- `main` and every function with `__attribute__((visibility("default")))` or `export_name` are exported. In a
  freestanding module, functions that are called but not defined become imports from `env` (or from the module and
  name that `import_module` and `import_name` give).

The ABI belongs to the front end: mid sees only the parameters and frames the lowering makes. Two differences from
clang are listed in [the language page](language.md#where-ctk-c-differs-from-clang): a struct of one scalar is passed
by pointer, and float-to-integer conversions saturate.

## Lowering to mid

`src/lower/` walks the typed tree of each reachable function and builds it in mid
([`packages/mid`](../../../packages/mid)) with the toolkit's builder and mid's `SsaBuilder`. The `SsaBuilder` is Braun
et al.'s construction: a variable read in a block whose predecessors are not all known yet gets a block parameter, and
trivial parameters are removed. A declaration without an initializer defines its variable as zero (C makes the value
indeterminate each time the declaration is reached), so that a variable assigned on some paths of a loop body is not
carried around the loop. Before each C expression or statement the lowering calls `b.loc(file:line:col, source
line)`, so every value records where it came from (`--trace` prints it). The program's lowering is `ProgramLower`
(`program.ts`), one function's `FuncLower` (`function.ts`), whose methods are grouped by concern in the modules named
below; `lower.ts` is the entry point and lists them.

**Values** (`expr.ts`, the types in `layout.ts`). Every value has the mid type of its C type: `i32`, `i64`, `f32`, `f64`, or `ptr` for a pointer and for
whatever is handled by its address (an array, a struct, a function). Pointer arithmetic is `ptr.add`; a pointer used
as a number (compared, subtracted, masked, stored) goes through `ptr.toint`, and a number used as a pointer through
`ptr.fromint`. A static object's address is `global.addr` with its symbol, address and size, so that the interpreter
knows the object. Values of 8- and 16-bit types are kept normalized (sign- or zero-extended) in their `i32`.

**Lvalues** (`memory.ts`) are described, not generated, until they are used: an SSA variable, or memory as a base plus a constant
offset (and a bit-field's position), so that `p->a.b[3]` is one load with an offset when the index is constant. A
store into a bit-field is a read-modify-write.

**Control flow** (`stmt.ts`, and `expr.ts` for `&&`, `||` and `?:`) is blocks and jumps. `if`, loops, `switch`, `break`, `continue`, `&&`, `||` and `?:` are branches;
where two arms meet, the value is a parameter of the joining block. Loops are rotated: the test is at the bottom, and
a copy of it guards the entry. A dense `switch` is a mid `switch` (a jump table), a sparse one a chain of compares. A
label is a block, so a `goto` is a jump, any jump, into or out of loops, with no dispatch: it is the Wasm emitter's
structurizer, not the front end, that deals with what Wasm cannot express (an irreducible loop is made reducible by
node splitting, or by a dispatch block). At the end the blocks of a function are put in reverse postorder, and
unreachable ones are dropped.

**The module** around the code is the lowering's too (`program.ts`): which functions and globals are reachable, the function
indices and types, imports and exports, the function table, the static data and its segments, and the stack.

## Facts

Where C makes something undefined, the lowering says so on the IR (CTK-015's design, §4.3), so that an optimizer may
rely on it and the interpreter can check it:

- `nsw` on signed `+`, `-`, `*`, unary minus, `++` and `--`: signed overflow is undefined. Not with `-fwrapv`, which
  makes it wrap as in GCC and clang. Not on `<<`: GCC documents that it does not treat signed left shifts beyond C90's
  rules as undefined, and gcc is the reference of the tests.
- `inbounds` on pointer arithmetic and on the address of a member or element: the result stays inside the object (or
  one past its end). Not on `va_arg`'s pointer, which walks a buffer of the caller's, and not at all with GCC's
  `-fwrapv-pointer`, which makes pointer arithmetic wrap.
- `exact` on the division of a pointer difference by the element size.
- `volatile` on every load and store of a volatile object (volatile locals live in memory, so each access is one).
- `noalias` (the function's `meta.paramFacts`) on a `restrict` pointer parameter.

mid's interpreter turns a value that breaks its fact into poison, and poison that reaches a branch, a memory access,
a call or a return into a `UBError` naming the operation. A `UBError` on a program without undefined behaviour is a
bug in ctk-c (a wrong fact) or in mid; on Csmith's programs, which have none, there must be none. The interpreter's
object model knows the static objects named by `global.addr` and the live stack slots, nothing else: a heap block, or
a static object that only data points to, is unknown, and `inbounds` is not checked inside it. Since an address one
past the end of a known object could also be the start of an unknown one, the layout keeps the gaps described above.

## setjmp and longjmp

WebAssembly 2.0 cannot save or restore its call stack, so a `longjmp` returns instead of jumping. It sets five
globals (the target activation's token, the setjmp site, the value, the stack pointer to restore, and a counter that
hands out tokens) and branches to its function's *pad*, which returns. Each call to a function that may unwind is
followed by `br $jtok, pad, cont` (two RV32 instructions, `lw; bnez`), so every frame in between returns too, giving
its frame back.

A function containing `setjmp` takes a token on entry. Its `setjmp` stores the token, the site number and the stack
pointer into the `jmp_buf`, and the rest of the setjmp's statement becomes a block that takes the setjmp's value as a
parameter. The function's pad, when the token is its own, restores the stack pointer and switches on the site to that
block with the value. In `_start` the pad reports a `longjmp` whose `setjmp` is no longer active (a message on stderr,
then `abort`, which in wasi-libc traps: `wasm trap: unreachable`, exit status 134).

Which functions may unwind is decided over the whole program, the C library included: those that call `longjmp`,
call a function that may unwind, or make an indirect call whose signature matches an address-taken function that may
unwind. Only their calls are tested, and a program that never reaches a `longjmp` gets no globals and no tests. The
library's `setjmp.h` and `longjmp` are ctk-c's own, in `libc/overlay`; the lowering's part is `src/lower/sjlj.ts`.
Design, costs and limits:
[CTK-011's reference](../../../ttmp/2026/12/06/CTK-011--apps-c-on-real-world-c-coremark-embench-cjson-zlib-sqlite-and-lua-with-setjmp-longjmp-and-a-larger-c-library/reference/01-setjmp-and-longjmp-in-ctk-c.md)
and CTK-015's design doc, §4.6. Where `setjmp` may appear: [the language page](language.md#setjmp-and-longjmp).

## GC roots (`-fgc-roots`)

A conservative garbage collector that scans the stack (MicroPython's, Boehm's) cannot see a value in a Wasm local or a
register; only addressable locals are on the shadow stack. With `-fgc-roots=F,G` (or `-fgc-roots`: every call)
ctk-c runs mid's `keepGcRoots` (`packages/mid/src/opt/gcroots.ts`) after the optimizer: before each call that may
reach a collector `F` (a direct call whose callee reaches it through the call graph, every indirect call, never an
import), the values live across the call that may hold a pointer (`ptr`, `i32`, `i64`; not constants, static or frame
addresses) are stored, volatile, into a slot area of a frame the pass enters around the whole function; the words a
call does not use are cleared, so no older pointer keeps a dead object alive. A collection runs inside `F` while every
frame is suspended at such a call, so every value a frame still needs is in memory the scan covers. Nothing is
reloaded: the collector must not move objects.

The pass finds those calls by the collectors' names, so before optimizing ctk-c marks the named collectors `noinline`
(`keepCollectorsCalled`): a small collector, such as a wrapper around the scan, would otherwise be inlined into its
callers and disappear, and no call would reach it. Its callers may still be inlined.

The scan's contract: from the collector's frame up to a top recorded in a function that holds nothing across its call
into the program (the pass's frame lies above the function's own locals); a word that points into an object counts
(the optimizer may keep only an interior pointer). MicroPython's port (`realworld/micropython/port/gccollect.c`) does
both. Tests: `test/gcroots.test.ts` (a collector over the shadow stack that fails without the pass, a stale-root check,
an inlined callee's frame, a collector small enough to inline). Design: CTK-024's design doc, §3.

## Runtime profiling (`-fprofile`)

`-fprofile[=calls|blocks|time]` runs mid's `profileMid` (`packages/mid/src/instrument/profile.ts`) last, after the
optimizer and the GC-roots pass, so it measures the code the backends get, on every target. `calls` adds a 64-bit
counter per function, `blocks` also one per basic block (with the block's C lines: inlined code keeps the callee's),
`time` also inclusive and self time per function from an import `ctk_profile.clock() -> f64` (nanoseconds). The
counters sit at the end of memory 0's initial pages (the heap's first segment ends below them); `program.profile` is
their layout, and mid's `readProfile` turns the bytes into a profile. `ctk-c -fprofile=blocks --run
--engine interp|native|rv32emu prog.c` prints the hottest functions, blocks and lines and writes `prog.profile.json` (`-fprofile-out FILE`); the
native WASI host has the clock and `--profile-out FILE ADDR BYTES`; the workbench shows it in its Profile view. Cost
on Doom: calls +2-3%, blocks +11-14%, time +63% natively and 20× in a browser (each clock read calls into JS). Native
code also carries each function's C name as a symbol, for perf, callgrind and gdb. Tests: `test/profile.test.ts`.
Design: CTK-028's design doc.

## A step limit (`stepLimit`)

`compileProgram(files, { stepLimit: true })` runs mid's `limitMid` (`packages/mid/src/instrument/limit.ts`) last. Every
basic block then uses up one step of a counter, an i64 at `program.stepLimit.address`, and the program traps when none is
left. The host stores a number of steps before each call. A counter of 0 after a trap means that the call ran too long. A
page can so run code that a reader has just typed without a worker. The store that traps has no branch: its address is
the counter's own while steps remain, and outside the memory afterwards. Test: `test/limit.test.ts`.

## After the lowering

ctk-c has no optimization passes of its own; optimization is mid's, shared with every front end. `compileProgram`
first runs mid's interpreter specializer (`specializeMid`, CTK-045): a call of a function annotated with
`<ctk/specialize.h>` (an interpreter: `ctk_specialize_on(pc)` at its dispatch, `ctk_assume_constant` on its bytecode)
made with a constant argument is replaced by the interpreter's work for that argument, so a bytecode program in the
C program's static data is compiled where it is called; the annotations then become nothing (`-fno-specialize`: only
that). `test/specialize/` has the toy interpreters it is tested on. Then `compileProgram` runs mid's optimizer (`mid.standard.run`) on the lowered program unless `-O0` is given, then removes the functions that are
no longer reached. Every pass of it is a toolkit pass, and the front end's stages, the lowering and the
removal of dead functions are toolkit stages and passes (`tk.stage`, `tk.pass`), so the toolkit's instruments see the
whole compile: `--time-passes` times each step, `--verify-each` checks the IR after each pass that changed it, and
`CTK_OPT_SKIP=gvn,licm`, `CTK_OPT_FUNCS=lo-hi` and `CTK_OPT_FUEL=n` bisect a miscompile to a pass, a function and one
transformation (`optimizerBisection`, read by the CLI, the real-world harness and the corpora). Provenance names the
step that made each value: `created by lower`, `inline: moved to …`, `gvn: replaced by …`. The targets each begin with `legalizeMid`: `ptr` becomes `i32`, symbols become constants, and
frames are laid out on the shadow stack. Then:

- **Wasm** (`wasmBinary` in `@go-go-golems/ctk-backend/wasm`; ctk-backend's `wasm/pipeline.ts`): irreducible regions are made
  reducible, values stackified, locals assigned by the register allocator and control flow structured (Ramsey's
  "Beyond Relooper"); the trees are emitted and the module encoded, with a `name` section of the C names.
- **Native code** ([`packages/backend`](../../../packages/backend)): `compileMid` for x86-64 and AArch64 and
  `compileRv32Mid` for RV32, which run further passes of their own (constant hoisting, vectorization, unrolling;
  inlining on RV32) before instruction selection and register allocation.

## The toolkit in this compiler

| Toolkit feature | Where ctk-c uses it |
|---|---|
| `tk.ir` (mid's dialect), blocks with parameters, the builder, `b.loc` | `src/lower/function.ts`: one mid function per C function, a source position per value |
| mid's `SsaBuilder` | `src/lower/function.ts`: scalar locals as SSA values |
| `fn.orderBlocks`, `removeBlocks` | `src/lower/function.ts`: reverse postorder, unreachable blocks dropped |
| `tk.std.verifySSA`, mid's `verifyMid` | `--check`, and every test program |
| `tk.stage`, `tk.instrument`, `tk.instruments` | `src/index.ts`: each stage a step; `src/cli.ts`: `--time-passes`, `--verify-each`, the bisection variables |
| `TK_CHECKS=1` | the second run of `npm test` |

The front end (preprocessor, parser, semantic analysis) is plain TypeScript: the toolkit has no parsing layer.

## Where ctk-c came from

CTK-008 built ctk-c in three phases: C1, the language; C2, the C library, linking, WASI and the conformance corpora;
C3, the RV32 path and the quality of its code. CTK-011 took it to real-world programs (SQLite, Lua, QuickJS, zlib,
…) and added setjmp and longjmp. CTK-015 phase 3 replaced its code generator, which wrote Wasm trees and ran its own
passes, with the lowering to mid. CTK-018 replaced the C library that CTK-008 and CTK-011 had written (about 6,500
lines of C) with wasi-libc. CTK-025 arranged the sources by the pipeline and split this documentation out of the
README. The tickets are under [`ttmp/`](../../../ttmp).
