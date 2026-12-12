---
Title: 'Implementation report: QuickJS specialized on a program''s bytecode'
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
    - Path: repo://packages/mid/src/spec/specialize.ts
      Note: the specializer, with the changes QuickJS needed, chapter 5
    - Path: repo://apps/c/test/specialize/boxed.c
      Note: the toy interpreter that stands for QuickJS in the specializer's tests, chapter 5
    - Path: repo://apps/qjs/quickjs/ctk-qjs.patch
      Note: the image path in QuickJS's interpreter, chapter 4
    - Path: repo://apps/qjs/src/images.ts
      Note: the subset, images and stubs, chapter 4
    - Path: repo://apps/qjs/src/build.ts
      Note: buildProgram, chapter 4.5
    - Path: repo://apps/qjs/tools/corpus.ts
      Note: the interp and spec engines on apps/js's corpus, chapter 6
    - Path: repo://.gate.d/47-qjs.ts
      Note: the suites the integration run picks up, chapter 8
ExternalSources: []
Summary: ''
LastUpdated: 2026-12-12T01:00:00-05:00
WhatFor: 'What CTK-JS-020 built and measured: QuickJS on ctk-c, and JavaScript functions compiled by specializing its interpreter'
WhenToUse: 'Before changing apps/qjs or specializeMid, or deciding what to do next with the Futamura route'
---

# Implementation report: QuickJS specialized on a program's bytecode

## 1. Summary

The question of this ticket: can a JavaScript compiler be obtained from an existing interpreter, by specializing the
interpreter on each function's bytecode, and how good is the code?

**It works.** QuickJS 2026-06-04, compiled by ctk-c, runs natively. A program built by `apps/qjs` is QuickJS plus
compiled code for 420 of the 532 functions in apps/js's corpus; every other function is interpreted by the
same binary. All 55 corpus programs that QuickJS can compile print the same with their functions specialized as
interpreted.

**How fast.** On seven small programs the specialized code executes between 1.2 and 3.4 times fewer machine instructions
than interpreted QuickJS: 2.5 to 3.4 times fewer on integer loops, 1.7 on recursive calls, 1.2 to 1.4 on objects and
strings. apps/js's own compiler, which removes type checks with a profile, needs 3 to 41 times fewer instructions than
the specialized code. So the projection removes the interpreter's dispatch, but not the cost of QuickJS's values.

**Conformance.** Interpreted, QuickJS on ctk-c passes 17,994 of the 18,229 selected test262 language tests. Its 235
failures all fail on a gcc build of the same sources too, so ctk-c adds none. apps/js's interpreter passed 9,688 of the
same selection (CTK-JS-019).

**What was not done.** Exception handlers, iteration, and functions whose locals a closure captures stay interpreted.
test262 was not run on specialized code. Nothing was timed: the speed results are instruction counts. Phases C (calls to
known functions) and D (the remaining opcodes) are open.

## 2. Background: the idea

An interpreter is a program with two inputs: the bytecode and the data the bytecode works on. If the bytecode is known
when the interpreter is compiled, everything that depends only on it can be computed then: which opcode comes next, what
its operands are, how deep the operand stack is. What is left is the work on the data. That remainder is a compiled
version of the bytecode program. This is the *first Futamura projection*: specializing an interpreter on a program
compiles the program.

Three pieces make it concrete here:

- **QuickJS** compiles JavaScript source to bytecode for a stack machine and runs it in one C function,
  `JS_CallInternal`: a loop around a `switch` with a case per opcode.
- **ctk-c** compiles C to *mid*, the toolkit's SSA intermediate representation, and from there to native code.
- **`specializeMid`** (`packages/mid/src/spec/specialize.ts`, CTK-045) is a pass on mid. It finds a call of an annotated
  interpreter with constant bytecode and replaces the call by the specialized code.

The example used throughout:

```js
function sum(n) { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }
```

QuickJS compiles the loop to 13 bytecode instructions. The first four are `get_loc_check 1` (push `i`), `get_arg0` (push
`n`), `lt` (compare), `if_false8` (leave the loop). Interpreted, one turn of the loop costs about 495 machine
instructions. Most of them fetch, decode, dispatch, and move values through memory.

## 3. Phase A: QuickJS on ctk-c

`apps/qjs` is a private workspace. Its parts:

| part | file |
|---|---|
| the QuickJS release, its checksum, the patch, the sources | `quickjs/manifest.json`, `quickjs/ctk-qjs.patch` |
| the program's `main`: run a script, compile to bytecode, run bytecode, dump functions | `c/qjs-main.c`, `c/ctk-qjs-dump.c` |
| building with ctk-c and the native backend, cached by a hash of every input | `src/build.ts` |
| decoding bytecode, with each instruction's stack depth | `src/bytecode.ts` |
| the two suites | `tools/corpus.ts`, `tools/test262.ts` |

**QuickJS compiles the JavaScript.** The compiler is QuickJS's own, run at build time with `--compile`. The bytecode
names properties by *atoms*, numbers given out when a string is first seen, so the file is read back in a fresh runtime
before it is dumped: the dumped bytes are then the ones the program will have when it runs.

**The decoder is checked against QuickJS.** `src/bytecode.ts` repeats QuickJS's own walk over a function that computes
its stack size. Over test262's selection it agreed on all 296,328 functions.

## 4. Phase B: compiled functions

### 4.1 The image

The specializer needs the bytecode, and the few facts the interpreter reads from a function's header, as constants. For
each function to compile, `src/images.ts` writes them as static C data, an *image*, and a *stub*:

```c
static const uint8_t  qjs_code_1[41] = { … };                       /* sum's bytecode */
static const CtkImage qjs_img_1 = { qjs_code_1, 41, hash, args, locals, stack size, … , qjs_stub_1 };
static JSValue qjs_stub_1(ctx, func_obj, this_obj, new_target, argc, argv, flags)
{
    return js_call_bytecode(ctx, func_obj, this_obj, new_target, argc, argv, flags, &qjs_img_1);
}
```

`js_call_bytecode` is QuickJS's interpreter with one more parameter, the image. The stub's call is what `specializeMid`
replaces. After that, the stub *is* the compiled `sum`.

### 4.2 The image path in the interpreter

The patch gives the interpreter a second way through its prologue and its exit, taken when an image is given. With
annotations, it tells the specializer three things:

- **`ctk_assume_constant(img->code, length)`**: these bytes do not change. A load from them is computed at build time.
- **`ctk_assume_private(local_buf, size)`**: this memory (arguments, locals, operand stack) is reached only from here.
  The specializer keeps its contents as values. A push followed by a pop disappears.
- **`ctk_specialize_on(pc)`** at the dispatch: make one copy of the code that follows per value of the program counter.

Four details make the path specializable, each a place where the interpreter's usual code hides a constant: the sizes
come from the image; arguments are always copied, with a constant number of turns; the check for resuming a generator is
skipped; and the frame record gets no pointer into the private memory, which is sound because no function in the subset
does anything that would read one.

### 4.3 Binding at run time

A program starts by reading its bytecode, and every function object is made as usual. `ctk_bind` (`c/ctk-qjs-bind.c`)
then looks the function up by a hash of its bytecode, compares every byte and header field, and on a match stores the
stub in the function. `js_call_bytecode` calls the stub when there is one.

The comparison is the safety argument: compiled code runs only for exactly the bytecode it was compiled from. A function
made at run time by `eval`, or a runtime that numbered its atoms differently, finds no match and is interpreted.

### 4.4 The subset

A function gets a stub when it is an ordinary function, no closure captures one of its locals, and every opcode is one of
the 165 in `SUBSET` (`src/images.ts`). Outside the subset:

- functions whose locals a closure captures: the closure needs the local's address in the frame, and the frame is gone;
- `catch` and `finally`: the handler's position is found by searching the operand stack for a marker;
- `for…of`, `for…in`, destructuring iteration: they leave markers on the stack as well;
- generators, async functions, classes, `arguments`, rest and spread.

### 4.5 Building a program

`buildProgram` (`src/build.ts`) compiles the source to bytecode, dumps it, writes the images and stubs, and compiles all
of QuickJS again with them, with the specializer on. If a later stage of the compiler cannot compile one stub, the
program is built again without that stub. `report.json` says for each function whether it was specialized and, if not,
why.

## 5. What the specializer needed

CTK-045 had built `specializeMid` on two toy interpreters of eight opcodes. QuickJS's interpreter is larger and uses C
idioms the toys did not have. Whatever the pass does not understand it *refuses*: the stub then keeps calling the
interpreter, and the report says why. No specialized program printed a wrong result during this work; every problem was a
refusal or a failed build.

| what QuickJS does | what went wrong | the change |
|---|---|---|
| calls small helpers everywhere | the inliner stops at 4,000 values per caller; the interpreter is larger | no limit for an interpreter |
| keeps its locals and stack in one `alloca` block | each evaluation made a new private region | one region per annotation |
| boxes doubles through a union | a value stored as `f64` was read as `i64` | the same bits are reinterpreted |
| compares stack pointers, `while (sp > stack_buf)` | an address reached a comparison | addresses in one region compare by offset |
| has helpers with locals of their own | each copy entered its own stack frame; where copies joined, the frame handle became a block argument, which the compiler refuses | one frame around the whole specialization |
| frees locals in a loop over an address | after eight turns the copies were joined and the address was lost | states with different addresses are never joined |
| frees a call's arguments by index | the same for a counter | a refused call is tried again with 64 copies |
| lets a runtime function write above the stack's top (`i++`) | the slot's content was unknown | the word at a passed address is read back |

The *boxed toy* (`apps/c/test/specialize/boxed.c`) is a small interpreter with these idioms. Its test runs the toy
specialized and unspecialized, and checks each specialized copy against one turn of the interpreter on boundary and
random values. It reproduces all but the frame problem, which the corpus covers.

## 6. Results

### 6.1 Correctness: the corpus

apps/js's corpus is 56 small programs. The reference for specialized code is QuickJS interpreted, not node, because
QuickJS formats `console.log` output and error messages its own way.

| engine | compared with | programs that agree |
|---|---|---|
| interpreted (`interp`) | node's output | 37 of 56 |
| interpreted, ctk-c build | interpreted, gcc build | 56 of 56 |
| specialized (`spec`) | `interp` | 55 of 55 |

The 56th program, `maps.js`, uses V8's internal `%` syntax, which QuickJS does not parse. The list per program is
`sources/05-corpus-spec.txt`.

### 6.2 Coverage: which functions are compiled

Over the 55 programs, 420 of 532 functions (79 %) were specialized. These counts are per function in the source, not
weighted by how often a function runs. The other 112 are interpreted:

| reason | functions |
|---|---|
| an exception handler (`catch` or `finally`), alone or with other opcodes | 35 |
| other opcodes outside the subset: iteration, methods and classes, spread, rest, `arguments`, regular expressions | 32 |
| more than 20,000 blocks of specialized code | 23 |
| a closure captures one of its locals | 22 |

The limit of 20,000 blocks stops large functions. Twelve of the 23 are a script's top-level code, which usually runs
once. The others can matter: on the `nbody` kernel below, both hot functions hit it.

### 6.3 Speed: instruction counts

Counted with callgrind on x86-64, the whole process, start-up included (2.7 million instructions for QuickJS on an empty
script). `sum` is the example of chapter 2 with n = 1,000,000. The others are apps/js's benchmark kernels at small sizes.
*ours-pgo* is apps/js's native build with a profile from a training run. The six
kernels print node's output on all three engines.

| program | interpreted | specialized | interpreted / specialized | apps/js ours-pgo | specialized / ours-pgo |
|---|---|---|---|---|---|
| `sum` | 497,679,134 | 196,765,466 | 2.5 | not measured | |
| `loop` (int32 arithmetic) | 1,266,847,093 | 375,672,546 | 3.4 | 18,677,225 | 20 |
| `gcd` | 124,040,899 | 47,551,676 | 2.6 | 5,550,632 | 9 |
| `fib` (recursive calls) | 263,502,629 | 150,940,180 | 1.7 | 8,562,025 | 18 |
| `strbuild` (strings) | 142,817,305 | 104,890,641 | 1.4 | 36,733,776 | 3 |
| `props` (objects) | 502,242,633 | 390,751,402 | 1.3 | 9,583,541 | 41 |
| `nbody` (doubles in objects) | 365,071,788 | 317,318,872 | 1.2 | 34,293,855 | 9 |

**Where the rest goes.** One turn of `sum` went from about 495 instructions to about 194. What remains is what the
bytecode itself does not decide:

- **Type tests.** The bytecode says *add*; it does not say *add two integers*. Each operand's tag is tested, each time.
- **Reference counts.** Each overwritten value is passed to `JS_FreeValue`, a call that finds an integer and returns. In
  `loop` these calls are 10 % of all instructions.
- **The runtime.** Property reads, allocation and string operations are the same functions either way. That is why
  `props` and `strbuild` gain little.
- **Refused functions.** In `nbody`, the two hot functions were too large and stayed interpreted (86 % of the
  instructions).

**Against node.** No timing compares specialized QuickJS with node, so this is an estimate from two separate
measurements. On uu, CTK-JS-017 measured node at 2.6, 1.9 and 1.6 times ours-pgo's run time on `loop`, `fib` and `gcd`.
Specialized QuickJS executes 20, 18 and 9 times ours-pgo's instructions there. It is therefore probably several times
slower than node on these three. On `props`, `nbody` and `strbuild`, node was already faster than ours-pgo.

### 6.4 Size and build time

| build | shared object, bytes | over QuickJS alone | functions specialized |
|---|---|---|---|
| QuickJS alone | 1,392,024 | | |
| `sum` | 1,415,280 | 23,256 | 2 |
| `loop` | 1,439,856 | 47,832 | 2 |
| `fib` | 1,435,872 | 43,848 | 3 |
| `gcd` | 1,444,064 | 52,040 | 3 |
| `strbuild` | 1,538,376 | 146,352 | 4 |
| `nbody` | 1,559,160 | 167,136 | 4 of 6 |
| `props` | 1,591,928 | 199,904 | 6 |

That is roughly 12 to 42 KB of machine code per small function, because every copy of an opcode carries its slow paths.

A build compiles all of QuickJS again: on the laptop, 20 to 35 seconds against 25 for QuickJS alone (single runs on a
shared machine, so indicative only). The specializer itself is a small part. apps/js compiled the same kernels in 4 to 6
seconds.

### 6.5 Conformance: the test262 baseline

The selection is CTK-JS-019's: test262 at commit 380d42b73e4b, `test/language` without module tests, async tests and
fixtures.

| engine | pass | of |
|---|---|---|
| QuickJS on ctk-c, interpreted | 17,994 | 18,229 |
| node v24.18.0, each test as a classic script through `vm.Script` | 17,747 | 18,229 |
| apps/js, interpreter (CTK-JS-019's number, not re-run) | 9,688 | 18,229 |
| apps/js, native (CTK-JS-019's number, a sample) | 1,163 | 2,279 |

QuickJS's 235 failures: 84 tests of `import.source` and `import.defer`; 48 of `accessor` fields and `using`; 34 that need
proper tail calls; 27 that need the `$262` host object, which the runner does not provide; 20 decorator tests; and 22
others. node's lower number is partly the runner's doing: `vm.Script` changes how `eval` code declares variables (202 of
295 `eval-code` tests pass, QuickJS passes 294).

All of this is interpreted QuickJS. **Specialized code has not been run on test262.**

## 7. Deviations from the guide

The guide (`design-doc/01`) is corrected at each of these places, marked *Built*.

1. **The program's C is included into QuickJS's own file.** The interpreter is a `static` function there.
2. **The frame record holds null pointers** on the image path, so the specializer need not handle a private address
   stored to memory (the guide's R6).
3. **No catch table.** No function in the subset has a handler, so the exit needs none. It belongs to phase D.
4. **The `spec` reference is `interp`, not node.**
5. **The subset is wider than phase B's**, with 50 opcodes of phase D, because they needed no new mechanism.
6. **The specializer changed on this branch.** The guide expected CTK-045 to do it.
7. **The gate joins are for changes to `apps/qjs` itself.** A specialized corpus run builds QuickJS 55 times.

## 8. Testing and the gate

| what | result |
|---|---|
| r4496, narrowed checkpoint after phase A (x64): `test/apps/qjs`, `typecheck/apps/qjs`, `qjs/corpus`, `test262/qjs` | PASS, 18,288 items |
| the specializer's toys, `apps/c/test/specialize.test.ts`, after the last change of the pass | 4 of 4 |
| the whole corpus on `spec`, once, on the final pass and subset (laptop) | 55 of 55 |

**No gate request ran on phase B.** The user asked for one test run on all open tickets combined. The suites are
registered for it: `apps/qjs`'s tests and type-check in `.gate.d/10-suites-packages.ts`; `qjs/corpus` (interp 37, spec 55)
and `test262/qjs` (interp 17,994) in `.gate.d/47-qjs.ts`. AArch64 has not run any of this yet.

## 9. What is open

**To do before this is relied on:**

1. **test262 on specialized code.** The corpus is 55 small programs; test262 would test the specializer far harder. At
   half a minute per build it needs many tests per program (the guide's §10.3 describes the batches).
2. **AArch64.** Nothing here has run on it. The integration run covers it.

**Next steps for coverage**, by what they unlock in the corpus: exception handlers (35 functions; the guide's catch table,
§6.5); captured locals (22; the local's variable reference must hold its value from the start); the block limit (23;
fewer copies per opcode, or slow paths shared instead of copied).

**Next steps for speed**, not started:

- **Use what is known about types.** After an `add` of two integers, the result's tag is known on that path. Carrying
  such facts across opcodes would remove tests and the `JS_FreeValue` calls on integers.
- **Share the slow paths** out of line. This would reduce code size and the number of blocks together.
- **Call compiled functions directly** (phase C). A call goes through `JS_CallInternal`, the binding check and an argument
  copy today.
- **Compile the stubs alone** and link them to a prebuilt QuickJS. A build would then take seconds.

**Is it worth continuing?** The projection gives a correct compiler for most functions at little cost, and every feature
QuickJS has keeps working. On speed it does not compete with apps/js's compiler, which starts from types. The type
facts above are the experiment that would show how much of that gap this route can close.

## 10. Reproducing the numbers

From the ticket's folder, with the commands of the diary (`log/03-build-diary.md`):

| script | what it produces |
|---|---|
| `scripts/06-test262-runs.sh OUT` | the test262 baseline and the decoder's check (about 25 minutes) |
| `scripts/04-qjs-gcc-reference.sh OUT RECORDS` | the comparison with a gcc build |
| `scripts/08-corpus-runs.sh OUT` | the corpus on both engines (about 30 minutes, one job) |
| `scripts/10-spec-reports.py apps/qjs/out/corpus/spec --reasons` | the coverage tables |
| `scripts/09-apps-js-pgo-callgrind.sh OUT` | the instruction counts and sizes |

One program, from `apps/qjs`:

```sh
npm run qjs -- build prog.js --engine spec          # prints which functions were specialized, and why others were not
npm run qjs -- run prog.js --engine spec --stats    # runs it, and says how many functions were bound
```
