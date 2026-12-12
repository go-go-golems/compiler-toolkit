---
Title: 'Intern guide: a JavaScript compiler from QuickJS and the first Futamura projection'
Ticket: CTK-JS-020
Status: active
Topics:
    - js
    - quickjs
    - compiler
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/c/realworld/quickjs/manifest.json
      Note: QuickJS's pin and wasm32 build for ctk-c, chapter 2.1 and 3.2
    - Path: repo://apps/c/src/index.ts
      Note: ctk-c's compileProgram, where specializeMid would be called, chapter 3
    - Path: repo://apps/wasm/src/run/native.ts
      Note: native build and the WASI host, chapter 3.3
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: optimizeMid, the pass runs before it, chapter 4.2
    - Path: repo://ttmp/2026/12/11/CTK-JS-020--a-javascript-compiler-from-quickjs-its-interpreter-specialized-on-a-program-s-bytecode-the-first-futamura-projection-quickjs-on-ctk-c-and-its-test262-baseline/gate/45-qjs.ts
      Note: the ticket's gate setup, chapter 10.4
    - Path: repo://ttmp/2026/12/11/CTK-JS-020--a-javascript-compiler-from-quickjs-its-interpreter-specialized-on-a-program-s-bytecode-the-first-futamura-projection-quickjs-on-ctk-c-and-its-test262-baseline/various/02-gate-config-and-plan.txt
      Note: the real gate config and plan output quoted in chapter 10.4
ExternalSources: []
Summary: 'From the ground up: QuickJS''s values, bytecode and interpreter; ctk-c and mid; CTK-045''s specialization pass and what this ticket needs from it; how QuickJS is annotated, how a function''s bytecode finds its compiled code and falls back; folding what exists at build time; the app apps/qjs; the gate setup, written up front; the phases A-D with acceptance checks; risks and decisions.'
LastUpdated: 2026-12-11T23:00:00-05:00
WhatFor: 'The build agent''s and a new reader''s single explanation of CTK-JS-020: what to build, on what, in which order, and how little to test.'
WhenToUse: Before writing any of apps/qjs, the QuickJS annotation patch, or this ticket's gate script; when CTK-045's contract changes.
---

# Intern guide: a JavaScript compiler from QuickJS and the first Futamura projection

## 0. How to read this guide

This guide explains one piece of work from the ground up: a JavaScript compiler made by taking QuickJS, a complete
JavaScript engine written in C, compiling its interpreter with this repository's C compiler, and then *specializing*
that interpreter on each JavaScript function's bytecode. You need no prior knowledge of QuickJS, of this repository's
C compiler (ctk-c), of its intermediate representation (mid), or of partial evaluation. You need to read C and
TypeScript.

Three kinds of statement appear, and the text keeps them apart:

- **Current** facts describe code that exists, with a path and a line number. QuickJS line numbers are of
  `quickjs-2026-06-04/quickjs.c` as the repository pins it (§2.1); the repository's are of main at 8be63b2, the commit
  this ticket's branch started from.
- **Measured** numbers say on which machine and with which command they were taken. The ones in this guide were taken
  on the laptop for orientation (the guide's diary, `log/02-guide-diary.md`, step 1); they are not benchmarks.
- **Proposals** are marked *Proposal*. They are designs for the build agent: names, files and structures that do not
  exist yet. CTK-045's pass is itself being written while this guide is; where this guide depends on it, it cites
  CTK-045's design document (`ttmp/2026/12/11/CTK-045--…/design-doc/01-specializing-an-interpreter-in-mid.md` on branch
  `ctk-045/specialize`, commit 9ebb5ab) and lists what this ticket needs from it (§5.7).

Three words of this repository's process recur. A *ticket* is a folder under `ttmp/` with its design documents, its
diaries and its scripts; this guide is in CTK-JS-020's. A *worktree* is a git checkout of its own per piece of work
(`compiler-toolkit-wt/js-020` for this one). *The gate* is the repository's shared test scheduler: an agent asks it for
an event (`test`, `checkpoint`) and it runs the suites the change needs on the test machines; chapter 10 explains the
part this work uses.

The chapters build on each other. Chapter 1 gives the whole picture. Chapters 2 to 4 teach the three existing systems
(QuickJS, ctk-c, mid). Chapter 5 teaches the specialization pass. Chapters 6 to 8 are this ticket's design: how
QuickJS is prepared for the pass, how compiled code is found at run time, and what can be folded because it exists at
build time. Chapter 9 is the application that holds it all, chapter 10 testing and the gate (written up front, with
real output), chapter 11 the phases, chapter 12 risks and decisions, chapter 13 a file index.

## 1. What we are building

### 1.1 The goal

A JavaScript program goes in; a native executable (or a WebAssembly module) comes out, in which every JavaScript
function that existed when the program was built runs as compiled code. The compiled code is not produced by a
hand-written JavaScript compiler. It is produced by a pass that takes QuickJS's interpreter, which ctk-c already
compiles to mid, and specializes it on the function's bytecode. Everything the interpreter does that depends only on
the bytecode (fetching the next instruction, decoding it, dispatching to its handler, moving the stack pointer) is done
at build time and disappears. What depends on run-time values (the additions, the comparisons, the calls into
QuickJS's runtime) is emitted as code. The rest of QuickJS (objects, strings, the garbage collector, the standard
library, the parser) is linked in unchanged, so the result runs all of JavaScript.

Functions that come into existence only at run time, through `eval` or `new Function` on a computed string or a module
loaded dynamically, are run by QuickJS's interpreter, which stays linked into the program. Functions that exist at
build time can also be *folded*: a call whose callee is known at build time becomes a direct call (§8).

### 1.2 The idea: the first Futamura projection

An interpreter is a program `interp(code, input)` that computes what `code` computes on `input`. If `code` is fixed,
then `interp(code, ·)` is a program of one argument that computes what `code` computes: a compiled version of `code`.
Building that one-argument program by evaluating everything in `interp` that depends only on `code`, and keeping the
rest, is *specialization*. Specializing an interpreter on a program to get a compiled program is the first Futamura
projection (Yoshihiko Futamura, 1971). The second and third projections (specializing the specializer) are not part of
this work.

The practical content is in the word "everything". QuickJS's interpreter keeps its operand stack in memory, its
program counter in a variable, and its locals in arrays. A specializer that only folded constants would still emit
every store to the stack and every load from it. The specializer this work uses keeps the stack and the locals as
values of its own while it works (§5.4), so that `push a; push b; add` becomes one addition of two SSA values. That,
and choosing the program counter as the specialization key (§5.3), is what makes the result a compiler and not an
interpreter with its dispatch removed.

### 1.3 The pipeline

```text
 prog.js
   │  (build time) QuickJS on ctk-c, run natively: parse and compile to bytecode, JS_WriteObject   §2.8, §9.2
   ▼
 bytecode ── read back in a fresh runtime: each function's relocated bytecode and header            §6.1
   │          = one "image" per function, and one stub per function                                  (Proposal)
   ▼
 C: QuickJS (patched: annotations, image entry, binding hook) + images and stubs + main             §6, §7
   │  ctk-c: preprocess, parse, analyze, link with wasi-libc, lower                                 §3
   ▼
 mid ── specializeMid (CTK-045): each stub's call of the interpreter with a constant image           §5
   │                              becomes the interpreter specialized on that image
   ├── optimizeMid: simplify, inline, gvn, licm, …                                                   §4.2
   ▼
 native code (x86-64, AArch64), a shared object run by apps/wasm's WASI host; or a Wasm module      §3.3
   │
   ▼
 run time: each function QuickJS creates is matched with an image by content; a match runs the
 compiled stub, anything else runs QuickJS's interpreter                                             §7
```

Three names in the diagram belong to this design. An **image** is the part of one JavaScript function that is fixed
at build time (its bytecode bytes and the sizes the interpreter needs), written out as static C data. A **stub** is a
small generated C function per JavaScript function that calls the interpreter with that function's image; the
specializer replaces exactly that call, so the stub becomes the compiled function. **Binding** is the run-time step
that attaches a stub to the `JSFunctionBytecode` QuickJS creates for the same function. Chapters 6 and 7 define all
three.

### 1.4 Where we start, measured on the laptop

QuickJS already builds with ctk-c and runs natively. The real-world suite `realworld/quickjs/native` expects its 8
runs to pass (`.gate.d/36-suites-realworld.ts:30`), and the guide's author rebuilt it (diary step 1):

```text
$ node --conditions=ctk-source --stack-size=4000 apps/c/realworld/realworld.ts run --no-reference --offline \
    --engines native --work $S/rw quickjs
quickjs/qjs: ctk-c 204096 bytes, 82256 lines, 16336 ms
running 8 runs, 4 at a time
  8/8
```

A small script (`sum(1000)` and one `console.log`) takes about 2.0 ms per run, process start included (1.9 ms for an
empty script): the mean of 100 runs of `apps/wasm/out/wasi/ctkc-wasi --dir . ctkc.so qjs small.js`.

Instruction counts (callgrind) make the target concrete. For `sum(1000000)`:

| build | instructions | per loop iteration |
|---|---|---|
| QuickJS compiled by ctk-c, native x86-64 | 498,031,382 | about 495 |
| QuickJS compiled by gcc -O2 (its Makefile's build: computed goto, 64-bit values) | 252,262,245 | about 251 |

The loop body is 13 bytecode instructions (§2.4.2), so ctk-c's build spends about 38 machine instructions per bytecode
instruction. Two thirds of all instructions are in one function of the shared object, by its size `JS_CallInternal`;
the helpers `set_value`, `get_u16` and `JS_NewBool` appear in the profile as functions of their own, not inlined. Those
instructions are interpreter overhead and value tests. The specialized loop should be a few instructions per
bytecode instruction, plus the value tests that remain (§6.6).

### 1.5 Scope

- **In scope:** QuickJS 2026-06-04 on ctk-c, native first (x86-64 and AArch64), Wasm as a second output; the
  annotation patch; the build pipeline and the binding of compiled code; specialization of an integer and control-flow
  subset of the opcodes, then more; callee folding for one proven case; test262 and apps/js's corpus as correctness
  measures; instruction counts as the speed measure.
- **Design only:** a build-time heap snapshot (§8.3); `eval` of constant strings compiled at build time (§8.2); the
  guarded form of callee folding for script globals (§8.1).
- **Future work, mentioned only:** a JIT that specializes functions created at run time and installs their code. It
  needs run-time code installation, step 11 of the ctk-js roadmap
  (`ttmp/2026/12/08/CTK-038--…/analysis/01-what-the-ctk-js-handoff-is.md:136`).
- **Not this ticket:** the specialization pass itself (CTK-045 builds it in `packages/mid`); apps/js, the V8-shaped
  engine, which stays the fast engine with profiles and speculation; timing against node (CTK-JS-008's benchmark set).

## 2. QuickJS

QuickJS is Fabrice Bellard's JavaScript engine: a parser and bytecode compiler, a stack-based bytecode interpreter,
and a runtime (objects, strings, closures, generators, Promise, Proxy, BigInt, modules, regular expressions), most of it
in one C file of 61,197 lines, `quickjs.c`. This chapter teaches the parts the specializer touches.

### 2.1 Where the source comes from

The repository pins QuickJS as a real-world project of ctk-c. `apps/c/realworld/quickjs/manifest.json` names the
release (`"version": "2026-06-04"`), the archive (`https://bellard.org/quickjs/quickjs-2026-06-04.tar.xz`, sha256
`b376e839b322978313d929fd20663b11ba58b75df5a46c126dd19ea2fa70ad2a`), its `root` inside the archive, the program `qjs`
and its sources. `fetchProject` (`apps/c/realworld/fetch.ts:62`) downloads the archive into
`$CTK_THIRD_PARTY/archives/`, checks the sha256, extracts it into a new directory, applies the manifest's `patches`
with `patch -p1`, and renames the result to `<name>-<version>`, or `<name>-<version>-patched-<hash of the patches>`
when there are patches (`apps/c/realworld/manifest.ts:185–213`). For a worktree `$CTK_THIRD_PARTY` defaults to
`_third_party` beside the repository (`manifest.ts:167`), so the source is at

```text
compiler-toolkit-wt/_third_party/quickjs-2026-06-04/quickjs-2026-06-04/quickjs.c
```

The tarball also holds `qjsc.c` (the bytecode compiler's command line), `run-test262.c` (QuickJS's own test262
driver), `quickjs-opcode.h` (the opcode table) and `tests/`.

### 2.2 Values: `JSValue`, tags, NaN-boxing, reference counts

Every JavaScript value is a `JSValue`. Its *tag* says what kind of value it is; the rest is the payload. The tags are
an enum in `quickjs.h:74–95`:

| tag | value | reference counted | what |
|---|---|---|---|
| `JS_TAG_BIG_INT` … `JS_TAG_OBJECT` | −9 … −1 | yes (every negative tag) | BigInt, Symbol, String, rope, module, function bytecode, Object |
| `JS_TAG_INT` | 0 | no | a 32-bit integer |
| `JS_TAG_BOOL`, `JS_TAG_NULL`, `JS_TAG_UNDEFINED` | 1, 2, 3 | no | |
| `JS_TAG_UNINITIALIZED` | 4 | no | a `let` or `const` binding before its declaration ran |
| `JS_TAG_CATCH_OFFSET` | 5 | no | an interpreter-internal marker on the operand stack (§2.5.5) |
| `JS_TAG_EXCEPTION` | 6 | no | the return value meaning "an exception is pending" |
| `JS_TAG_SHORT_BIG_INT` | 7 | no | a small BigInt |
| `JS_TAG_FLOAT64` | 8 | no | a double |

How a `JSValue` is laid out depends on the pointer width. ctk-c compiles for wasm32 (32-bit pointers), and there
`quickjs.h:63–65` defines `JS_NAN_BOXING`: a `JSValue` is a `uint64_t` (`quickjs.h:147`), the tag is its high 32 bits
(`JS_VALUE_GET_TAG(v)`, line 151) and the payload its low 32 bits (`JS_MKVAL(tag, val)`, line 157). A double is stored
with its bits offset so that its high half is never a small tag (`JS_FLOAT64_TAG_ADDEND`, line 160). On a 64-bit gcc
build the same type is a 16-byte struct. For the specializer this means: on ctk-c every `JSValue` is one `i64` in mid,
and a tag test is a shift and a compare on that `i64`.

Two macros recur in the handlers:

```c
#define JS_VALUE_IS_BOTH_INT(v1, v2) ((JS_VALUE_GET_TAG(v1) | JS_VALUE_GET_TAG(v2)) == 0)    // quickjs.h:284
#define JS_VALUE_HAS_REF_COUNT(v) ((unsigned)JS_VALUE_GET_TAG(v) >= (unsigned)JS_TAG_FIRST)   // quickjs.h:287
```

QuickJS frees memory by **reference counting**, with a cycle collector for garbage cycles. A heap value's payload
points to a block whose first word is the count. `JS_DupValue` (`quickjs.h:707`) increments it when the tag has a
count; `JS_FreeValue` (`quickjs.h:687`) decrements it and calls `__JS_FreeValue` when it reaches zero. Both test the
tag at run time. Where the tag is unknown, each `get_loc` (which duplicates) and each overwrite of a local (which frees
the old value) keeps a test and a conditional memory operation in specialized code (§6.7).

### 2.3 Objects, shapes and functions

An object is a `JSObject` (`quickjs.c:990`): a header with the reference count, flags, a `class_id`, a pointer to its
**shape**, a pointer to its property values, and a union with the class's own data. A shape (`JSShape`,
`quickjs.c:974`) holds the prototype and the property names with their flags, hashed; objects with the same properties
added in the same order share one. A property read (`OP_get_field`) looks the name up in the object's shape on every
execution: this QuickJS has no inline caches. Specialization does not change that (§6.7).

A JavaScript function value is a `JSObject` of class `JS_CLASS_BYTECODE_FUNCTION` whose union holds
`u.func.function_bytecode`, `u.func.var_refs` (the closure's captured variables) and `u.func.home_object`
(`quickjs.c:1036–1041`). The function's code is a `JSFunctionBytecode` (`quickjs.c:685–724`), shared by every closure
made from the same source function. The fields the interpreter reads:

| field | meaning |
|---|---|
| `byte_code_buf`, `byte_code_len` | the bytecode |
| `arg_count`, `var_count` | the declared parameters, the locals |
| `stack_size` | the operand stack's maximum depth (computed by the compiler, §2.4.3) |
| `var_ref_count` | how many of its locals closures capture |
| `cpool`, `cpool_count` | the constant pool: numbers, strings, and the `JSFunctionBytecode`s of nested functions |
| `closure_var`, `closure_var_count` | the variables it captures from outer scopes, and the global variables it names |
| `vardefs` | per argument and local: name, `is_const`, `is_lexical`, `is_captured` |
| `func_kind` | normal, generator, async, async generator |
| `js_mode` | strict mode, async |
| `realm` | the `JSContext` it belongs to |

The flag byte has "10 bits available" (line 701). Adding a field (§7) is a patch, not a problem: every file of QuickJS
is compiled together.

### 2.4 The bytecode

#### 2.4.1 The opcode table

`quickjs-opcode.h` lists every opcode once, as `DEF(id, size, n_pop, n_push, format)`: 244 `DEF` lines and 19 `def`
lines (the short forms, used because `SHORT_OPCODES` is 1, `quickjs.c:51`). For example:

```c
DEF(       push_i32, 5, 0, 1, i32)      // quickjs-opcode.h:68: an opcode byte and a 4-byte immediate; pushes 1
DEF(           call, 3, 1, 1, npop)     // :103: a 2-byte argument count; pops the function (arguments not counted)
DEF(        get_loc, 3, 0, 1, loc)      // :159: a 2-byte local index
DEF(       if_false, 5, 1, 0, label)    // :178: a 4-byte relative jump; pops the condition
DEF(          catch, 5, 0, 1, label)    // :181: pushes a catch marker naming the handler
DEF(            add, 1, 2, 1, none)     // :237
```

The `format` says how the operand bytes are read (`FMT(...)` at `quickjs-opcode.h:26–56`: `i32`, `loc`, `label`,
`atom`, `const`, `npop`, …). `size` is the instruction's total length, so the bytecode decodes linearly. The app's
TypeScript decoder (*Proposal*, §9.1) builds its table from this file.

#### 2.4.2 A real function

Here is `sum` as QuickJS 2026-06-04 compiles it, printed by a build of `quickjs.c` with `DUMP_BYTECODE=65` (the
ticket's `scripts/02-qjs-bytecode-dump.sh`; the full output is `various/01-sum-bytecode-dump.txt`):

```js
function sum(n) { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }
```

```text
  pc  opcode                 depth   meaning
   0: set_loc_uninitialized    0     s = <uninitialized>          (let: the temporal dead zone)
   3: push_0                   0     push 0
   4: put_loc0                 1     s = pop
   5: set_loc_uninitialized    0     i = <uninitialized>
   8: push_0                   0
   9: put_loc1                 1     i = pop
  10: get_loc_check 1          0     push i (ReferenceError if uninitialized)    <- loop head
  13: get_arg0                 1     push n
  14: lt                       2     push (i < n)
  15: if_false8 37             1     if !pop goto 37
  17: get_loc_check 0          0     push s
  20: get_loc_check 1          1     push i
  23: add                      2     push (s + i)
  24: put_loc_check 0          1     s = pop
  27: get_loc_check 1          0     push i
  30: post_inc                 1     push i, push i + 1
  31: put_loc_check 1          2     i = pop
  34: drop                     1     pop
  35: goto8 10                 0
  37: get_loc_check 0          0
  40: return                   1
```

The *depth* column is the operand stack's depth on entry to each instruction, from the compiler's own walk (§2.4.3).
The dump also prints each pc's catch position, −1 everywhere here (no `try`). One iteration runs the 13 instructions
from pc 10 to pc 35.

#### 2.4.3 Every pc has one stack depth

QuickJS's compiler computes each function's maximum stack depth by walking its bytecode (`compute_stack_size`,
`quickjs.c:35636`, called from `js_create_function` at line 36001; the result is stored as `b->stack_size` at line
36084). Each instruction it reaches goes through `ss_check` (`quickjs.c:35595–35634`), which records the depth and the
enclosing catch position on the first arrival and refuses a different one on any later arrival:

```c
if (s->stack_level_tab[pos] != 0xffff) {
    /* already explored: check that the stack size is consistent */
    if (s->stack_level_tab[pos] != stack_len) {
        JS_ThrowInternalError(ctx, "inconsistent stack size: %d %d (pc=%d)", ...);
```

So every function QuickJS accepts has **one stack depth and one catch position per pc**. The specializer relies on it:
with the depth known at every pc, every stack slot an instruction touches is at a constant offset from the stack's base,
and the stack can be kept as values (§5.4). It also makes the program counter alone a sufficient specialization key
(§5.3).

#### 2.4.4 Leaders

A *leader* is a pc that starts a basic block of the bytecode: pc 0, every jump target (10 and 37 above), every pc after
a jump or a return, and every catch handler. In `sum`, pc 10 is reached from pc 9 and from pc 35: it is the loop head.
The specializer treats leaders specially (§5.3).

### 2.5 The interpreter: `JS_CallInternal`

`JS_CallInternal` (`quickjs.c:17772–20594`) runs one call of a bytecode function to its end. It is about 2,800 lines of
one C function: a prologue that builds the frame, a dispatch loop with one handler per opcode, the exception unwinder,
and the exit.

#### 2.5.1 The prologue and the frame

The signature and the local state every handler uses:

```c
static JSValue JS_CallInternal(JSContext *caller_ctx, JSValueConst func_obj,
                               JSValueConst this_obj, JSValueConst new_target,
                               int argc, JSValue *argv, int flags)
{
    JSFunctionBytecode *b;
    JSStackFrame sf_s, *sf = &sf_s;
    const uint8_t *pc;
    JSValue *local_buf, *stack_buf, *var_buf, *arg_buf, *sp, ret_val, *pval;
    JSVarRef **var_refs;
```

The prologue (`quickjs.c:17813–17896`) polls for an interrupt, resumes a generator when `JS_CALL_FLAG_GENERATOR` is
set (17815–17836), calls a C function's `call` hook when `func_obj` is not a bytecode function, and then:

1. reads `b = p->u.func.function_bytecode` (17852);
2. allocates one block with `alloca` (size at 17860, the call at 17872): the arguments (only when fewer were passed
   than declared, or the caller asked for a copy), the locals and the operand stack,
   `sizeof(JSValue) * (arg_allocated_size + b->var_count + b->stack_size)`, plus `var_ref_count` pointers;
3. sets `arg_buf` to `argv` (the caller's memory) or to the copy, `var_buf` (the locals, all `JS_UNDEFINED`),
   `stack_buf = var_buf + b->var_count`, `sp = stack_buf`, `pc = b->byte_code_buf` (17867–17894);
4. links the frame record `sf` into `rt->current_stack_frame` (17895–17896), where backtraces and closures find it.

`JSStackFrame` (`quickjs.c:407–420`) holds `prev_frame`, `cur_func`, `arg_buf`, `var_buf`, `var_refs`, `cur_pc` (the pc
after the current call, for backtraces), `arg_count`, `js_mode` and `cur_sp` (used by generators).

#### 2.5.2 The dispatch loop: switch or computed goto

```c
 restart:                                   // quickjs.c:17899
    for(;;) {
        int call_argc;
        JSValue *call_argv;

        SWITCH(pc) {
        CASE(OP_push_i32):
            *sp++ = JS_NewInt32(ctx, get_u32(pc));
            pc += 4;
            BREAK;
        ...
```

`SWITCH`, `CASE` and `BREAK` are macros (`quickjs.c:17787–17811`). With `DIRECT_DISPATCH` 0 they are a plain
`switch (opcode = *pc++)`, `case` and `break`. With `DIRECT_DISPATCH` 1 they are GCC's computed goto: a table of label
addresses, and `goto *dispatch_table[opcode = *pc++]` at the end of every handler. `quickjs.c:52–56` sets
`DIRECT_DISPATCH` 0 only for `__EMSCRIPTEN__`. ctk-c has no computed goto, so its build defines `__EMSCRIPTEN__` before
including `quickjs.c` (`apps/c/realworld/quickjs/quickjs-wasm32.c`), and the interpreter is a switch. That is also the
simpler form for the specializer: a switch on a known opcode folds to one case.

#### 2.5.3 Three handlers

`OP_get_loc` (`quickjs.c:18557`) reads a 2-byte index from the bytecode, duplicates the local and pushes it:

```c
CASE(OP_get_loc): {
    int idx;
    idx = get_u16(pc);
    pc += 2;
    sp[0] = JS_DupValue(ctx, var_buf[idx]);
    sp++;
}
BREAK;
```

`sum`'s bytecode uses `get_loc_check` (`quickjs.c:18730`) instead: the same handler plus a test that throws a
`ReferenceError` when the local still holds `JS_TAG_UNINITIALIZED` (a `let` read before its declaration ran).

`OP_if_false` (`quickjs.c:18885–18905`) tests the top of the stack, with a fast path for the tags whose payload is the
truth value, and polls for interrupts on every branch:

```c
CASE(OP_if_false): {
    int res;
    JSValue op1;
    op1 = sp[-1];
    pc += 4;
    if ((uint32_t)JS_VALUE_GET_TAG(op1) <= JS_TAG_UNDEFINED) {
        res = JS_VALUE_GET_INT(op1);
    } else {
        res = JS_ToBoolFree(ctx, op1);
    }
    sp--;
    if (!res) {
        pc += (int32_t)get_u32(pc - 4) - 4;
    }
    if (unlikely(js_poll_interrupts(ctx)))
        goto exception;
}
BREAK;
```

`js_poll_interrupts` (`quickjs.c:7877`) decrements `ctx->interrupt_counter` and calls the interrupt handler when it
reaches zero: a load, a store and a compare per branch, which stay in specialized code.

`OP_add` (`quickjs.c:19722–19768`) has four paths: both integers (a 64-bit sum, a double if it does not fit 32 bits),
either a double, both strings, and the slow path for everything else:

```c
CASE(OP_add): {
    JSValue op1, op2;
    op1 = sp[-2];
    op2 = sp[-1];
    if (likely(JS_VALUE_IS_BOTH_INT(op1, op2))) {
        int64_t r;
        r = (int64_t)JS_VALUE_GET_INT(op1) + JS_VALUE_GET_INT(op2);
        if (unlikely((int)r != r)) {
            sp[-2] = __JS_NewFloat64(ctx, (double)r);
        } else {
            sp[-2] = JS_NewInt32(ctx, r);
        }
        sp--;
    } else if (JS_TAG_IS_FLOAT64(JS_VALUE_GET_TAG(op1)) ||
               JS_TAG_IS_FLOAT64(JS_VALUE_GET_TAG(op2))) {
        ...                                   /* double addition */
    } else if (JS_IsString(op1) && JS_IsString(op2)) {
        sp[-2] = JS_ConcatString(ctx, op1, op2);
        ...
    } else {
    add_slow_case:
        sf->cur_pc = pc;
        if (js_add_slow(ctx, sp))
            goto exception;
        sp--;
    }
}
BREAK;
```

Notice two things. The slow path calls `js_add_slow(ctx, sp)`: it passes the *stack pointer*, and the callee reads its
operands from `sp[-2]` and `sp[-1]` and writes the result to `sp[-2]`. And `sf->cur_pc = pc` stores the program counter
into the frame record before any call that may throw, so that a backtrace can name the line.

#### 2.5.4 Calls

`OP_call` (`quickjs.c:18208–18227`):

```c
call_argc = get_u16(pc);
pc += 2;
call_argv = sp - call_argc;
sf->cur_pc = pc;
ret_val = JS_CallInternal(ctx, call_argv[-1], JS_UNDEFINED,
                          JS_UNDEFINED, call_argc, call_argv, 0);
if (unlikely(JS_IsException(ret_val)))
    goto exception;
...
for(i = -1; i < call_argc; i++)
    JS_FreeValue(ctx, call_argv[i]);
sp -= call_argc + 1;
*sp++ = ret_val;
```

The callee gets `call_argv`, a pointer into the caller's operand stack, as its `argv`. Unless it was passed fewer
arguments than it declares, the callee uses that memory as its own `arg_buf` (prologue step 3), and `OP_put_arg`
(`quickjs.c:18592`) writes to it. After the call, the caller frees whatever is in those slots then. So at a call the
caller's stack slots must be in memory, and after it they must be read back (§6.4).

#### 2.5.5 Exceptions: catch markers on the stack

A handler that fails does `goto exception` (`quickjs.c:20545`). There is no table of handlers. A `try` compiles to
`OP_catch` (`quickjs.c:18948`), which pushes a marker whose tag is `JS_TAG_CATCH_OFFSET` and whose payload is the
handler's offset in the bytecode:

```c
CASE(OP_catch): {
    int32_t diff;
    diff = get_u32(pc);
    sp[0] = JS_NewCatchOffset(ctx, pc + diff - b->byte_code_buf);
    sp++;
    pc += 4;
}
BREAK;
```

The unwinder pops the operand stack, freeing each value, until it finds such a marker, then pushes the exception and
continues at the handler (`quickjs.c:20554–20573`):

```c
while (sp > stack_buf) {
    JSValue val = *--sp;
    JS_FreeValue(ctx, val);
    if (JS_VALUE_GET_TAG(val) == JS_TAG_CATCH_OFFSET) {
        int pos = JS_VALUE_GET_INT(val);
        if (pos == 0) {
            /* enumerator: close it with a throw */
            ...
        } else {
            *sp++ = rt->current_exception;
            rt->current_exception = JS_UNINITIALIZED;
            pc = b->byte_code_buf + pos;
            goto restart;
        }
    }
}
ret_val = JS_EXCEPTION;
```

The search is a run-time loop over values whose tags are, to a specializer, mostly unknown. §6.5 replaces it, in
specialized code, by a table computed at build time.

#### 2.5.6 The exit

`done:` (`quickjs.c:20582–20591`) closes captured variables (`close_var_refs`), frees the locals and what is left on the
stack, unlinks the frame and returns `ret_val`. A generator's frame is kept instead (`done_generator:`, 20578).

### 2.6 Closures and captured variables

A local that an inner function captures is not copied into the closure. The closure holds a `JSVarRef` whose `pvalue`
points into the outer frame, `&sf->arg_buf[var_idx]` or `&sf->var_buf[var_idx]` (`get_var_ref`,
`quickjs.c:17023–17080`; the pointers are taken at 17038 and 17041), until the outer function returns and
`close_var_refs` (`quickjs.c:17559`) moves the value into the `JSVarRef`. The compiler marks such locals `is_captured`
in `vardefs`. A captured local must therefore stay in memory in specialized code, where the closure can reach it; the
others need not (§5.4).

Global variables are reached the same way in this version: `OP_get_var` (`quickjs.c:18488`) reads
`*var_refs[idx]->pvalue`, and falls back to a property lookup on the global object when the slot is uninitialized and
the variable is not lexical. A `JSVarRef` has an `is_const` flag; `OP_put_var` refuses an assignment through it
(`quickjs.c:18525`).

### 2.7 Generators and async functions

A generator's or async function's frame lives on the heap (`async_func_init`, `quickjs.c:20776`), so that `OP_yield`
and `OP_await` (`quickjs.c:20475–20491`) can return to the caller with `sf->cur_pc` and `sf->cur_sp` saved, and a later
`JS_CallInternal` with `JS_CALL_FLAG_GENERATOR` can resume at that pc. A specialized function would have to be
re-entered at any `yield` with its stack in memory. This guide leaves generators and async functions to the
interpreter (their `func_kind` is not `JS_FUNC_NORMAL`); §12 lists them as future work.

### 2.8 Bytecode on disk: `qjsc`, `JS_WriteObject`, `JS_ReadObject`, atoms

QuickJS can compile a script without running it (`JS_Eval` with `JS_EVAL_FLAG_COMPILE_ONLY`, `quickjs.h:342`),
serialize the resulting function with `JS_WriteObject(ctx, &len, obj, JS_WRITE_OBJ_BYTECODE)` (`quickjs.h:986`;
`JS_WriteFunctionTag`, `quickjs.c:37709`, writes each function's header fields, its variables, its bytecode and its
constant pool), read it back with `JS_ReadObject(ctx, buf, len, JS_READ_OBJ_BYTECODE)` (`quickjs.h:995`,
`quickjs.c:39360`) and run it with `JS_EvalFunction`. `qjsc` does the first two and prints the bytes as a C array
(`output_object_code`, `qjsc.c:179`); `js_std_eval_binary` (`quickjs-libc.c:4353`) does the last two.

One detail decides how this work binds compiled code (§7). Strings that name things (property names, variable names)
are **atoms**: small integers that index the runtime's atom table. Atom operands appear inside the bytecode
(`get_field`, `get_var` and others have an `atom` format). The serialized form numbers the atoms from its own table,
and `JS_ReadFunctionBytecode` (`quickjs.c:38498`; the loop at 38522–38542) rewrites every atom operand to the id the
reading runtime gives that string:

```c
case OP_FMT_atom: ...
    idx = get_u32(bc_buf + pos + 1);
    ...
    if (bc_idx_to_atom(s, &atom, idx)) { ... }
    put_u32(bc_buf + pos + 1, atom);
```

So the bytecode bytes in memory depend on the runtime that read them. Two runtimes initialized the same way and reading
the same bytes intern the same strings in the same order and end with the same bytecode; a runtime that interned other
strings first does not. (`JS_READ_OBJ_ROM_DATA` uses the input buffer in place only when every atom keeps its
serialized number, `quickjs.c:39341`; otherwise it copies and relocates.) The interpreter never writes to bytecode (no
inline caches), and `free_function_bytecode` (`quickjs.c:36166`) reads the atoms back out of `byte_code_buf` to free
them.

### 2.9 Reference: QuickJS

| symbol | file:line | what it is for this work |
|---|---|---|
| `JSValue`, NaN-boxing | `quickjs.h:63–65, 145–160` | one `i64` on ctk-c; the tag is the high half |
| the tags | `quickjs.h:74–95` | which tags are counted, which are internal |
| `JS_VALUE_IS_BOTH_INT`, `JS_VALUE_HAS_REF_COUNT` | `quickjs.h:284, 287` | the tests that stay in specialized code |
| `JS_FreeValue`, `JS_DupValue` | `quickjs.h:687, 707` | reference counting, inline |
| `JSStackFrame` | `quickjs.c:407–420` | the frame record linked into the runtime |
| `JSFunctionBytecode` | `quickjs.c:685–724` | a function's code and its shape |
| `JSShape`, `JSObject` | `quickjs.c:974, 990` | shapes, objects; `u.func` at 1036 |
| `js_poll_interrupts` | `quickjs.c:7877` | the interrupt poll on every branch |
| `get_var_ref`, `close_var_refs` | `quickjs.c:17023, 17559` | captured variables point into frames |
| `JS_CallInternal` | `quickjs.c:17772–20594` | the interpreter |
| `SWITCH`, `CASE`, `BREAK` | `quickjs.c:17787–17811` | switch or computed goto |
| `OP_call` | `quickjs.c:18208` | `call_argv` points into the caller's stack |
| `OP_get_var`, `OP_put_var` | `quickjs.c:18488, 18516` | globals through `var_refs`; `is_const` |
| `OP_get_loc`, `OP_put_loc`, `OP_get_arg`, `OP_put_arg` | `quickjs.c:18557, 18566, 18583, 18592` | locals and arguments |
| `OP_goto`, `OP_if_false`, `OP_catch` | `quickjs.c:18848, 18885, 18948` | control flow; catch markers |
| `OP_add` | `quickjs.c:19722` | four paths; `js_add_slow(ctx, sp)` |
| `exception:`, `done:` | `quickjs.c:20545, 20582` | unwinding by searching the stack; the exit |
| `async_func_init` | `quickjs.c:20776` | heap frames of generators and async functions |
| `ss_check`, `compute_stack_size` | `quickjs.c:35595, 35636` | one depth per pc |
| `js_create_function` | `quickjs.c:35907` | where the compiler makes a `JSFunctionBytecode` |
| `free_function_bytecode` | `quickjs.c:36166` | reads atoms out of the bytecode |
| `JS_WriteFunctionTag` | `quickjs.c:37709` | serialization of one function |
| `JS_ReadFunctionBytecode`, `JS_ReadFunctionTag` | `quickjs.c:38498, 38627` | atoms relocated; where a read function is made |
| `JS_ReadObject` | `quickjs.c:39360` | reading serialized bytecode |
| `output_object_code` | `qjsc.c:179` | qjsc's C array of bytecode |
| `js_std_eval_binary` | `quickjs-libc.c:4353` | read and run a bytecode array |
| `DEF(...)` | `quickjs-opcode.h:65–361` | the opcode table |

## 3. ctk-c, and how it builds QuickJS today

ctk-c (`apps/c`) is a C11 compiler written in TypeScript on the toolkit. It compiles C to mid and from there to
WebAssembly, x86-64, AArch64 or RV32 (`apps/c/README.md`). Its C library is wasi-libc, which it compiles itself; a
hosted program is a WASI command. Its programs are wasm32 programs in their data model (32-bit pointers, a linear
memory), even when they run as native code. That is why `JSValue` is NaN-boxed under ctk-c (§2.2).

### 3.1 From C text to mid

`compileProgram(inputs, opts)` (`apps/c/src/index.ts:154`) is the whole compiler for a program of several files:

```text
for each input file:   preprocess (front/pp.ts) -> parse (front/parse.ts) -> analyze (sema/)       a typed tree per unit
'libc':                the archive members the program needs (link/archive.ts)
'link':                units joined as a static linker joins them (link/link.ts)
'lower':               mid: SSA functions with facts, and the module description (lower/)
optimizeMid:           mid's optimizer (packages/mid/src/opt/pipeline.ts), unless opts.optimize === false
'dead':                functions nothing reaches any more removed
(gcroots, profile):    only when asked
```

Each step is a toolkit stage or pass (`tk.stage`, `tk.pass`), so the toolkit's instruments can trace, time and bisect
it (`optimizerBisection`, `apps/c/src/index.ts:119`: `CTK_OPT_SKIP`, `CTK_OPT_FUNCS`, `CTK_OPT_FUEL`). A scalar local
whose address is never taken becomes an SSA value in the lowering; every other local lives in a frame slot
(`stack.slot`). The command line is `apps/c/bin/ctk-c.mjs` (`npm run ctk-c -- …`): `--mid` prints the program in mid,
`--run --engine native` compiles and runs it natively.

### 3.2 The QuickJS build

The real-world harness (`apps/c/realworld/realworld.ts`) builds each manifest's programs with `buildCtkc`
(`apps/c/realworld/build.ts:94`), which expands the source list, computes include paths and defines from the manifest
(`flags`, line 71) and calls `compileProgram` with the C library, then writes the program to `ctkc.mid` with
`writeProgram` (`apps/c/src/run/midfile.ts:13`). QuickJS's program `qjs` has these sources
(`apps/c/realworld/quickjs/manifest.json`):

| source | what |
|---|---|
| `ours:quickjs-wasm32.c` | `#define __EMSCRIPTEN__ 1`, `#define CONFIG_STACK_CHECK 1`, `#include "quickjs.c"`: QuickJS's wasm32 configuration, so the interpreter is a switch (§2.5.2) and there is no `Atomics` |
| `libregexp.c`, `libunicode.c`, `cutils.c`, `dtoa.c` | QuickJS's libraries, unchanged |
| `ours:quickjs-libc-wasi.c` | `quickjs-libc.c` (the `std` and `os` modules) with stubs for what WASI lacks (processes, pipes, terminals, `dlopen`), defined before including it |
| `ours:../wasi/missing.c` | functions wasi-libc lacks, shared by the real-world projects |
| `qjs.c` | the `qjs` command line |
| `ours:repl-none.c` | an empty `qjsc_repl` bytecode: the REPL is never entered |

The defines are `_GNU_SOURCE` and `CONFIG_VERSION`; `-fwrapv` comes from the manifest's `flags`; the shadow stack is
2 MiB (`stackSize`). The manifest's `workarounds` and `notes` explain each choice. This ticket keeps the same
configuration, and adds its patch through its own manifest (§9).

### 3.3 Running natively

The harness's `native` engine (`apps/c/realworld/run.ts`, header) compiles the mid program to a shared object with
`compileNative` (`apps/wasm/src/run/native.ts:42`, which calls `compileToSo`, `apps/wasm/src/native/build.ts:63`) and
runs it with apps/wasm's native WASI host, `ctkc-wasi`, built by `buildWasiHost` (`native.ts:25`) into
`apps/wasm/out/wasi/`:

```sh
apps/wasm/out/wasi/ctkc-wasi --dir . path/to/ctkc.so qjs script.js     # argv[0] is the program's name
```

`--dir` gives the program a directory it sees as its root; `runNative` (`native.ts:70`) is the same from TypeScript.
`wasmBinary(program)` (`apps/c/src/index.ts`, exported) emits the same program as a Wasm module instead.

### 3.4 Builtins, and how a new intrinsic reaches mid

C code reaches compiler-specific operations through GCC's `__builtin_*` functions. ctk-c handles them in two places:

1. **Semantic analysis** (`apps/c/src/sema/builtins.ts`): a `switch` on the name types the call and turns it into a
   typed node `{ k: 'builtin', name, args, type }` made by `mk` (line 86), or into a constant, or into a library call.
   For example `__builtin_frame_address(0)` (line 332) checks that the argument is the constant 0 and returns
   `mk('frame_address', [], VOIDP)`; `__builtin_expect(x, c)` (line 256) returns `x`; `__builtin_assume(x)` (line 223)
   evaluates nothing.
2. **The lowering** (`apps/c/src/lower/builtins.ts`, method `builtin`, line 42): a `switch` on the node's name emits
   mid. `frame_address` (line 180) becomes a read of the stack-pointer global; `alloca` (line 169) moves the stack
   pointer down and returns the new block's address.

A new intrinsic is one case in each file, plus the mid op it lowers to. CTK-045 adds three this way
(`__builtin_ctk_specialize_on`, `__builtin_ctk_assume_constant`, `__builtin_ctk_assume_private`, lowered to the mid
ops `spec.key`, `spec.const`, `spec.private`; its design doc §0.1) and a header `apps/c/include/ctk/specialize.h` whose
macros expand to them under ctk-c (which predefines `__ctk_c__`, `apps/c/src/front/pp.ts:74`) and to nothing under
other compilers. This ticket adds no intrinsic of its own; its annotations are those three.

### 3.5 Reference: ctk-c

| symbol | file:line | purpose |
|---|---|---|
| `compileProgram`, `compile` | `apps/c/src/index.ts:154, 107` | C sources to a mid program |
| `CompileOptions` | `apps/c/src/index.ts` (interface) | `libc`, `defines`, `optimize`, `stackSize`, `wrapv`, … |
| `optimizerBisection` | `apps/c/src/index.ts:119` | instruments from `CTK_OPT_*` |
| `wasiLibc` | `apps/c/libc/library.ts:129` | the C library archive |
| `loadProject`, `thirdParty` | `apps/c/realworld/manifest.ts:185, 167` | a manifest, its extraction directory |
| `fetchProject` | `apps/c/realworld/fetch.ts:62` | download, check, extract, patch |
| `buildCtkc`, `flags` | `apps/c/realworld/build.ts:94, 71` | one manifest program through ctk-c |
| `writeProgram`, `readProgram` | `apps/c/src/run/midfile.ts:13, 18` | a mid program to and from a file |
| `compileNative`, `buildWasiHost`, `runNative` | `apps/wasm/src/run/native.ts:42, 25, 70` | native code and the WASI host |
| sema builtins | `apps/c/src/sema/builtins.ts` (`mk` at 86) | where an intrinsic is typed |
| lowering builtins | `apps/c/src/lower/builtins.ts:42` | where an intrinsic becomes mid |

## 4. mid

mid is the toolkit compilers' shared SSA IR (`packages/mid`). Front ends lower into it (ctk-c, apps/wasm's
translator, apps/js), the optimizer works on it, and the backends read it.

### 4.1 What a mid function is made of

mid is "Wasm's operations plus what a front end knows and Wasm cannot say" (`packages/mid/src/ir.ts`, header):

- **Ops named as Wasm names them** (`i32.add`, `i64.load32_u`, `f64.convert_i64_u`), each with an `eval` of exact Wasm
  semantics, so `module.run` (the toolkit's interpreter) runs any stage of a program. The specializer uses these same
  evals to compute what it folds (§5.2).
- **Pointers**: the type `ptr` (32 bits), `ptr.add` (`ir.ts:495`), `global.addr {sym, addr, size}` (the address of a
  static object, `ir.ts:504`), `func.addr`.
- **Frames**: `frame.enter`, `stack.slot(fp) {size, align}`, `frame.leave(fp)` (`ir.ts:516–524`): a C function's
  address-taken locals.
- **Blocks with parameters** instead of phi nodes (the toolkit's `tk.frag.edges`): an edge passes arguments, a block
  receives them as `arg` values (their types in the side table `ARG_TYPE`, `ir.ts:75`).
- **Calls**: `call {func}` and `call_indirect {sig, table}` (`ir.ts:660, 671`).
- **Facts as op attributes** (`packages/mid/src/facts.ts`): `nsw`, `nuw` on arithmetic, `exact`, `inbounds` on
  `ptr.add`, `volatile`, `nontrap`. A front end asserts them; the interpreter checks them in the style of LLVM's
  poison. They describe an operation, not a value on a path (§5.5 adds value facts).
- **Side tables**: `tk.attr(name, { follows })` attaches data to values or blocks without changing the IR
  (`packages/toolkit/docs/guide.md:1292`). An entry dies with its value; with `follows: 'replace'` it moves to the
  value that replaces it; clones copy entries. `COLD` (`ir.ts:65`) marks rarely run blocks this way.

### 4.2 The optimizer, and where the specializer goes

`optimizeMid(ir, opts)` (`packages/mid/src/opt/pipeline.ts:56`) runs, in order: `inline` (small non-recursive
callees, at most `OPT_MAX_CALLEE` = 40 values, and `always_inline` ones; each caller cleaned up after), then on each
function `gvn`, `licm`, `idiom`, `promote`, `unswitch`, `sr` and `simplify`, each followed by cleanups when it changed
something (`OPT_PASSES`, line 47). ctk-c calls it right after lowering (§3.1).

CTK-045 puts `specializeMid` **between the lowering and `optimizeMid`** (its design doc §0.2, §1), in a directory of
its own, `packages/mid/src/spec/`:

```text
 ctk-c lower ──> specializeMid ──> optimizeMid ──> dead ──> backends
                 (spec.* markers removed from every function, whether anything was specialized or not)
```

Running before the optimizer means the interpreter is specialized as the lowering left it: helpers such as
`get_u16` and `set_value` are still calls (§5.7, requirement R0).

### 4.3 Memory to SSA: what exists

The specializer must turn the interpreter's stack and locals, which are memory, into SSA values. Today mid has:

- `SsaBuilder` (`packages/mid/src/ssa.ts:42`), SSA construction for front ends (Braun et al., 2013): a front end
  writes and reads numbered variables per block and gets block parameters; trivial ones are removed. It also serves as
  an SSA updater for passes that copy blocks.
- `gvn` forwards a store to a later load within its scope; `deadSlots` removes slots that are only written.
- `promote` (`opt/promote.ts`) keeps one word of a *static* object in a value through a loop (whole programs only).
- No scalar replacement of aggregates (SROA) and no mem2reg for frame slots.

So nothing after specialization would turn QuickJS's `stack_buf` into SSA values. CTK-045's design keeps that memory
abstract *during* specialization instead (§5.4), and leaves a general slot promotion as a separate improvement.

### 4.4 Reference: mid

| symbol | file:line | purpose |
|---|---|---|
| `Mid` (the IR), `MidIR` | `packages/mid/src/ir.ts:553, 763` | the ops and their evals |
| `COLD`, `ARG_TYPE` | `ir.ts:65, 75` | side tables: cold blocks, block parameter types |
| `ptr.add`, `global.addr`, frame ops | `ir.ts:495, 504, 516–524` | pointers, static objects, frames |
| `call`, `call_indirect` | `ir.ts:660, 671` | calls |
| facts, `POISON`, `UBError` | `packages/mid/src/facts.ts` | facts on ops, checked by the interpreter |
| `SsaBuilder` | `packages/mid/src/ssa.ts:42` | SSA construction and updating |
| `optimizeMid`, `OPT_PASSES`, `OPT_MAX_CALLEE` | `packages/mid/src/opt/pipeline.ts:56, 47, 44` | the optimizer |
| `inlineCalls` | `packages/mid/src/opt/inline.ts:195` | the inliner (always_inline at 225) |
| `simplifyFunction` | `packages/mid/src/opt/simplify.ts:618` | folding, trivial block parameters, CFG cleanup |
| `removeDeadFunctions` | `packages/mid/src/opt/dead.ts:21` | unreachable functions |
| `writeMid`, `readMid` | `packages/mid/src/serial.ts:93, 132` | a module as text and back (caching a build) |
| `tk.attr` | `packages/toolkit/docs/guide.md:1292, 2038` | side tables |

## 5. The specialization pass (CTK-045)

This chapter teaches the pass CTK-045 is building, from its design document (branch `ctk-045/specialize`, commit
9ebb5ab, `design-doc/01-specializing-an-interpreter-in-mid.md`; section numbers below are that document's unless
marked "this guide"). CTK-045 implements it on a toy interpreter; this ticket is its first real user. §5.7 states what
this ticket needs that the toy does not exercise.

### 5.1 The idea, on the toy

CTK-045's toy interpreter (its §2) has eight opcodes, an operand stack `stack[16]` with an index `sp`, three locals,
and the three annotations:

```c
int run(const Ins *code, int n) {
  int stack[16], locals[3] = { n, 0, 0 };
  int sp = 0, pc = 0;
  for (;;) {
    ctk_specialize_on(pc);
    ctk_assume_constant(code, CODE_MAX * sizeof(Ins));
    Ins in = code[pc];
    switch (in.op) {
    case CONST:  stack[sp++] = in.arg;          pc++; break;
    case LOADL:  stack[sp++] = locals[in.arg];  pc++; break;
    case STOREL: locals[in.arg] = stack[--sp];  pc++; break;
    case ADD:    sp--; stack[sp-1] += stack[sp]; pc++; break;
    case LT:     sp--; stack[sp-1] = stack[sp-1] < stack[sp]; pc++; break;
    case JZ:     pc = stack[--sp] ? pc + 1 : in.arg; break;
    case JMP:    pc = in.arg; break;
    case RET:    return stack[sp-1];
    }
  }
}
static const Ins SUM[] = { /* the 19 instructions of sum(n) */ };
int sum(int n) { return run(SUM, n); }
```

`sum` calls `run` with `SUM`, the address of a static constant array. The pass replaces that call by `run`'s work for
`SUM`, and after mid's optimizer `sum` is:

```text
B0:  jump B4(0, 0)
B4:  s4 = phi [B0: 0], [B8: s1]
     i4 = phi [B0: 0], [B8: i1]
     v1 = lt_s i4, n
     br_if v1, B8, B17
B8:  s1 = add s4, i4
     i1 = add i4, 1
     br B4
B17: ret s4
```

The interpreter's loop, its switch, `pc`, `sp`, `stack` and `locals` are gone. What remains is the program's own loop,
with `s` and `i` as SSA values.

### 5.2 The annotations and the entry point

| C (`<ctk/specialize.h>`) | mid op | what it declares |
|---|---|---|
| `ctk_specialize_on(x)` | `spec.key x` | the specialization key: one specialized copy of what follows per value of `x`; `x` must be constant when reached |
| `ctk_assume_constant(p, n)` | `spec.const p, n` | the `n` bytes at `p` do not change from here on: loads from them at constant addresses fold to the module's data |
| `ctk_assume_private(p, n)` | `spec.private p, n` | the `n` bytes at `p` are reached only through `p` in this function, even if the address escapes: the pass keeps them as values |

Under any compiler but ctk-c the macros are empty, so an annotated interpreter still builds with gcc or clang. A
frame slot whose address does not escape is private without an annotation; `ctk_assume_private` is for memory the pass
cannot prove private, such as QuickJS's `alloca`'d block whose address goes into the frame record.

The entry point (its §0.2) is

```ts
specializeMid(ir: ModuleOf<MidIR>, opts: SpecializeOptions): SpecializeReport
// opts: data (the module's data segments), enabled, maxCopies (default 20 000 nodes per call),
//       split (default 4), log
```

It looks for direct calls `call f(a0, …)` where `f` contains a `spec.key`, the caller contains none, and at least one
argument is a constant (`i32.const`, `global.addr`, or `ptr.fromint` of a constant). Each such call is replaced in its
caller by the specialized body, wired as the inliner wires a copy. A specialization that fails is reported and leaves
the call as it was: never a wrong result. Specializing at a call site means "one compiled function per bytecode" is
one small C function per bytecode that calls the interpreter with that bytecode's static address. For QuickJS that is
a generated *stub* per JavaScript function (§6.2).

### 5.3 The algorithm

The pass evaluates the interpreter's mid on an **abstract state** (its §3.1). An abstract value is one of:

| kind | meaning | example |
|---|---|---|
| `const(c, t)` | a constant of mid type `t` | `pc = 4`, an opcode, `sp = 1` |
| `ptr(r, off)` | an address `off` bytes into private region `r` | `&stack[1]` = `ptr(stack, 4)` |
| `dyn(x)` | known only at run time; `x` is the emitted value holding it | `n`, `s + i` |
| `frame` | the interpreter's `frame.enter` handle, while no slot of it is materialized | |

A *region* is one private block of memory; the state holds, per region, non-overlapping entries
`(offset, width, value)`. An op whose operands are all constants is evaluated by its own `eval`, so the pass never
restates an op's semantics; an op with a `dyn` operand is emitted. A *node* is a pair (interpreter block, context)
with an entry state; the context is the value of the last `spec.key` on the path: "this block of the interpreter, while
interpreting the instruction at pc *k*". The pass runs in two phases (its §3.2):

```text
specialize(call site s of interpreter f, with constant arguments):
  # phase 1: the graph of nodes and their entry states, without code
  N0 = node(f.entry, context = none, state = arguments: constants as const, the rest as dyn tokens)
  worklist = [N0]
  while worklist not empty:
    N = worklist.pop()
    for op in N.block:                         # evaluate on N.state
      if all operands const:  state[op] = const(op.eval(...))
      elif op is a load from a region at ptr(r, off):  state[op] = region entry (r, off)
      elif op is a load at a constant address inside a spec.const range:  state[op] = const(bytes of the data)
      elif op is a store to ptr(r, off):  replace the region entries it overlaps
      elif op is spec.key x:  x must be const, else FAIL(s, "key not constant")
      else:  state[op] = dyn token                 # emitted in phase 2
    for each successor edge e of N.block (a branch on a const condition has one):
      target context = the key value if e enters the marker block, else N.context
      T = node for (e.target, target context, the shape of the edge's state)     # splitting, below
      if join(T.state, edge state) changed T.state:  worklist.push(T)
      if nodes > maxCopies:  FAIL(s, "too many copies")
  # phase 2: code
  for each node N: one block, one block parameter per dyn slot of N's final entry state
  re-evaluate each N.block on its final state, emitting the dyn ops; each edge passes the values (or
  materialized constants) for the target's parameters; a ret jumps to the block after the call
  remove every spec.* marker; simplify later removes trivial block parameters (Braun et al.)
```

The lattice per slot is `const` or `ptr` below `dyn`, so an entry state can change only by turning slots into `dyn`,
finitely often. Phase 2 never revises a block, because phase 1 has settled every state first; that is why the pass
has two phases (its §3.2, §8).

**Termination and the key** (its §3.4). Without a key the walk would follow the interpreter's own loop forever. With
it, every path reaching the marker with the same key value enters the same node, and its state is the join. The
program's loop `JMP 4` reaches the node (loop head, pc 4) that exists already. The number of nodes is bounded by
(key values × interpreter blocks × (split + 1)), and the key values are the pcs the bytecode can reach.

**Splitting** (its §3.4). Joining every path at every block loses what one path knows: after `LT`'s integer path the
pushed value's tag is the constant INT, after its slow path it is unknown. Inside one key value, the pass keeps paths
apart when their constants differ (up to `split` nodes per block and key), so `JZ` after `LT` can still test a
constant tag. At **leaders** (§2.4.4: a key value reached from two key values, or the first one) splitting is off:
splitting there would copy the loop head once per value of `i`, an accidental unrolling. A first run of phase 1 with
splitting off finds the leaders.

**Branch conditions refine the state** (its §3.5). On the edge where `x == c` holds, every slot holding `x` becomes
`const(c)` (this changes shapes, so phase 1 does it). On the edge where `x < y` holds, phase 2 emits `x' = refine x`
with a range fact (§5.5) and uses `x'` on that path.

### 5.4 Scalar replacement, and the escaping `sp`

Because each stack slot is at a constant offset in a region (the depth is known at every pc, §2.4.3), each
`stack[sp++] = v` is a region entry update and each `stack[--sp]` a region entry read. Nothing is emitted for either:
that is scalar replacement, done during specialization. The locals are the same when indexed by constants.

The difficulty is a region whose address leaves the function. CTK-045's spike stops when a region address is passed
to a call; its full design (its §3.6) *materializes* the region on that path: a frame slot, stores of the region's
entries before the call, and after the call the entries become `dyn` loads of that memory. In QuickJS this happens at
every call that takes `sp` or `call_argv` (§2.5.3, §2.5.4) and at every `set_value(ctx, &var_buf[idx], v)` that is not
inlined (§5.7, R0, R5).

### 5.5 Facts keyed to SSA values

A check the specializer cannot fold may still be unnecessary because of something true on the path. CTK-045 adds facts
attached to *values* (its §0.3, §4), in a side table `VALUE_FACTS = tk.attr('mid.value-facts')` with no `follows`:

```ts
interface ValueFacts {
  range?: { lo: bigint; hi: bigint };                    // signed bounds of an i32 or i64
  bits?: { zero: bigint; one: bigint };                  // known bits            (design only in the spike)
  object?: { sym: string; how: 'proven' | 'guarded' };   // the address of static object `sym` (design only)
  noescape?: true;                                       //                       (design only)
}
refine(x)      // an op whose result is x: names x on one path so a fact can attach to that name
```

A fact describes one SSA value. When a pass deletes the value, the fact is gone; when a pass replaces it, the fact is
*not* carried over; a clone copies it. So a stale fact cannot justify removing a check: it disappears with its value.
`simplify` gains `rangeOf(v)` and folds comparisons, the overflow test `(int)r != r`, and `*_overflow` ops that the
ranges decide. The worked example (its §4.4) removes a loop counter's tag tests during specialization (from equality
refinements) and its overflow test in `simplify` (from the range on the refined counter).

For QuickJS on ctk-c a tag is the high half of an `i64` (§2.2), so a tag fact is a `bits` fact on that `i64`
(its §0.3), which the spike leaves as design (§5.7, R7).

### 5.6 The per-copy check

Every piece of specialized code has an exact reference: the copy for pc *k* must do what the interpreter does for one
turn of its loop with `pc = k` from the node's entry state. The check (its §6) builds concrete states from a node's
abstract entry state (constants as they are, generated values for `dyn` slots, regions written to scratch memory),
runs the interpreter's mid from the marker block and the specialized blocks from the node's block with the toolkit's
evaluation, and compares the exit, every slot of the target's state, the calls made and the traps. Inputs are
exhaustive over boundary values when the product is small (at most 4,096 states), then 256 random states; no SMT
solver (the toolkit has no runtime dependencies). Facts that removed checks are validated twice: their derivation by
sampling, and their use at run time by `assertFacts(fn)`, which traps when a fact is false.

### 5.7 What CTK-045 delivers, and what this ticket needs from it

CTK-045's spike runs on a toy whose handlers call nothing, whose values are 32-bit integers or two words, and whose
bytecode is an array the toy indexes directly. QuickJS differs in each respect. The table lists what this ticket
needs, where CTK-045's design stands on it, and whether it blocks a phase of this ticket (§11).

| # | need (QuickJS) | CTK-045 (design doc §) | blocks |
|---|---|---|---|
| R0 | **the interpreter's helpers inlined before or during specialization**: `get_u16`, `get_u32` (`cutils.h:179, 194`), `set_value` (`quickjs.c:2664`), `JS_DupValue`, `JS_FreeValue`, `JS_NewInt32` are `static inline`, and are still calls in mid when `specializeMid` runs before `optimizeMid`. A call is emitted as a call (§3.6), so `idx = get_u16(pc)` would be `dyn` and `var_buf[idx]` an unknown address | not covered: the toy has no helpers | **B** |
| R1 | the three intrinsics and `<ctk/specialize.h>`, empty under other compilers | §0.1, spike | A uses its own empty macros; B needs it |
| R2 | specialization at a call site whose argument is the `global.addr` of a constant image (§6.1) | §0.2, spike | B |
| R3 | `spec.const` over a static struct: loads at constant offsets fold to the data's bytes, including loads through a constant pointer read from that data | §3.1, spike | B |
| R4 | `spec.private` over memory from `alloca` (QuickJS's `local_buf`) | §0.1 names exactly this case | B |
| R5 | materialization of a region at a call that takes its address (`js_add_slow(ctx, sp)`, `OP_call`'s `call_argv`, `set_value(&var_buf[idx])`), and reloading after it | §3.6 full design; the spike stops | **B** |
| R6 | a store of a private region's address into memory (`sf->var_buf = var_buf`, `sf->arg_buf`): the store must write the region's real address while its contents stay abstract | §0.1 says the address may escape; how the store is emitted is not stated | B (to confirm) |
| R7 | tag facts on NaN-boxed `i64`s (`bits` on the high half), so that a tag tested in one handler is known in the next | §0.3, design only | B's speed, not its correctness |
| R8 | a `call_indirect` whose table index is a constant becomes a direct `call` (callee folding, §8.1) | §4.5's consumer says it folds; not specified | C |
| R9 | budgets for QuickJS: `maxCopies` large enough for functions of hundreds of instructions; a report of the nodes per call, of why a call was left alone, and of the regions materialized | §0.2 report | B (measurement) |
| R10 | the per-copy check on handlers that call QuickJS's runtime: differential, not exhaustive | §6.2 | B (validation) |
| R11 | loops with constant trip counts outside any key context unrolled: the prologue's three initialization loops (`arg_buf`, `var_buf`, `var_refs`, `quickjs.c:17874–17893`) index a region by the loop counter; with `split` = 4, a fifth iteration would join to a `dyn` counter and an unknown address | §3.4 bounds splitting per (block, key); the prologue has no key yet | **B** |
| R12 | *(found by the build)* two addresses into one region compared or subtracted (`while (sp > stack_buf)`, `for (pval = local_buf; pval < sp; pval++)`) | not covered; built on this branch (0253e0c) | B |
| R13 | *(found by the build)* a value stored as `f64` and loaded as `i64` from a private slot (NaN-boxing's union in `__JS_NewFloat64`) | not covered; built on this branch (0253e0c) | B |
| R14 | *(found by the build)* the frames of the interpreter and its inlined helpers: no copy has a frame of its own, because two copies that join would pass a frame handle as a block argument, which legalize refuses. Slots that became regions need no frame; the others share one frame around the whole specialization; a helper's regions end at its `frame.leave` | not covered; built on this branch | B |
| R15 | *(found by the build)* states that hold different addresses into regions are told apart before the split limit counts them: the exit frees locals and stack in a loop over an address (`for (pval = local_buf; pval < sp; pval++)`), one turn per slot | refused above 8 slots; built on this branch | B |
| R16 | *(found by the build)* the word at an address passed to a call is read back even when the state knew nothing of it: `js_post_inc_slow` writes the slot above the stack's top | refused; built on this branch | B |

R0, R5 and R11 are the ones that would stop phase B outright; raise them with CTK-045 as soon as phase A starts (its §9 is
"what QuickJS will need", to be filled in at the end of that ticket). A workable answer for R0 that does not need
CTK-045's pass to change: run the inliner on the interpreter's function, restricted to `always_inline` and small
callees, before `specializeMid` (in ctk-c's `compileProgram`, or in apps/qjs's build which calls the passes itself).

*Built (build diary steps 4 and 5):* CTK-045's 8d9c67d met R0, R5 and R11 on its toy. On QuickJS two of them needed
more: R0's inliner kept its 4,000-value limit per caller, which `js_call_bytecode` is far over, so no helper was inlined
(fixed: no caller limit for interpreters); and R4, "meets, untested", made a new region on every evaluation of a
`spec.private` node (fixed: one region per marker). R6 was not needed: the image path stores no pointer into the private
block (§6.2). R12 to R16 are new. The fixes are small and on this branch, with a toy of their own
(`apps/c/test/specialize/boxed.c`, every copy checked against the interpreter).

## 6. Preparing QuickJS for the pass (Proposal)

Everything in this chapter is a design for the build agent. It is written as a patch of `quickjs.c` applied when the
source is extracted (§9.1), plus C files of apps/qjs compiled in the same translation unit as `quickjs.c`, so they can
use its static types and functions.

The pass can only fold what is a constant at a known address in the module's data (R3). A `JSFunctionBytecode` is a
heap object made at run time; its bytecode lives in that heap object. So the patch gives the interpreter a second
source for everything it reads from `b` that is fixed for a function: an **image**, a static constant made at build
time.

### 6.1 The image: the constant part of a `JSFunctionBytecode`

```c
/* apps/qjs/c/ctk-qjs.h (Proposal) */
typedef JSValue (*CtkCallFn)(JSContext *ctx, JSValueConst func_obj, JSValueConst this_obj,
                             JSValueConst new_target, int argc, JSValue *argv, int flags);   /* JS_CallInternal's shape */

typedef struct CtkCatch {          /* per instruction: where an exception raised there goes (§6.5) */
    int16_t depth;                 /* stack depth of the innermost marker (OP_catch or for-of), or -1: none */
    uint32_t handler;              /* the handler's offset in the bytecode; 0: a for-of iterator to close */
    int32_t outer;                 /* for a for-of marker: the instruction offset whose entry names the next
                                      marker out (the search goes on after closing the iterator), or -1 */
} CtkCatch;

typedef struct CtkImage {
    const uint8_t *code;           /* the relocated bytecode: equal to b->byte_code_buf's bytes when bound */
    uint32_t byte_code_len;
    uint16_t arg_count, var_count, stack_size, var_ref_count;
    uint8_t func_kind, js_mode;
    const CtkCatch *catch_tab;     /* indexed by instruction offset */
    CtkCallFn const *callee_tab;   /* phase C: a known callee's stub per call instruction, or NULL (§8.1) */
    CtkCallFn stub;                /* this function's compiled code */
} CtkImage;
```

The build writes one image per function, as C:

```c
static const uint8_t qjs_code_3[41] = { /* the 41 bytes of sum's relocated bytecode (§2.4.2) */ };
static const CtkCatch qjs_catch_3[41] = { ... };
static JSValue qjs_stub_3(JSContext *, JSValueConst, JSValueConst, JSValueConst, int, JSValue *, int);
static const CtkImage qjs_img_3 = { qjs_code_3, 41, 1, 2, 2, 0, 0, 0, qjs_catch_3, NULL, qjs_stub_3 };
static JSValue qjs_stub_3(JSContext *ctx, JSValueConst f, JSValueConst t, JSValueConst nt,
                          int argc, JSValue *argv, int flags) {
    return js_call_bytecode(ctx, f, t, nt, argc, argv, flags, &qjs_img_3);    /* the call specializeMid rewrites */
}
```

The bytes are *relocated* bytecode: what `b->byte_code_buf` holds after `JS_ReadObject` in a runtime initialized as the
final program initializes it (§2.8). The build gets them by running the program's own `main` in a dump mode (§9.2): same
initialization, same read, then a walk of every function (the top level and, recursively, the `JSFunctionBytecode`s in
each constant pool) that prints its bytes and header fields. The per-instruction tables are computed in TypeScript
from the bytes (§9.1, `bytecode.ts`): a replica of `compute_stack_size`'s walk (`quickjs.c:35636–35835`) that records,
per instruction, the stack depth and the innermost catch position (an `OP_catch` or `OP_for_of_start`, with the chain
of outer markers for the for-of case), and checks its
maximum depth against the dumped `stack_size`.

### 6.2 One more parameter: `js_call_bytecode`

The patch renames `JS_CallInternal`'s body to `js_call_bytecode`, with one more parameter, and keeps
`JS_CallInternal` as a wrapper, so no caller changes:

```c
static JSValue JS_CallInternal(JSContext *ctx, JSValueConst func_obj, JSValueConst this_obj,
                               JSValueConst new_target, int argc, JSValue *argv, int flags)
{
    return js_call_bytecode(ctx, func_obj, this_obj, new_target, argc, argv, flags, NULL);
}

static JSValue js_call_bytecode(JSContext *caller_ctx, JSValueConst func_obj, JSValueConst this_obj,
                                JSValueConst new_target, int argc, JSValue *argv, int flags,
                                const CtkImage *img)
{
    ... the prologue as before, until b = p->u.func.function_bytecode;
    if (!img && b->ctk_code && !(flags & JS_CALL_FLAG_GENERATOR))           /* compiled code is bound (§7) */
        return b->ctk_code(caller_ctx, func_obj, this_obj, new_target, argc, argv, flags);
    const uint8_t *code_base;
    int arg_count, var_count, stack_size, var_ref_count;
    if (img) {
        ctk_assume_constant(img, sizeof(*img));
        ctk_assume_constant(img->code, img->byte_code_len);
        ctk_assume_constant(img->catch_tab, img->byte_code_len * sizeof(CtkCatch));
        code_base = img->code;  arg_count = img->arg_count;  var_count = img->var_count;
        stack_size = img->stack_size;  var_ref_count = img->var_ref_count;
    } else {
        code_base = b->byte_code_buf;  arg_count = b->arg_count;  ...     /* the interpreter as it was */
    }
    ... the prologue, reading the locals above instead of b->…; local_buf = alloca(alloca_size);
    if (img)
        ctk_assume_private(stack_buf, stack_size * sizeof(JSValue));       /* and var_buf: see below */
    pc = code_base;
 restart:
    for (;;) {
        if (img) {
            op_pc = pc;                                     /* the current instruction, for §6.5 and §8.1 */
            ctk_specialize_on(pc);
        }
        SWITCH(pc) { ... every b->byte_code_buf in a handler becomes code_base ... }
    }
    ...
}
```

Under specialization `img` is the constant `&qjs_img_3`, so `if (!img && …)` folds away, every `img->…` read folds to
the image's bytes, `alloca_size` is a constant, `pc` starts as the constant `qjs_code_3`, and the marker sees a constant
key at every turn of the loop. In a normal call `img` is `NULL` and the interpreter runs as before. A generator or async
function never gets a stub (§2.7), so the generator path at the top of the prologue is not specialized. One detail of
CTK-045's trigger: the wrapper's call passes `NULL`, a constant, so `specializeMid` will try it, find a key that is not
constant, report it and leave it alone. Ask CTK-045 for a way to name the argument to specialize on (or to skip
callers by name) if that report is noise.

Three details of the prologue:

- **Arguments.** When the caller passes at least as many arguments as declared, `arg_buf` is the caller's `argv`
  (§2.5.4), which is not private. In the `img` path the patch takes the copying path of `JS_CALL_FLAG_COPY_ARGV`
  always, so the arguments are in `local_buf` and can be private. It costs a duplicate and a free per argument per
  call, and makes every argument an SSA value. Measure both if in doubt.
- **Captured locals.** A local with `is_captured` is reached through a `JSVarRef` pointer (§2.6), so it may not be in
  a private region. Phase B gives stubs only to functions with `var_ref_count == 0`, and declares the whole of
  `var_buf` and `stack_buf` private. Phase D declares the stack private and each uncaptured local separately (a loop
  over a captured-bit table in the image, unrolled under specialization).
- **The initialization loops** (`quickjs.c:17874–17893`) index the region by a loop counter: R11 (§5.7).

*Built (build diary step 4):* four details the design above did not have. (1) The wrapper passes `ctk_no_image`, a
`NULL` read through a `volatile` pointer, so the interpreter's own call is never a constant image to `specializeMid`
(simpler than naming the parameter to specialize on). (2) The generator resume at the top of the prologue (`pc =
sf->cur_pc; goto restart`) is reachable whenever `func_obj`'s tag is unknown, and makes the key dynamic: the patch
guards it with `!img`. (3) The arguments are copied with a constant trip count, `arg_buf[i] = i < argc ?
JS_DupValue(argv[i]) : JS_UNDEFINED` for `i < arg_count`, so that the copy unrolls. (4) The frame record gets `NULL` for
`var_buf`, `arg_buf` and `var_refs` on the image path instead of the region's address (R6 avoided): nothing a function
in phase B's subset does reads them (no closure over the frame, no `arguments` object, no direct `eval`). The patch is
made by `scripts/03-make-ctk-qjs-patch.ts` from the pristine `quickjs.c`.

### 6.3 What the marker turns into

At the marker, `pc` is a constant pointer into `qjs_code_3`. `*pc++` (the switch's operand) is a load at a constant
address inside a `spec.const` range: it folds to the opcode byte. The switch on a constant folds to one case. In the
case, `get_u16(pc)` folds to the operand once the helper is inlined (R0), `var_buf[idx]` is `ptr(local, 8 × idx)`, and
`sp` is `ptr(local, 8 × (var_count + depth))`. Each handler's work on the stack is a region update; what remains is
the handler's dynamic work.

### 6.4 Calls, and the memory they need

`OP_call` passes `call_argv = sp - call_argc` (§2.5.4), and `OP_add`'s slow path passes `sp` (§2.5.3). With R5, the
pass writes the stack slots below the call's `sp` to memory before the call and reads them back after it; the other
slots stay values. The callee is reached through `JS_CallInternal`, which jumps to the callee's stub when one is bound
(§7.2). The frame record stays memory: `sf->cur_pc = pc` stores a constant address, `sf->var_buf = var_buf` stores the
region's real address (R6), and `rt->current_stack_frame = sf` links it as before.

### 6.5 Exceptions: a table instead of a search

In the `img` path the patch replaces the search of §2.5.5 by a lookup in the image:

```c
 exception:
    ... the backtrace, as before ...
    if (img && !rt->current_exception_is_uncatchable) {
        const CtkCatch *c = &img->catch_tab[op_pc - code_base];   /* a constant under specialization */
        while (sp > stack_buf + c->depth + 1)                      /* a constant number of slots */
            JS_FreeValue(ctx, *--sp);
        while (c->depth >= 0 && c->handler == 0) {                 /* for-of markers: close, search on */
            ... free down to the marker, close the iterator as the original does (quickjs.c:20559–20563) ...
            c = c->outer >= 0 ? &img->catch_tab[c->outer] : &NO_CATCH;  /* a constant chain */
        }
        if (c->depth >= 0) {
            sp--;                                                  /* the marker itself */
            *sp++ = rt->current_exception;
            rt->current_exception = JS_UNINITIALIZED;
            pc = code_base + c->handler;
            goto restart;
        }
        /* no catch in this function: fall through to the exit with JS_EXCEPTION */
    } else if (!rt->current_exception_is_uncatchable) {
        ... the original search ...
    }
```

At each pc the table entry is a constant, the loops run a constant number of times, and `goto restart` reaches the
marker with a constant pc: the catch handler's node. An exception edge in a specialized function is a branch to its
handler's block, or to the exit, decided at build time. This is correct because the catch position per pc is the
compiler's own (§2.4.3): the marker the search would find is the one the table names. The catch-offset value still
sits on the stack (`OP_catch` pushes it as a constant), so `OP_nip_catch` and `OP_ret` see what they always saw.

*Built:* deferred to phase D. Phase B's subset (§11.2) has no `catch`, `for_of_start` or `for_in_start`, so a stubbed
function has no marker on its stack, and the image path's exception handler only frees the stack (a constant number of
slots) and returns `JS_EXCEPTION`. The image carries no catch table yet.

### 6.6 Worked example: `sum`, specialized

This is what specializing `js_call_bytecode` on `sum`'s image should produce, written as simplified mid and abridged
(the prologue, the interrupt polls' slow calls and the exception exits are left out). It is an illustration of the
target, not the output of an existing pass. `n` is the argument (an `i64`), `s` and `i` the two locals.

```text
entry:                                  ; pcs 0-9: set_loc_uninitialized, push_0, put_loc0, ... all static
  jump L10(s = 0x0, i = 0x0)            ; JS_MKVAL(JS_TAG_INT, 0) = 0
L10(s, i):                              ; pc 10, a leader: one block, s and i are its parameters
  ti  = i32.wrap(i64.shr_u(i, 32))      ; get_loc_check 1: is i uninitialized?
  br_if (ti == 4), Lthrow10, L13        ; JS_TAG_UNINITIALIZED: ReferenceError
L13:                                    ; get_arg0, then lt (depth 2: i, n)
  tb  = i32.or(ti, i32.wrap(i64.shr_u(n, 32)))
  br_if (tb == 0), L14int, L14slow      ; JS_VALUE_IS_BOTH_INT
L14int:
  c   = i32.lt_s(i32.wrap(i), i32.wrap(n))
  jump L15(c)                           ; the result is a bool: tag 1, payload c
L15(c):                                 ; if_false8 37: the tag is the constant BOOL, so only c is tested
  poll ctx->interrupt_counter           ; js_poll_interrupts: a load, a decrement, a store, a branch
  br_if c, L17, L37
L17:                                    ; get_loc_check 0, get_loc_check 1, add (depth 2: s, i)
  ...                                   ; the uninitialized tests on s and i (tags of block parameters)
  br_if (both tags 0), L23int, L23other
L23int:
  r   = i64.add(i64.extend_i32_s(wrap s), i64.extend_i32_s(wrap i))
  br_if (i64.extend_i32_s(i32.wrap r) != r), L23dbl, L23mk
L23mk:
  s1  = i64.extend_i32_u(i32.wrap r)    ; JS_NewInt32(r)
  ...                                   ; put_loc_check 0 (set_value: the old s is an int, JS_FreeValue's test stays)
                                        ; get_loc_check 1, post_inc, put_loc_check 1, drop: the same shape for i
  poll ctx->interrupt_counter           ; goto8 10
  jump L10(s1, i1)
L37:
  ...                                   ; get_loc_check 0, return: free the locals, unlink the frame, ret s
L14slow, L23other, L23dbl:               ; the other paths of lt and add: calls into the runtime with the stack
  ...                                   ; slots they read materialized (R5), then back to the main path
```

What to notice:

- The dispatch, `pc`, `sp`, the stack and the locals are gone: they are constants and block parameters.
- The value tests stay: every tag is unknown at the loop head, because `s` and `i` are block parameters whose
  incoming values have different shapes (the constant 0 on entry, an addition's result on the back edge). Splitting
  is off at leaders (§5.3), so the loop head does not keep them apart.
- The test on `if_false`'s operand folded during specialization: `lt` pushed a value whose tag is the constant BOOL.
- Removing the remaining tests is the job of facts (§5.5): `ti == 0` holds on the edge into L14int, and with R7 a tag
  known on one edge is known in the next handler. That is phase B's measurement, not its acceptance.

Per iteration this is on the order of 30 to 40 mid operations, against 495 machine instructions for the interpreted
loop on ctk-c (§1.4). Phase B measures it with callgrind.

### 6.7 What specialization does not remove

- **Tag tests**, unless a fact proves them (§5.5, R7).
- **Reference counting**: `JS_DupValue` on `get_loc` and `JS_FreeValue` on `put_loc` test the tag; with an `int` tag
  known they fold away, otherwise they stay.
- **Property access**: `OP_get_field` is a call into the shape lookup on every execution (§2.3).
- **The interrupt poll** on every branch (§2.5.3).
- **Runtime calls**: `js_add_slow`, string concatenation, object creation, calls through `JS_CallInternal`.

So the expected result is a clear gain over QuickJS's interpreter, from dispatch and stack traffic, and code that stays
behind apps/js with a profile. The two engines have different jobs: this one runs all of JavaScript now; apps/js is the
fast V8-shaped engine. Each is the other's differential reference.

## 7. Binding compiled code, and the fallback (Proposal)

### 7.1 When and how a function finds its image

A `JSFunctionBytecode` is made in two places: `JS_ReadFunctionTag` (`quickjs.c:38627`), when serialized bytecode is
read, and `js_create_function` (`quickjs.c:35907`), when QuickJS's compiler compiles source at run time (`eval`,
`new Function`, a module loaded from source). The patch calls one hook at the end of both:

```c
/* apps/qjs/c/ctk-qjs-bind.c (Proposal), compiled in quickjs.c's translation unit */
extern const CtkImage *const ctk_images[];      /* generated, sorted by ctk_hash */
extern const uint32_t ctk_image_count;

static void ctk_bind(JSFunctionBytecode *b) {
    if (b->func_kind != JS_FUNC_NORMAL) return;                         /* generators: interpreter (§2.7) */
    uint32_t h = ctk_hash(b->byte_code_buf, b->byte_code_len);
    for (const CtkImage *img = ctk_find(h); img; img = ctk_next(img, h)) {
        if (img->byte_code_len == b->byte_code_len && img->arg_count == b->arg_count
            && img->var_count == b->var_count && img->stack_size == b->stack_size
            && img->var_ref_count == b->var_ref_count && img->js_mode == b->js_mode
            && memcmp(img->code, b->byte_code_buf, b->byte_code_len) == 0) {
            b->byte_code_buf = (uint8_t *)img->code;    /* the same bytes, at the image's address */
            b->ctk_code = img->stub;                    /* the field the patch adds to JSFunctionBytecode */
            return;
        }
    }
}
```

Binding is by *content*: a function runs compiled code exactly when its bytes and its header equal an image's. The
consequences:

- **It is always correct.** The stub is the interpreter specialized on those bytes and that header; the function has
  those bytes and that header. A function whose atoms came out different (§2.8) does not match and is interpreted.
- **It covers more than the functions read from the program's bytecode.** A function compiled at run time from a
  string that the build also compiled (an `eval` of a constant string, §8.2) matches its image by content.
- **The pointer moves to the image.** `b->byte_code_buf` is set to the image's copy of the same bytes, so that
  `sf->cur_pc` values stored by compiled code (pointers into the image) and offsets computed from
  `b->byte_code_buf` elsewhere in QuickJS (backtraces, `quickjs.c:7595`) agree. QuickJS never writes bytecode, and
  `free_function_bytecode` only reads the atoms out of it (§2.8), so pointing it at constant data is safe. When the
  bytecode was copied into `b`'s own allocation, that copy is simply no longer read.

### 7.2 The call path

```mermaid
sequenceDiagram
  participant C as caller (compiled or interpreted)
  participant I as JS_CallInternal(f, …)
  participant B as js_call_bytecode(…, NULL)
  participant S as qjs_stub_3 (compiled sum)
  C->>I: call f
  I->>B: img = NULL
  B->>B: prologue: f is a bytecode function, b = f's JSFunctionBytecode
  alt b->ctk_code is set (bound at creation)
    B->>S: b->ctk_code(ctx, f, this, new_target, argc, argv, flags)
    S-->>C: result (or JS_EXCEPTION)
  else not bound
    B->>B: interpret b's bytecode
    B-->>C: result
  end
```

The check costs one load and one compare per call of a bytecode function. Phase C removes even that where the callee is
known (§8.1).

### 7.3 What runs where

| function | runs | why |
|---|---|---|
| a normal function of the program, its opcodes in the supported subset | compiled stub | bound at `JS_ReadObject` |
| a function with an opcode outside the subset (phases B, C) | interpreter | the build writes no stub for it, and reports why |
| a function whose specialization failed (R0, R5, R11, budget) | the image path of `js_call_bytecode`, interpreting | the stub's call was left as a call; the report names the reason |
| a generator, async function or async generator | interpreter | §2.7 |
| a function compiled at run time from a computed string | interpreter | no image has its bytes |
| a function compiled at run time from a string the build compiled too | compiled stub, if its bytes match | §8.2 |
| any function, when the program's runtime interned atoms differently | interpreter | the bytes differ |

The build prints a coverage report (functions, stubs, bound at run time with `--stats`) so that "how much ran compiled"
is a number in every measurement.

## 8. Folding what exists at build time

The user's observation: functions that exist at build time can be folded as constants too, and only functions created
at run time need the interpreter. This chapter separates what is proven at build time, what needs a guard, and what
needs a snapshot of the heap.

### 8.1 Callee folding

A call through `JS_CallInternal` costs the prologue's checks, a load of `b->ctk_code` and an indirect call (§7.2).
When the callee is known, the call can go straight to its stub, and mid's inliner can inline a small one.

**Proven (phase C).** A script-level `const f = function (…) {…}` (or an arrow function) is a global lexical binding
that cannot be assigned after its initialization (`OP_put_var` refuses it, `quickjs.c:18525`). The build's bytecode
analysis (`bytecode.ts`) proves "the value pushed by `get_var f` at pc *p* of function *g* is a closure of image *k*"
when: the binding is lexical and `const`; the top-level code initializes it exactly once, from `fclosure k`; and a
read before initialization throws (the uninitialized test of `OP_get_var` stays, §2.6). It proves "the callee of the
call at pc *q* is that value" by tracking which instruction pushed each stack slot (the same walk as the stack depths:
one origin per slot per pc, *unknown* where two paths disagree). The result is the image's `callee_tab`: at pc *q*,
the stub of image *k*. The patch's `OP_call`, in the `img` path:

```c
call_argv = sp - call_argc;
sf->cur_pc = pc;
CtkCallFn k = img ? img->callee_tab ? img->callee_tab[op_pc - code_base] : NULL : NULL;
if (k)
    ret_val = k(ctx, call_argv[-1], JS_UNDEFINED, JS_UNDEFINED, call_argc, call_argv, 0);   /* direct */
else
    ret_val = JS_CallInternal(ctx, call_argv[-1], JS_UNDEFINED, JS_UNDEFINED, call_argc, call_argv, 0);
```

Under specialization `k` is a constant function address, so the call is a `call_indirect` with a constant index, which
must become a direct `call` (R8). The closure object is still passed (`call_argv[-1]`): the stub reads its `var_refs`
from it. Module-level function declarations never assigned in the module are a second proven case of the same shape.

**Guarded (design only).** A top-level `function fib(n)` in a script is a property of the global object, which any
code may replace; that is how apps/js's corpus is written (`apps/js/corpus/fib.js`). The guard compares the callee's
bound code with the expected stub and calls it directly on success:

```c
if (JS_VALUE_GET_TAG(f) == JS_TAG_OBJECT && JS_VALUE_GET_OBJ(f)->class_id == JS_CLASS_BYTECODE_FUNCTION
    && JS_VALUE_GET_OBJ(f)->u.func.function_bytecode->ctk_code == k)
    ret_val = k(...);                 /* CTK-045's `object … how: 'guarded'` fact attaches here (its §4.5) */
else
    ret_val = JS_CallInternal(...);
```

The table entry for a guarded call is a *prediction* (the binding's initializer at build time); a wrong prediction costs
the guard, never correctness.

### 8.2 `eval` with a constant string

QuickJS compiles `eval`'s argument at run time, through `js_create_function`, which calls the binding hook (§7.1). So
compiling a constant string at build time needs no new mechanism at run time: the build produces the image the run
time compile will produce, and binding by content does the rest. Producing it is the design question:

- *Indirect eval and `new Function(constant)`* compile in the global scope. The build compiles the string in a fresh
  runtime initialized as the program's, as it does the program itself.
- *Direct eval* compiles in the caller's scope: the bytecode depends on the enclosing function's variables. The build
  would have to run the eval once in that scope (during a build-time run of the top level, or of a training input) and
  capture the result.

Either way a mismatch (a different atom, a different scope) only means the function is interpreted. Design only.

### 8.3 A build-time heap snapshot (design only)

Proven callee folding stops at what the bytecode shows. A snapshot of the heap after the program's top-level code has
run shows much more: the global object's properties, frozen objects, the closures stored in `const` bindings, every
`JSFunctionBytecode` at a fixed address. The precedent is Wizer (Bytecode Alliance), which runs a WebAssembly module's
initialization function and writes its memory and globals back as the data of a new module. StarlingMonkey, the
SpiderMonkey-based JavaScript runtime of the Bytecode Alliance, uses Wizer to pre-initialize the engine with the
application's code loaded, and weval (Chris Fallin) to partially evaluate SpiderMonkey's portable interpreter on the
bytecode in that snapshot: the same projection as this ticket's, on a snapshot instead of on serialized bytecode.

Programs built by ctk-c have the same structure as a WebAssembly module, natively too: one linear memory, a stack-pointer
global, a data section. A snapshot is therefore:

1. Build the program with a marker call `ctk_snapshot()` in its `main` after the top-level code has run (and before
   anything time- or input-dependent).
2. Run it (natively, or on mid's interpreter) to the marker; dump the linear memory and the globals.
3. Rebuild the module with that memory as its data and a `main` that resumes after the marker.

Then a `JSFunctionBytecode` *is* static data, `ctk_assume_constant` can cover its immutable fields, a closure in a
`const` binding is a constant address (CTK-045's `object … how: 'proven'` fact), and the atom problem of §2.8
disappears (the atoms are in the snapshot). Open questions for that design: what state the WASI host holds (open
files), values that must not be frozen (`Date.now()`, `Math.random()`'s seed), reference counts in snapshot objects that
the program will change (only immutable fields may be `spec.const`), and the snapshot's size.

## 9. The application: apps/qjs (Proposal)

A new private workspace, `apps/qjs` (`@go-go-golems/ctk-qjs`), holds the compiler. It depends on the toolkit, ctk-c,
mid, the backends and apps/wasm (for the native host), as packages, never through relative paths (AGENTS.md).

### 9.1 Layout

```text
apps/qjs/
  package.json               scripts: check (tsc), test (checks off only: §10.1), qjs (the CLI)
  tsconfig.json              customConditions: ["ctk-source"]
  README.md
  quickjs/
    manifest.json            a real-world manifest (apps/c/realworld/manifest.ts's format): QuickJS 2026-06-04's
                             archive and sha256, root, patches ["ours:ctk-qjs.patch"], the program qjs and one smoke
                             run (loadProject requires a program with a run)
    ctk-qjs.patch            the patch of quickjs.c: js_call_bytecode, the image path, the annotations, the catch
                             table path, the binding hook calls, the ctk_code field (§6, §7)
    quickjs-qjs.c            #define __EMSCRIPTEN__ 1, CONFIG_STACK_CHECK 1; #include "quickjs.c";
                             #include "ctk-qjs-bind.c" (one translation unit: static access)
    quickjs-libc-wasi.c, repl-none.c, wasi/   copies of apps/c/realworld/quickjs's (or ours: paths to them)
  c/
    ctk-qjs.h                CtkImage, CtkCatch, CtkCallFn; the annotation macros (empty unless CTK_QJS_SPECIALIZE)
    ctk-qjs-bind.c           ctk_bind, ctk_hash, the dump mode's function walk
    qjs-main.c               the program's main: runtime and std init, read the embedded bytecode, run;
                             --compile IN.js OUT.bin, --dump-images IN.bin (build-time modes)
  src/
    index.ts                 the API (below)
    cli.ts                   the command line (below)
    bytecode.ts              the opcode table from quickjs-opcode.h, a decoder and disassembler, leaders, the depth
                             and catch walk (checked against stack_size), slot origins (§8.1), the subset check
    images.ts                images, tables and stubs as C
    build.ts                 the pipeline (§9.2), with a cache of QuickJS's build
    run.ts                   running a build natively (runNative) or as Wasm
  tools/
    fetch.ts                 fetchProject on quickjs/manifest.json (the gate's qjs-quickjs fetch)
    corpus.ts                apps/js/corpus through interp and spec (the qjs/corpus suite)
    test262.ts               test262 through interp and spec (the test262/qjs suite); fetch subcommand
    test262-pin.ts           TEST262_COMMIT, TEST262_SHA256, TEST262_DIR (the same as CTK-JS-019's)
  test/
    bytecode.test.ts         decoder, depths and catch table on dumped functions (no QuickJS build)
    images.test.ts           generated C for a small function (no QuickJS build)
    qjs.test.ts              one QuickJS build: run, embedded bytecode, binding report (the only expensive file)
```

### 9.2 The build pipeline

```text
buildProgram(js source, opts):
  qjs  = buildQuickJS({ specialize: false })      # once per tree: ctk-c over the patched QuickJS and qjs-main.c,
                                                  # cached by the inputs' hash (writeMid/readMid, the .so)
  bin  = run(qjs, ['--compile', 'prog.js', 'prog.bin'])           # QuickJS's own compiler, natively
  dump = run(qjs, ['--dump-images', 'prog.bin'])                  # relocated bytes and headers, per function
  fns  = decode(dump)                                             # bytecode.ts: depths, catch, origins, subset
  c    = images(fns, { stubs: fns.filter(f => opts.specialize && supported(f)) })   # images.ts
         + 'const uint8_t qjs_program[] = { bin }'
  prog = compileProgram([...quickjsSources, 'qjs-main.c', 'program.c'],
                        { libc: wasiLibc(), defines: { CTK_QJS_SPECIALIZE: opts.specialize ? '1' : '' }, … })
         # with the specializer: lower -> (R0: inline the interpreter's helpers) -> specializeMid -> optimizeMid
  return { so: compileNative(prog), report: { functions, stubs, specialized, why-not, nodes, size, ms } }
```

Phase A builds everything but the stubs: the same program with its bytecode embedded, run by the interpreter. That
validates the pipeline, the dump and the decoder before the pass exists.

*Built:* `js_call_bytecode` is `static` in `quickjs.c`, so a stub in a file of its own cannot call it. The program's C
(`ctk-qjs-program.c`, `src/images.ts`) is included at the end of `quickjs/quickjs-qjs.c` when `CTK_QJS_PROGRAM` is
defined, from the build's own include directory; the interpreter-only build links `c/ctk-qjs-noimages.c` (an empty
table, no program) instead. A stub whose specialized code a later stage refuses is dropped and the program built again
(`buildProgram`), so a build always ends with a correct program.

Two costs shape the build. Compiling QuickJS takes about 16 s in ctk-c (§1.4) and the native backend more; a build per
JavaScript program is therefore a build of QuickJS plus a small file. Caching the front end's analysis of QuickJS's
units in the process (as ctk-c's library archive caches its members, `apps/c/src/index.ts`, the `libc` stage) and
building many programs in one process is the first speed-up; batching many test files into one program (one function
per file, as CTK-JS-019's test262 runner batches native tests) is the second.

### 9.3 Command line and API

```sh
npm run qjs -- run prog.js [--engine interp|spec] [--check prog.stdout] [--stats]   # build if needed, run natively
npm run qjs -- build prog.js -o prog.so [--engine spec] [--wasm prog.wasm] [--keep DIR]
npm run qjs -- bytecode prog.js [fn]          # disassembly with depth, catch, leaders, origins
npm run qjs -- report prog.js                 # per function: stub or not and why; specialized or not and why; nodes
npm run qjs -- mid prog.js fn [-O]            # the stub's mid after specializeMid (and after optimizeMid)
```

```ts
// apps/qjs/src/index.ts (Proposal)
export interface QjsBuildOptions { specialize?: boolean; work?: string; wasm?: boolean; keep?: boolean }
export interface FunctionReport { name: string; image: number; stub: boolean; why?: string; specialized?: boolean;
                                  nodes?: number; bytes?: number }
export function buildQuickJS(opts?: { specialize?: boolean; work?: string }): { so: string; mid: string };
export function compileJS(source: string, path: string): Uint8Array;               // bytecode, by QuickJS itself
export function dumpImages(bytecode: Uint8Array): DumpedFunction[];
export function decode(fn: DumpedFunction): Decoded;                                // bytecode.ts
export function buildProgram(source: string, path: string, opts?: QjsBuildOptions):
  { so: string; wasm?: string; report: FunctionReport[] };
export function runBuilt(so: string, args: string[], opts?: RunOptions): NativeRun;  // apps/wasm's RunOptions
```

## 10. Testing, measuring, and the gate

### 10.1 The testing policy, plainly

The user's words: "don't overtest / test just barely enough", and during this guide's writing, "again, minimal
testing, let's move forward". For this ticket that means exactly three things:

1. **While building: local, focused tests on the files you changed, and nothing else.** In `apps/qjs`, run the one
   test file you are working on, by hand:

   ```sh
   cd apps/qjs
   node --conditions=ctk-source --stack-size=4000 --test test/bytecode.test.ts
   ```

   Run a corpus program or a handful of test262 files by hand through the CLI when that is what you changed
   (`npm run qjs -- run ../js/corpus/fib.js --engine spec --check ../js/corpus/fib.stdout`). Do not run whole suites
   locally, do not send `test` requests to the gate while iterating, and do not run `TK_CHECKS=1` passes of apps/qjs.
2. **At most one narrowed native checkpoint per milestone, and one at the end.** A milestone is the end of a phase
   (A, B, C, D). The request is (`8be63b2` is the commit this branch started from):

   ```sh
   npm run gate -- checkpoint --base 8be63b2 \
     --suites test/apps/qjs,typecheck/apps/qjs,qjs/corpus,test262/qjs --arch x64
   ```

   The final one, on the pull request's final tree, drops `--arch x64` so that AArch64 runs too, and adds the suites of
   §10.6 if this branch changed shared compiler code.
3. **No extra verification rounds.** A passing checkpoint is not re-run "to be sure"; a failing one is read (`npm run
   gate -- status`, `ledger`, `log`), fixed, checked locally on the failing case, and the next request is the next
   milestone's or the final one. No `pr` event (the coordinator's), no `--engines interp,rv32emu` (native only unless
   the user asks), no timing requests (§10.5).

The gate's planner would otherwise choose more: the first checkpoint after adding a workspace takes every type-check
(§10.4's plan shows 23 demands). `--suites` keeps it to what this work reaches.

### 10.2 References: what "correct" means

- **node** is the reference for apps/js's corpus: every program has node's output beside it (`apps/js/corpus/*.stdout`,
  56 programs).
- **QuickJS interpreted** (on ctk-c, the `interp` engine) is the reference for the specialized engine (`spec`): the
  same QuickJS, the same runtime, the same bytecode, so any difference in output is a specialization bug. This is the
  differential test that matters most, and it is free: every suite runs both engines.
- **test262's own expectations** (a test passes, throws at parse time, or throws a given error at run time) for
  conformance. QuickJS's release lists the 58 test262 failures of its gcc build at its own pinned test262 commit
  (`test262_errors.txt`, commit `5c8206929d81` in its `Makefile:60`); this ticket uses CTK-JS-019's commit
  (`380d42b73e4b`) to compare with apps/js, so those 58 are a guide, not an expectation.
- **The per-copy check** (CTK-045, §5.6) for a wrong specialization's exact pc, when an output differs.

### 10.3 The suites

**`qjs/corpus`** (`apps/qjs/tools/corpus.ts`, *Proposal*): every `apps/js/corpus/*.js` through `interp` (QuickJS on
ctk-c running the file) and, from phase B, `spec` (the program built with stubs), each output compared with
`corpus/<name>.stdout`. Items `<engine>/<program>`, record keys `interp` and `spec`, one record line per item in the
gate's `ctk-records/2` format to `$GATED_RESULTS`, `--list-items` to list them, `$GATED_ITEMS` to run a subset (the
gate's job contract: user guide §3.1). A program QuickJS itself does not run as node does is a known gap, listed in the
runner with its reason.

**`test262/qjs`** (`apps/qjs/tools/test262.ts`, *Proposal*): CTK-JS-019's runner (branch `ctk-js-019/front-end`,
`apps/js/tools/test262.ts`) fits in its data and its rules, not in its engines: it imports apps/js's interpreter and
compiler. So apps/qjs gets its own runner with the same parts:

- the same pin (`TEST262_COMMIT = 380d42b73e4b…`, the same `TEST262_SHA256` content digest, the same directory
  `test262-380d42b73e4b` under `$CTK_THIRD_PARTY`) and the same fetch (a shallow, sparse git fetch of `harness/`,
  `test/language/` and `LICENSE`, checked by the digest); copy `fetchTest262` and `contentDigest`, or import them once
  CTK-JS-019 is on main;
- the same selection (`test/language/**` less the `module` and `async` flagged tests and the `_FIXTURE` files), so
  the numbers compare with apps/js's (CTK-JS-019's baseline: ign passes 9,688 of 18,229). QuickJS supports modules and
  async tests; widening the selection is a later, separate number;
- the same pass rule: a parse-phase negative test must fail to compile (`qjs-main --compile`, which compiles without
  running), a runtime negative must end with an uncaught error of the named type, every other test must end without an
  uncaught exception; `onlyStrict` tests get `"use strict";` first, `raw` tests run without the harness;
- `interp` runs every selected test, one process per test (QuickJS on ctk-c starts in about 2 ms, §1.4); `spec` runs
  a sample (every *N*-th test by path) in batches, one program per batch, each test a function the batch's `main`
  calls in a fresh runtime, so the expensive build happens once per batch.

*Built (build diary steps 3 and 5):* `qjs/corpus`'s `spec` item passes when its output equals `interp`'s on the same
program (QuickJS interpreted is spec's reference, §10.2), not node's, so that the 19 programs whose output is QuickJS's
own (`console.log` formatting, error messages) still test the specializer; `interp` is compared with node's. test262's
runner has a `node` column (`tools/node-script.ts`, `vm.Script`), a reference for the baseline and never a gate item.

### 10.4 The gate setup

The setup is written now, before any code, so that every request the build agent sends selects exactly this work's
suites. It is the ticket's script `gate/45-qjs.ts`, linked into a worktree as `.gate.d/45-qjs.local.ts`:

```sh
npm run gate -- link ttmp/2026/12/11/CTK-JS-020--a-javascript-compiler-from-quickjs-its-interpreter-specialized-on-a-program-s-bytecode-the-first-futamura-projection-quickjs-on-ctk-c-and-its-test262-baseline/gate
npm run gate -- unlink       # before the pull request (§10.7)
```

What it declares:

| name | kind | what | joined to |
|---|---|---|---|
| `qjs-quickjs` | fetch | QuickJS 2026-06-04 extracted with `apps/qjs/quickjs/ctk-qjs.patch` (`apps/qjs/tools/fetch.ts`); its `dir` is the patched extraction's name, its pin the archive's sha256 | (data) |
| `qjs-test262` | fetch | test262 at CTK-JS-019's commit (`apps/qjs/tools/test262.ts fetch`); pin from `apps/qjs/tools/test262-pin.ts` | (data) |
| `test/apps/qjs` | suite | the workspace's tests, one item per file, checks off only; x64 | (the event table's own `test/*` rows) |
| `typecheck/apps/qjs` | suite | `npm run check` | (the event table's own `typecheck/*` rows) |
| `qjs/corpus` | suite | §10.3; x64 and arm64; keys `interp` (and `spec` from phase B) | `test`, `checkpoint`, `when: 'reached'` |
| `test262/qjs` | suite | §10.3; x64 and arm64; keys `interp` (and `spec` from phase D) | `checkpoint`, `when: 'reached'` |

Its core, abridged (the file in the ticket is the reference):

```ts
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE, TEST_RUNNER, WASI_LIBC } from '#gate/lib.ts';

const WS = 'apps/qjs';
const EXPECT = { tests: { 'checks-off': at(1) }, corpus: { interp: at(1) }, test262: { interp: at(1) } };

const corpus: Suite = {
  name: 'qjs/corpus', engine: 'native', cwd: WS,
  argv: [...NODE, 'tools/corpus.ts', '--jobs', '{jobs}', '--work', '{work}'],
  list: [...NODE, 'tools/corpus.ts', '--list-items'],
  report: 'records', arch: ['x64', 'arm64'], jobs: 2, upTo: 8, minutes: 4, timeout: 30, workspaces: [WS],
  inputs: { own: OWN, paths: ['apps/js/corpus/*.js', 'apps/js/corpus/*.stdout'], tools: NATIVE_TOOLS },
  data: [WASI_LIBC], fetch: ['qjs-quickjs'], failuresAllowed: '…', expect: EXPECT.corpus, tiers: ALL, …
};
// test262/qjs: the same shape, tools/test262.ts, jobs 4, upTo 12, minutes 15, timeout 90, fetch qjs-quickjs, qjs-test262

export default async (g: GateConfig) => {
  if (!existsSync(join(g.root, WS, 'package.json'))) return;    // the gate refuses a suite of a missing workspace
  g.fetch({ name: 'qjs-quickjs', … });  g.fetch({ name: 'qjs-test262', … });  g.dataPins(() => ({ … }));
  g.suite({ name: `test/${WS}`, … });  g.suite({ name: `typecheck/${WS}`, … });  g.suite(corpus);  g.suite(test262);
  g.join('test', { suites: ['qjs/corpus'], when: 'reached', strength: 'required', why: '… (CTK-JS-020)' });
  g.join('checkpoint', { suites: ['qjs/corpus', 'test262/qjs'], when: 'reached', strength: 'required', why: '…' });
};
```

Why it is shaped this way:

- **It declares nothing until `apps/qjs/package.json` exists.** The gate checks after loading that every suite's
  workspace is a workspace (config-api §9). Phase A's first step creates the workspace; from then on the suites exist.
- **`test262/qjs` joins `checkpoint` only.** At `test` it would make every iteration a 15-minute request. `qjs/corpus`
  is the end-to-end check at `test`, for any other branch whose change reaches apps/qjs (mid, the backends, ctk-c).
- **`test/apps/qjs` runs checks off only.** Its one expensive file builds QuickJS; a `TK_CHECKS` pass doubles that for
  coverage the toolkit's and mid's own suites already have.
- **Expectations start at 1.** Each phase raises them to its measured counts (§11), and adds the `spec` key when that
  engine first reports: a key with no record fails a suite.
- **An own test262 fetch with CTK-JS-019's pin.** CTK-JS-019's `js-test262` fetch is not on main. Both fetch the same
  directory; when CTK-JS-019 lands, switch `fetch` to `js-test262` and delete the duplicate.

**Real output** (the guide's diary step 2; full text in `various/02-gate-config-and-plan.txt`). Linked, before the
workspace exists, `config` loads the script and it declares nothing:

```text
  45-qjs.local.ts -> ttmp/2026/12/11/CTK-JS-020--…/gate/45-qjs.ts (this worktree's own): pins, settings
  128 suites, …
```

With `apps/qjs/package.json` present (a placeholder with the dependencies of §9, as phase A creates it; removed
afterwards):

```text
$ npm run -s gate -- config
  45-qjs.local.ts -> ttmp/2026/12/11/CTK-JS-020--…/gate/45-qjs.ts (this worktree's own): 2 fetchs, 4 suites, 2 joins
  132 suites, 1 campaigns, 1 timing families, 2 proposals; hosts laptop, uu, bling; events test, checkpoint, pr,
  integrate, timing, sweep, campaign (4 rows joined: checkpoint stress/js-gc by 37-suites-js-gc.ts; checkpoint
  bench-js-programs by 45-bench-js-programs.ts; test qjs/corpus by 45-qjs.local.ts; checkpoint qjs/corpus,test262/qjs
  by 45-qjs.local.ts)
```

```text
$ npm run -s gate -- plan checkpoint --base origin/main          (origin/main was 08bafb2)
plan checkpoint on tree a96934da18ea against origin/main: everything in test, the tests of the workspaces it reaches, …
  changed: apps/qjs
  the workspace list: apps/qjs/package.json added
  request 1: checkpoint worktree: 23 demands, 23 items, about 147 core-minutes; expected about 15 min on idle hosts (configured times)
    why: the tests of the workspaces that depend on it: minutes, and otherwise `pr` is the first to see a dependent's unit test break
    required    test/tools/gate                         x64        1 item    1.0 min on 2  752b39b858249e1e?
    why: the type-check of every workspace the change reaches
    required    typecheck/packages/toolkit              x64        1 item       12 s on 1  e893658987735629?
    …           (typecheck/ of all 16 workspaces: the workspace list changed, and every type-check reads it)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/qjs                           x64        1 item    3.0 min on 2  d0544b20e7557209?
    why: the type-check of every workspace the change reaches
    required    typecheck/apps/qjs                      x64        1 item       12 s on 1  ee76487984512041?
    why: the corpus and test262's baseline through QuickJS on ctk-c (CTK-JS-020) (g.join in 45-qjs.local.ts)
    required    qjs/corpus                              x64        1 item    4.0 min on 2  cddc033beea2de96?
    required    qjs/corpus                              arm64      1 item    4.0 min on 2  22b3446b317264bb?
    required    test262/qjs                             x64        1 item   15.0 min on 4  d1e2547c16921a3b?
    required    test262/qjs                             arm64      1 item   15.0 min on 4  e8b1075d19700ba2?
```

```text
$ npm run -s gate -- plan checkpoint --base 8be63b2 --suites test/apps/qjs,typecheck/apps/qjs,qjs/corpus,test262/qjs --arch x64
  request 1: checkpoint worktree: 4 demands, 4 items, about 74 core-minutes; expected about 15 min on idle hosts (configured times)
    required    test/apps/qjs                           x64        1 item    3.0 min on 2  d0544b20e7557209?
    required    typecheck/apps/qjs                      x64        1 item       12 s on 1  ee76487984512041?
    required    qjs/corpus                              x64        1 item    4.0 min on 2  cddc033beea2de96?
    required    test262/qjs                             x64        1 item   15.0 min on 4  d1e2547c16921a3b?
  --arch x64 leaves out qjs/corpus @arm64, test262/qjs @arm64
```

"1 item" is because the runners' `--list-items` do not exist yet; with them, each suite lists its programs or tests.
The fingerprints end in `?` because the fetches' pins come from files phase A writes.

### 10.5 Measuring

- **Instruction counts, with callgrind**, are this ticket's speed measure. They do not depend on the machine's load, so
  they may be taken on the laptop: `valgrind --tool=callgrind --callgrind-out-file=F apps/wasm/out/wasi/ctkc-wasi --dir
  . prog.so prog`, minus the count of an empty program (3.0 M for QuickJS on ctk-c, §1.4). The kernels: the `sum` loop
  (`scripts/01-qjs-native-baseline.sh` has it), `fib(25)`, and two corpus programs; columns `interp`, `spec`, and
  apps/js compiled whole (`npm run js -- run corpus/<name>.listing --whole --engine native` under callgrind).
- **Code size**: bytes of the shared object's text and mid values per stub (the build's report).
- **Compile time**: milliseconds of `specializeMid` and `optimizeMid` per program, and nodes per stub (R9).
- **Coverage**: functions with a stub, functions bound at run time, test262 tests passing through `spec`.
- **No timings** in this ticket: timing against node is CTK-JS-008's benchmark set. If the user asks for a time, it is
  a `timing` request through `tools/bench/uu.sh`, never a run on the laptop.

### 10.6 When the real-world suites become required

AGENTS.md: a change that reaches `packages/mid`, the backends or another app's lowering must keep the real-world
programs correct ("we don't need the realworld tests for js relevant work, except if we modify the mid IR or
lowering", the user, 2026-12-09). For this ticket:

- **apps/qjs only** (phases A to D as designed): the narrowed checkpoint of §10.1 is the whole verdict.
- **This branch changes shared compiler code**: the R0 inlining step added to ctk-c's `compileProgram`, a mid fold for
  R8, a ctk-c builtin, or CTK-045's branch merged into this one before it is on main. Then the final checkpoint must
  include what the change reaches: `npm run gate -- plan checkpoint --base 8be63b2` lists it (the
  `realworld/*/native` suites, `spec/native`, `bench`, the `test/` and `typecheck/` suites of the reached workspaces);
  send `--suites` with all of those. Still native only.
- **CTK-045 merged to main first, then merged into this branch**: keep `--base` at a main commit that contains it, so
  its changes are not counted as this branch's.

### 10.7 Before the pull request

1. Move what main needs out of the ticket: apps/qjs into `.gate.d/10-suites-packages.ts`'s `TESTS` (which gives it
   `test/apps/qjs` and `typecheck/apps/qjs`, and adds it to `check/ticket-references`'s workspaces), and the fetches,
   `qjs/corpus`, `test262/qjs` and the joins as a regular file, `.gate.d/47-qjs.ts`. `GATE_READS` in `.gate.d/lib.ts`
   gains `apps/qjs/quickjs/manifest.json`, `apps/qjs/quickjs/*.patch` and `apps/qjs/tools/test262-pin.ts` (the
   configuration reads them).
2. `npm run gate -- unlink`; `npm run gate -- config` shows no `.local` file.
3. The final narrowed checkpoint (§10.1, both architectures, plus §10.6's suites if they apply), on exactly the final
   tree; record the request id, tree and verdict line in the diary.
4. A green GitHub Actions run on the pull request's head, beside the gate verdict.

## 11. Phases and the implementation plan

The phases follow the rule of AGENTS.md: the end result is gated, not each step. Commit at each working step, keep the
diary (`log/03-build-diary.md`, the diary skill's format), and send one narrowed checkpoint per phase at most.

```mermaid
flowchart LR
  A["A: groundwork<br/>apps/qjs, patch (empty annotations),<br/>bytecode at build time, interp engine,<br/>test262 + corpus baselines"] --> B["B: integer and control-flow subset<br/>specialized (needs CTK-045 + R0, R5, R11)"]
  B --> C["C: callee folding,<br/>one proven case (needs R8)"]
  C --> D["D: wider opcodes,<br/>test262 through spec"]
  A -. design only .-> S["heap snapshot (§8.3)"]
```

### 11.1 Phase A: groundwork, without the pass

**Goal.** QuickJS on ctk-c as an engine of apps/qjs, the build pipeline up to embedded bytecode, the bytecode decoder,
and two baselines: apps/js's corpus and test262 through QuickJS interpreted.

**Steps and files.**

1. Create the workspace: `apps/qjs/package.json` (as in §9.1; the placeholder used for §10.4's plan is in
   `various/02-gate-config-and-plan.txt`'s preamble), `tsconfig.json` (copy apps/c's, `customConditions:
   ["ctk-source"]`), `README.md`; `npm install` at the root (it updates `package-lock.json`); link the gate script.
2. `apps/qjs/quickjs/manifest.json` and `ctk-qjs.patch`: in phase A the patch only adds `#include "ctk-qjs.h"` and the
   empty annotation macros, so the build is QuickJS as today. `tools/fetch.ts` extracts and patches it.
3. `apps/qjs/c/qjs-main.c`: `main` with three modes: run a file (as `qjs` does), run the embedded `qjs_program`
   bytecode, and `--compile IN OUT` (`JS_Eval` with `JS_EVAL_FLAG_COMPILE_ONLY`, `JS_WriteObject`); `--dump-images IN`
   (read in a fresh runtime with the program's own initialization, walk the functions, print bytes and headers).
4. `src/bytecode.ts`: the opcode table parsed from `quickjs-opcode.h`; decode, disassemble; leaders; the depth and catch
   walk; the check `max depth == stack_size` for every dumped function.
5. `src/build.ts`, `src/run.ts`, `src/cli.ts`: `buildQuickJS` (cached), `run`, `build` without stubs.
6. `tools/corpus.ts`, `tools/test262.ts`, `tools/test262-pin.ts` with the `interp` engine.
7. Raise `EXPECT` in the gate script to the measured counts; write the baselines in the diary: corpus passed of 56,
   test262 passed of the selection, next to apps/js's 9,688 of 18,229.

**Pseudocode of the decoder's walk** (a replica of `compute_stack_size`, `quickjs.c:35636–35835`):

```ts
function walk(code: Uint8Array, stackSize: number): { depth: Int16Array; catchPos: Int32Array } {
  const depth = new Int16Array(code.length).fill(-1), catchPos = new Int32Array(code.length).fill(-2);
  const work: number[] = [];
  const reach = (pc: number, d: number, c: number) => {
    if (depth[pc] >= 0) { if (depth[pc] !== d || catchPos[pc] !== c) throw new Error(`inconsistent at ${pc}`); return; }
    depth[pc] = d; catchPos[pc] = c; work.push(pc);
  };
  reach(0, 0, -1);
  while (work.length) {
    const pc = work.pop()!, op = OPS[code[pc]], d = depth[pc];
    let c = catchPos[pc];
    const d2 = d - pops(op, code, pc) + op.nPush;          // npop formats read the count from the operand
    // jumps, returns, catch (c = pc), for_of_start, nip_catch, drop/nip/iterator_close closing a catch level:
    // exactly the cases of compute_stack_size, then:
    for (const next of successors(op, code, pc)) reach(next.pc, next.depth ?? d2, next.catchPos ?? c);
  }
  if (Math.max(...depth) > stackSize) throw new Error('deeper than stack_size');
  return { depth, catchPos };
}
```

**Acceptance.** `npm run qjs -- run ../js/corpus/fib.js --check ../js/corpus/fib.stdout` passes; the walk agrees with
`stack_size` on every function of the corpus and of the test262 selection; the corpus and test262 baselines are
recorded.

**Gate.** One narrowed checkpoint, x64 (§10.1).

### 11.2 Phase B: the integer and control-flow subset, specialized

**Needs.** CTK-045's pass (R1 to R4), and answers for R0, R5, R11 (§5.7). Start phase B by building one stub for
`sum` by hand and reading `specializeMid`'s report; it says which of those is missing.

**Steps and files.**

1. The patch (§6.2 to §6.5): `js_call_bytecode` with `img`, the image path of the prologue, the annotations,
   `code_base` and `op_pc`, the catch table path, the `ctk_code` field and its check; `ctk_bind` called from
   `JS_ReadFunctionTag` and `js_create_function` (§7.1).
2. `src/images.ts`: images, catch tables and stubs as C; `ctk_images[]` sorted by hash.
3. The subset (`bytecode.ts`, `supported(fn)`): `func_kind` normal, `var_ref_count` 0, and only these opcodes: the
   pushes of constants (`push_i32`, `push_0`…`push_7`, `push_i8`, `push_i16`, `undefined`, `null`, `push_true`,
   `push_false`), locals and arguments (`get_loc*`, `put_loc*`, `set_loc*`, `get_loc_check`, `put_loc_check`,
   `set_loc_uninitialized`, `get_arg*`, `put_arg*`), `drop`, `dup`, `swap`, `nop`, arithmetic and comparison (`add`,
   `sub`, `mul`, `neg`, `inc`, `dec`, `post_inc`, `post_dec`, `lt`, `lte`, `gt`, `gte`, `eq`, `neq`, `strict_eq`,
   `strict_neq`, `and`, `or`, `xor`, `shl`, `sar`, `shr`, `not`, `lnot`), branches (`goto*`, `if_true*`,
   `if_false*`), `return`, `return_undef`, calls (`call*`, through `JS_CallInternal`), and `get_var` for globals (a
   runtime path). Anything else: no stub, with the opcode named in the report.

   *Built:* the subset also has the other constant pushes (`push_const`, `push_const8`, `push_atom_value`,
   `push_empty_string`, `push_minus1`), `div`, `mod`, `plus`, `inc_loc`, `dec_loc`, `add_loc`, `nip`, `dup1`, `dup2`,
   `set_loc_check`, `put_loc_check_init`, and the property reads `get_field`, `get_field2`, `get_length` with
   `call_method` (runtime calls with the stack below them materialized, as `call`). Once the corpus was correct with
   that, 50 more opcodes joined it, all of them runtime calls the pass already handles: tail calls, constructors,
   closure variables and closures over them, property and element writes, `object`, `array_from`, `define_field`,
   `typeof`, `instanceof`, `in`, `delete`, `pow`, `throw` (no handler in the function). `src/images.ts`'s `SUBSET`.
   Outside: functions whose locals a closure captures, `catch`, iteration, classes, `arguments`, rest, spread.
4. `spec` engine in `tools/corpus.ts`; the `spec` key in the gate script's corpus expectation.
5. Measurements (§10.5): instructions for `sum`, `fib`, two corpus programs; code size; compile time; nodes per stub;
   regions materialized per call (R9).

**Acceptance.** Every corpus program that passes on `interp` passes on `spec` with the same output; the report shows
which functions were specialized; `sum(1000000)` needs far fewer instructions on `spec` than the 498 M of `interp`
(the number is recorded, not gated).

**Gate.** One narrowed checkpoint, x64.

### 11.3 Phase C: callee folding, one proven case

**Needs.** R8 (a constant-index `call_indirect` becomes a `call`).

**Steps.** Slot origins in `bytecode.ts` (which instruction pushed each slot, per pc); the proof of §8.1 for script
`const` bindings initialized by `fclosure`; `callee_tab` in the images; the `OP_call` path of §8.1 in the patch; a test
program in `apps/qjs/test/` (a `const` arrow function called in a loop) and its instruction count with and without the
table.

**Acceptance.** The test program's calls are direct `call`s in its mid (`npm run qjs -- mid`), the corpus still passes
on `spec`, and the count drops by the cost of the dispatch through `JS_CallInternal`.

**Gate.** One narrowed checkpoint, x64, or none if phase D follows at once (then D's covers it).

### 11.4 Phase D: wider coverage, measured by test262

**Steps.** Widen the subset in the order test262 shows the most functions refused: captured variables (private
regions per uncaptured local, §6.2), `try`/`catch` (the catch table, already there), property access and objects
(`get_field`, `put_field`, `get_array_el`, `object`, `define_field`: runtime calls with the stack materialized), closures
(`fclosure`, `get_var_ref`, `put_var_ref`), strings. `spec` in `tools/test262.ts` (a sample, batched); its key in the
gate script.

**Acceptance.** On the sample, `spec` passes every test `interp` passes; the fraction of functions with stubs and the
pass count through `spec` are recorded as the phase's coverage number.

**Gate.** The final narrowed checkpoint, x64 and arm64 (§10.1, §10.7).

### 11.5 The heap snapshot: design only

Write §8.3 out as a design document of its own when the phases above are done: the `ctk_snapshot()` marker, the dump
of memory and globals from the native host or mid's interpreter, the rebuild, what `spec.const` may cover, and the
measurements that would justify it (calls folded by proof, property reads of frozen objects folded).

## 12. Risks, open questions and decisions

### 12.1 Risks

| risk | why it is a risk | what limits it |
|---|---|---|
| compile time | the pass's work grows with `JS_CallInternal`'s blocks per handler times the function's instructions; QuickJS's build already takes 16 s in ctk-c | `maxCopies` per call; one QuickJS build per tree, cached; batches; CTK-JS-016's linear compile time in the backends |
| code size | every bytecode instruction becomes a copy of its handler's specialized body | slow paths are calls; `COLD` on them; the report's bytes per stub |
| exceptions | the unwinder searches the stack at run time | the catch table (§6.5), from the compiler's own walk |
| generators and async | their frames are re-entered at any `yield` | left to the interpreter (§2.7) |
| escaping `sp` | `js_add_slow(ctx, sp)`, `call_argv`, `set_value(&var_buf[i])`, `sf->var_buf` | R0, R5, R6: materialize at calls, inline helpers first |
| reference counting | `JS_DupValue`/`JS_FreeValue` test unknown tags | stays; facts with known tags fold it |
| atoms | the bytecode's bytes depend on the reading runtime (§2.8) | binding by content: a mismatch is interpreted, never wrong |
| NaN-boxed tags | a tag is half an `i64`; CTK-045's spike has range facts on words, not bits | R7; correctness does not depend on it |
| CTK-045's schedule | the pass is being written | phase A needs none of it; R0/R5/R11 raised early |

### 12.2 Decisions taken in this guide

Each is a recommendation the build agent may revisit with a reason in the diary.

1. **Bind by content (§7.1).** *Alternatives:* bind by position in the serialized file (breaks for nested and run-time
   functions); rely on `JS_READ_OBJ_ROM_DATA` (works only when every atom keeps its serialized number, §2.8).
   *Why:* always correct, covers run-time compiles of known strings, one hook.
2. **The image as static data, the stub as the call site (§6.1).** *Alternative:* keep `pc` as an offset from a dynamic
   base and ask the pass to fold loads at "dynamic base + constant offset". *Why:* CTK-045 folds constant addresses in
   the module's data (R3) and specializes calls with a constant argument (R2); the image fits both without a new
   abstract value kind.
3. **`js_call_bytecode(…, img)` with `JS_CallInternal` as a wrapper (§6.2).** *Alternative:* a second copy of the
   interpreter for specialization. *Why:* one body, one source of semantics; `img == NULL` is the interpreter as it was.
4. **A catch table instead of the stack search (§6.5).** *Alternative:* facts that a slot is not a catch marker.
   *Why:* the table is the compiler's own information; it folds without new fact kinds.
5. **Copy the arguments in the image path (§6.2).** *Alternative:* leave `arg_buf` as the caller's memory.
   *Why:* private arguments become SSA values; the cost is a duplicate and a free per argument.
6. **Keep NaN-boxing.** *Alternative:* patch `quickjs.h` to the two-word struct on wasm32, whose tag is a word of its
   own. *Why:* ctk-c passes a struct argument by value as a copy in the caller's frame, by address, and returns a
   struct through an sret pointer (`apps/c/src/lower/expr.ts:517–533`), which would put every runtime call's
   arguments in memory; an `i64` is a scalar. Tag facts become `bits` facts (R7).
7. **A new app, apps/qjs (§9).** *Alternatives:* inside apps/c (a C compiler is not a JS engine), inside apps/js (a
   different engine with a different runtime). *Why:* its own CLI, tests and gate suites, depending on ctk-c and mid
   as packages.
8. **Phase B's subset excludes captured variables and generators.** *Why:* both need memory that the closure or the
   resumed call can reach; the subset is chosen so that the first stubs need only R0 to R5 and R11.
9. **test262 with CTK-JS-019's pin and selection, its own runner (§10.3).** *Why:* comparable numbers; 019's runner
   imports apps/js's engines.
10. **Testing: checks off, test262 at checkpoint only, conditional declaration (§10.4).** *Why:* the user's testing
    rule; the gate's workspace check.

### 12.3 Open questions

- How CTK-045 answers R0, R5, R6 and R11; in particular whether the helpers are inlined by a step before
  `specializeMid` (in ctk-c, then this ticket touches shared code: §10.6) or by the pass itself.
- Whether keys of the prologue loops (R11) and the program counter can share one marker kind, or whether the prologue
  needs a different fix.
- Whether `JS_CallInternal`'s size makes `maxCopies` (20,000 nodes per call by default) too small for realistic
  functions; phase B's report answers it.
- Whether the runtime's atom allocation is deterministic enough across the build's dump run and the program's run that
  most functions bind (phase B's `--stats` answers it); if not, the snapshot (§8.3) is the fix.
- Whether apps/qjs's corpus suite should also run on Wasm (node's WebAssembly), as a second backend; native first.

## 13. File index

| path | what |
|---|---|
| `apps/c/realworld/quickjs/manifest.json` | QuickJS's pin, sources, workarounds |
| `apps/c/realworld/quickjs/quickjs-wasm32.c`, `quickjs-libc-wasi.c`, `repl-none.c` | QuickJS's wasm32 configuration for ctk-c |
| `apps/c/realworld/{manifest,fetch,build,run,realworld}.ts` | the real-world harness: manifests, fetching, building, running |
| `apps/c/src/index.ts` | ctk-c's `compileProgram` |
| `apps/c/src/sema/builtins.ts`, `apps/c/src/lower/builtins.ts` | builtins: typing and lowering |
| `apps/wasm/src/run/native.ts`, `apps/wasm/src/native/build.ts` | native code and the WASI host |
| `packages/mid/src/ir.ts`, `facts.ts`, `ssa.ts`, `serial.ts` | mid |
| `packages/mid/src/opt/pipeline.ts`, `inline.ts`, `simplify.ts` | the optimizer |
| `packages/toolkit/docs/guide.md` | the toolkit's manual (side tables at line 1292) |
| `ttmp/2026/12/11/CTK-045--…/design-doc/01-specializing-an-interpreter-in-mid.md` (branch `ctk-045/specialize`) | the pass's design |
| `apps/js/tools/test262.ts`, `test262-pin.ts`, `.gate.d/46-js-front-end.ts` (branch `ctk-js-019/front-end`) | CTK-JS-019's test262 runner and gate setup |
| `apps/js/corpus/*.js`, `*.stdout` | the corpus and node's outputs |
| `.gate.d/90-events.ts`, `.gate.d/36-suites-realworld.ts`, `.gate.d/lib.ts` | the gate's events, real-world suites, shared names |
| `tools/gate/docs/user-guide.md` (ch. 1, 8), `tools/gate/docs/config-api.md` (§1.1, §6) | the gate's guide and configuration API |
| this ticket: `gate/45-qjs.ts` | the gate setup (§10.4) |
| this ticket: `various/01-sum-bytecode-dump.txt`, `various/02-gate-config-and-plan.txt` | the bytecode dump of §2.4.2, the gate output of §10.4 |
| this ticket: `scripts/01-qjs-native-baseline.sh`, `scripts/02-qjs-bytecode-dump.sh` | §1.4's measurements, §2.4.2's dump |
| this ticket: `sources/01-specialize-explainer.html` | the coordinator's explainer for the user |
| `…/_third_party/quickjs-2026-06-04/quickjs-2026-06-04/` | the QuickJS source tree (§2.9 lists its lines) |
