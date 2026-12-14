# ctk-c

ctk-c is a C compiler written in TypeScript on the [compiler toolkit](../../packages/toolkit). It compiles C11, with
the GNU extensions that real programs use, to **mid**, the SSA intermediate representation that this repository's
front ends share ([`packages/mid`](../../packages/mid)). From mid a program goes on to one of several targets:

- a **WebAssembly** module: a WASI command, linked with the C library, or a freestanding module (`-nostdlib`);
- **native code** for x86-64 and AArch64, from the backends in [`packages/backend`](../../packages/backend);
- **RV32** code, run on [`packages/rv32`](../../packages/rv32)'s emulator or on an ESP32-P4;
- **mid's interpreter**, which also checks the facts the compiler states about undefined behaviour.

Its C library is [wasi-libc](https://github.com/WebAssembly/wasi-libc) (musl with a WASI system layer), which ctk-c
compiles itself from a pinned release. With it ctk-c builds and runs real programs: SQLite, Lua, QuickJS, zlib, cJSON,
CoreMark, Embench and Doom.

## Use it

```sh
npm install                                   # once, at the repository root
cd apps/c
npm run libc:fetch                            # once: download and check the pinned wasi-libc
./bin/ctk-c.mjs hello.c -o hello.wasm         # compile and link a WASI command
./bin/ctk-c.mjs hello.c --run                 # compile and run it on mid's interpreter
./bin/ctk-c.mjs hello.c --run --engine native # ... or as x86-64 (AArch64) code, or --engine rv32emu
./bin/ctk-c.mjs gcd.c -nostdlib --mid         # print the program in mid
./bin/ctk-c.mjs --help                        # every option
npm test                                      # type-check, then the tests with TK_CHECKS off and on
```

`npm run ctk-c -- …` runs the same command. Several files compile separately and link into one program, as with a
static linker. Each stage can be printed: `-E` (preprocessed text), `--tokens`, `--ast`, `--typed`, `--mid`, and
`--trace` (mid with the C line of every value).

## The pipeline

```text
 C text
   │   front/    preprocess (tokens), then parse (syntax tree)
   ▼
   │   sema/     type-check (typed tree)
   ▼
   │   link/     the program's units and the library members they need, as one program
   ▼
   │   lower/    mid: SSA functions with facts, and the module around them
   ▼
 mid ── mid's optimizer, then one of:
   ├─▶ WebAssembly (packages/backend's structurizer and encoder)    -o prog.wasm
   ├─▶ x86-64 or AArch64 code (packages/backend)                    --run --engine native
   ├─▶ RV32 code (packages/backend), on packages/rv32's emulator    --run --engine rv32emu
   └─▶ mid's interpreter, which checks the facts                    --run
```

The **front end** turns text into a syntax tree. The preprocessor implements C11's macro expansion with hide sets
(Prosser's algorithm); the parser is recursive descent and needs to know only which names are typedefs.

**Semantic analysis** gives every expression its C type and makes every implicit step explicit: conversions, reading
an lvalue, the decay of arrays and functions. It lays out structs and bit-fields as clang does for wasm32, evaluates
constant expressions, and flattens initializers into (offset, type, value) items.

**Linking** joins translation units by the rules of a static linker. The C library is an archive of typed units, and
a program takes only the members it needs.

**The lowering** builds each C function in mid. A scalar local whose address is never taken becomes an SSA value;
everything else lives in the function's stack frame. Control flow becomes blocks and jumps, so `goto` is simply a
jump. Where C makes behaviour undefined (signed overflow, pointer arithmetic outside an object), the lowering states it
as a fact on the operation, which the optimizer may use and the interpreter checks.

Here is Euclid's algorithm and what the lowering makes of it:

```c
__attribute__((export_name("gcd")))
int gcd(int a, int b) {
  while (b) {
    int t = a % b;
    a = b;
    b = t;
  }
  return a;
}
```

```text
$ ctk-c gcd.c -nostdlib --mid        # the function only; the module around it is left out
fn gcd(%0, %1) {
  entry:
    br %1, loop1(%0, %1), exit3(%0)
  loop1:
    %5 = arg
    %6 = arg
    %7 = i32.rem_s %5, %6
    br %7, loop1(%6, %7), exit3(%6)
  exit3:
    %8 = arg
    ret %8
}

$ ctk-c gcd.c -nostdlib --trace      # each value with the C it came from
gcd  br %1, loop1(%0, %1), exit3(%0)                  ;; gcd.c:3:10  while (b) {
gcd  %7 = i32.rem_s %5, %6                            ;; gcd.c:4:15  int t = a % b;
gcd  br %7, loop1(%6, %7), exit3(%6)                  ;; gcd.c:3:10  while (b) {
gcd  ret %8                                           ;; gcd.c:8:3  return a;
```

`a`, `b` and `t` are SSA values, since nothing takes their address: `a` and `b` are the parameters of the loop's block
(`%5`, `%6`), and `t` is `%7`, passed back as the next `b`. The `while` loop is rotated: its test is a branch at the
bottom of the loop, and a copy of the test guards the entry.

`ctk-c -fprofile=blocks --run --engine native prog.c` counts calls, blocks and C lines on any engine and writes
`prog.profile.json` ([runtime profiling](docs/internals.md#runtime-profiling--fprofile)).

ctk-c has no optimizer of its own. Optimization is mid's, shared with every front end, and each target legalizes mid
(pointers become `i32`, frames are laid out on a shadow stack) before generating its code.

## The source tree

```text
src/
  index.ts       the API: compile, compileProgram, and every stage on its own
  cli.ts         the ctk-c command
  diag.ts        source positions and CError (file:line:col: error: …), used by every stage
  front/         C text to a syntax tree
    lex.ts         tokens (C11 6.4), with physical positions across line splices
    pp.ts          the preprocessor: directives, #if, macro expansion with hide sets
    parse.ts       the parser: recursive descent, precedence climbing for binary operators
    ast.ts         the syntax tree
    resolve.ts     #include from the file system (the only part of the front end that uses node)
  sema/          the syntax tree to a typed tree
    sema.ts        semantic analysis: the Sema class, its scopes, and a map of the modules below
    decl.ts        declarations, and types from their syntax
    init.ts        initializers, string literals, compound literals
    stmt.ts        statements
    expr.ts        expressions and their conversions
    builtins.ts    GCC's builtins and the library functions they stand for
    types.ts       C's types on wasm32: sizes, alignments, conversions, struct and bit-field layout
    tast.ts        the typed tree, its symbols, and a walker over it
    const.ts       constant expressions and their values
  link/          typed units to one program
    link.ts        a static linker's rules: one symbol per external name, weak, alias, constructors
    archive.ts     the C library as a static archive: the members a program takes
  lower/         the program to mid
    lower.ts       the entry point, its options and result, and a map of the modules below
    layout.ts      the module's layout (static data, stack, globals, a jmp_buf) and the mid type of a C type
    program.ts     the whole program: reachability, indices, the table, imports, exports, static data
    function.ts    one function: SSA variables, the frame, blocks and edges, its body
    memory.ts      lvalues, loads and stores, bit-fields, copies
    expr.ts        conversions and expressions, with their facts; calls
    builtins.ts    the builtins sema leaves to the lowering
    stmt.ts        statements and local initializers
    sjlj.ts        setjmp and longjmp
  run/           running a compiled program (the WASI host and the interpreter's and native engines are in packages/run:
                 @go-go-golems/ctk-run/wasi, /interp, /native, /profile)
    rv32emu.ts     the RV32 engine: ctk-backend's RV32 code on packages/rv32's emulator (optionally its P4 cycle model),
                   with ctk-run's WASI host on the emulated memory
    memdir.ts      a directory loaded into the WASI host's in-memory file system and written back
    test-host.ts   a freestanding program on the interpreter, with the tests' putchar and print_* functions
    midfile.ts     a program in mid's text format, so one process compiles and others run it
libc/          wasi-libc as ctk-c's C library: the pinned release, its member list, ctk-c's overlay, the clang reference
include/       ctk-c's freestanding headers (stddef.h, stdint.h, stdarg.h, …)
test/          the tests and their C programs, with expected outputs from clang
corpus/        c-testsuite and GCC's torture tests, compiled from $CTK_THIRD_PARTY
realworld/     the real-world ladder: pinned projects, their manifests and port layers, the harness
bin/           ctk-c.mjs, the command's entry point
docs/          the reference pages below
```

The compiler itself (`index.ts`, `diag.ts`, `front/` but for `resolve.ts`, `sema/`, `link/`, `lower/`) uses no node
APIs, so it runs wherever the toolkit does; where files come from is the caller's business. The modules that use node
are `cli.ts`, `front/resolve.ts`, and `run/`'s `memdir.ts` and `midfile.ts`.

## Where to go next

- [The C that ctk-c compiles](docs/language.md): the dialect, what is refused, and where ctk-c differs from clang.
- [How ctk-c works](docs/internals.md): the front end, memory layout and calling convention, the lowering, facts,
  setjmp and longjmp, and the targets.
- [The C library, linking and WASI](docs/libc.md): wasi-libc as an archive, the linker's rules, the WASI hosts and
  their file systems, and the accuracy of the math functions.
- [Checking the output](docs/testing.md): the reference, the tests, the conformance corpora, Csmith, the real-world
  programs, and the counts the gate holds them to.
- [Known gaps](docs/gaps.md).
- The toolkit's [README](../../packages/toolkit/README.md) and [guide](../../packages/toolkit/docs/guide.md), and
  [`tools/gate`](../../tools/gate) for running every check at once.

## Choose an optimizer strategy

`compile` and `compileProgram` accept `midPlan` as a [Mid plan](../../packages/mid/README.md#edit-the-optimizer). The standard strategy runs by default. For example, `mid.standard.derive('inspect').use(p => p.steps().get('function/licm').disable())` suppresses LICM for the current compilation. C supplies its own memory permissions and linker evidence. Use `midPlan: mid.baseline` to omit optional Mid transforms and still remove dead functions, or `optimize: false` to skip that entire phase. Specialization precedes the phase and optional root placement follows it.
