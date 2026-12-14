# Typed: a statically typed language compiled to RV32 on the compiler toolkit

[Run a project](#running-it) · [Language](#the-language) · [Pipeline](#how-the-compiler-works) · [Browser experiments](../workbench/README.md#experiment-with-a-pass) · [Source map](#source-layout)

Typed is a small language with TypeScript's syntax and a static type system: 32-bit integers, single-precision floats,
booleans, records, enums, buffers of 16-bit cells and fixed-size arrays. This package compiles a Typed project to an
**RV32IMF image** (the base integer instructions with multiplication and single-precision floats, under the ilp32f
calling convention) and runs the image on an RV32 emulator. Every stage of the compiler, from the intermediate form to
the machine code, is built on [`@go-go-golems/compiler-toolkit`](../../packages/toolkit): its IRs, builders, passes,
rewrite rules, analyses, dataflow solver, lowering and stage graph.

The compiler is a port of the compiler workbench's Typed compiler. It keeps the workbench's language, intermediate
form, optimization passes and pipelines, backend design and corpus of 51 projects. The largest of these are a chess
search (50 functions) and Candela, a path tracer of 332 functions.

<!-- code: corpus/gcd/main.typed /^function gcd/ 10 -->
`corpus/gcd/main.typed`:

```ts
function gcd(a: i32, b: i32): i32 {
    let x = a;
    let y = b;
    while (y !== 0) {
        const t = x % y;
        x = y;
        y = t;
    }
    return x;
}
```
<!-- /code -->

Compiled with the `O2` pipeline, it becomes twelve instructions. Below is the image as the disassembler reads it:
each word's address, its encoding and its text. (`typed` stands for `npm run --silent typed --` in `apps/typed`.)

<!-- run: corpus/gcd -p O2 --listing -->
```text
$ typed corpus/gcd -p O2 --listing
gcd:
  000000  00050293  addi t0, a0, 0
  000004  00058313  addi t1, a1, 0
  000008  00031663  bne t1, zero, 0x14
  00000c  00028513  addi a0, t0, 0
  000010  01c0006f  jal zero, 0x2c
  000014  00031463  bne t1, zero, 0x1c
  000018  00100073  ebreak
  00001c  0262e533  rem a0, t0, t1
  000020  00030293  addi t0, t1, 0
  000024  00050313  addi t1, a0, 0
  000028  fe1ff06f  jal zero, 0x8
  00002c  00008067  ret
```
<!-- /run -->

`--run` calls the function twice, once in the evaluator (the reference semantics, described below) and once on the
image in the emulator, and prints both results:

<!-- run: corpus/gcd -p O2 --run gcd 48 18 -->
```text
$ typed corpus/gcd -p O2 --run gcd 48 18
evaluator: 6  (20 statements)
image:     6  (24 instructions)
```
<!-- /run -->

The instruction at `0x14` is the division check: `%` traps on a zero divisor, so the code tests `t1` before `rem`.
The test repeats the loop's own test of `y !== 0`. No pass removes it, because in the IR the check is part of the
`rem` operation, and only emission expands it into a branch and an `ebreak`.

## The language

A function declares the types of its parameters and of its result. A local takes its type from its initializer,
unless the declaration gives one. Typed has no implicit conversions: an `i32` becomes an `f32` only through
`f32(n)`, and back through `i32(x)` (which truncates toward zero and saturates), so float literals are written `2.0`,
never `2`. Comparisons use `===` and `!==`, and they produce a `bool`, which is
distinct from `i32`.

| Type | Values and operations |
|---|---|
| `i32` | 32-bit two's complement: `+ - * / %` (wrapping; `/` and `%` trap on zero), `& \| ^ << >> >>>`, comparisons |
| `u32` | the same 32 bits, with unsigned comparisons, `/` and `%`; `>>>` is its shift and `>>` is an error |
| `type Cm = distinct i32` | an integer type that does not mix with `i32` or with other distinct types |
| `bool` | `true`, `false`, `&& \|\| !`, the result of a comparison |
| `f32` | IEEE single precision, rounded to nearest even: `+ - * /`, comparisons, `Math.sqrt`, `abs`, `floor`, `ceil`, `trunc`, `copysign`, `min`, `max`; `Math.bitsOf(x)` and `Math.fromBits(i)` reinterpret the bits |
| `buffer`, `string` | a length word and 16-bit cells: `a.length`, `a.charCodeAt(i)`, `a.setCharCodeAt(i, v)`; every access is bounds-checked |
| `record R { … }` | fields in memory, one word each, passed by reference: `p.x = p.x + 1` |
| `value record V { … }` | a result of several values, returned in registers: `return V(a, b, c)` |
| `enum E { … }` | named `i32` constants, used by `match` |
| `new Int32Array(64)` | a frame array (also `Uint32Array`, `Float32Array`), sized by a constant; indexed accesses are checked |

Records, enums and `match` look like this (`corpus/match-enum/main.typed`):

<!-- code: corpus/match-enum/main.typed /^enum Shape/ 16 -->
`corpus/match-enum/main.typed`:

```ts
enum Shape { Circle, Square = 4, Tri }
record Point { x: i32; y: i32; }
function area(s: Shape, k: i32): i32 {
    let r = 0;
    match (s) {
        Circle: { r = 3 * k * k; }
        Square: { r = k * k; }
        Tri: { r = k * k / 2; }
    }
    return r;
}
function dist(p: Point, q: Point): i32 {
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    return Math.max(dx, 0 - dx) + Math.max(dy, 0 - dy);
}
```
<!-- /code -->

A buffer is the only data the host passes in: a length word followed by 16-bit cells. A loop over a buffer
(`corpus/bounds-lab/main.typed`) looks like this:

<!-- code: corpus/bounds-lab/main.typed /^function total/ 7 -->
`corpus/bounds-lab/main.typed`:

```ts
function total(a: buffer): i32 {
    let s = 0;
    for (let i = 0; i < a.length; i = i + 1) {
        s = s + a.charCodeAt(i);
    }
    return s;
}
```
<!-- /code -->

Frame arrays and value records are what larger programs are made of. `corpus/sha-chacha/main.typed` computes a
SHA-256 block in an `Int32Array(64)` and returns a ChaCha quarter round as a value record:

<!-- code: corpus/sha-chacha/main.typed /^value record Quarter/ 6 -->
`corpus/sha-chacha/main.typed`:

```ts
value record Quarter {
    a: i32;
    b: i32;
    c: i32;
    d: i32;
}
```
<!-- /code -->

A **project** is a directory of `.typed` files and an optional `project.json`. In `project.json`, `sources` orders the
files and `pipeline` names the default pipeline. `inputs` gives the ranges of each function's arguments; the checks
draw their test cases from these ranges. `entries` names the functions the host calls. The files are compiled as one
program, and an error names the file it belongs to. `examples/type-error` is a two-file project whose second file
passes an `i32` where `scale` expects an `f32`:

<!-- code: examples/type-error/mix.typed /^function mix/ 3 -->
`examples/type-error/mix.typed`:

```ts
function mix(a: f32, n: i32): f32 {
    return scale(a, n) + 0.5;
}
```
<!-- /code -->

<!-- run: examples/type-error -->
```text
$ typed examples/type-error
mix.typed:3:22: expected f32, got i32
```
<!-- /run -->

The grammar, in summary:

```
program    = { record | valuerecord | enum | distinct | function }
distinct   = "type" Name "=" "distinct" "i32" ";"
record     = "record" Name "{" { field ";" } "}"          field = name ":" type
valuerecord= "value" "record" Name "{" { field ";" } "}"
enum       = "enum" Name "{" Name [ "=" int ] { "," Name [ "=" int ] } "}"
function   = "function" name "(" [ param { "," param } ] ")" ":" type block
statement  = ("let" | "const") name [ ":" type ] "=" expr ";"  |  lvalue "=" expr ";"  |  expr ";"
           | "if" "(" expr ")" block [ "else" (block | if) ]  |  "while" "(" expr ")" block
           | "for" "(" init ";" expr ";" step ")" block  |  "match" "(" expr ")" "{" { Name ":" block } "}"
           | "return" [ expr ] ";"  |  "break" ";"  |  "continue" ";"
expr       = TypeScript's expressions over the types above: literals, names, calls, fields, indexing,
             unary and binary operators with TypeScript's precedence, Math.*, value-record constructors
```

## How the compiler works

```mermaid
flowchart LR
  src[".typed files<br/>project.json"] --> fe["front end<br/>parse, type check"]
  fe -->|tape: stack code| lift["lifter"]
  lift -->|typed IR, r0| passes["passes<br/>(a pipeline)"]
  passes -->|typed IR| sel["selection<br/>tk.lower"]
  sel -->|rv32 IR| ra["register<br/>allocation"]
  ra --> emit["emission"]
  emit -->|machine instructions| asm["assembly<br/>encoding"]
  asm --> img["RV32 image"]
  img --> emu["emulator"]
  lift -.->|module.run| ev["evaluator"]
  ev -.->|same results?| emu
```

The front end checks the program and writes a *tape*, which is stack code with structured control. The lifter turns
the tape into the **`typed` IR**, a toolkit IR of statements over expression trees in a control-flow graph. This IR is
the form at **r0**, before any optimization. A *pipeline* is a list of passes that rewrite the `typed` IR. Selection
lowers the result to the **`rv32` IR**, whose ops are RV32 instructions over virtual registers. Register allocation
assigns each value a register or a stack slot. Emission writes real instructions, and assembly encodes them into
words. Every `typed` op also carries its meaning as an `eval` function, so the toolkit can run the IR directly; this
**evaluator** is the reference that every image is checked against.

`src/compiler.ts` writes these stages as a toolkit **stage graph**. Each stage is a node that names the stages it
reads. A node is computed when it is first asked for, and it is recomputed only when a stage it depends on changes:

<!-- code: src/compiler.ts /^export function compiler/ 36 -->
`src/compiler.ts`:

```ts
export function compiler<E = undefined>(
  project: Project,
  pipeline: Pipeline = r0,
  opts: OptimizeOptions<E> & { inspect?: boolean } = {},
) {
  const graph = tk
    .graph('typed -> rv32')
    .doc({ summary: 'Optimize a Typed project and compile its functions for RV32.' })
    .node('project', () => project)
    .node('pipeline', () => pipeline)
    .node('r0', ['project'], (p: Project) => compile(p))
    .node('optimizer', ['r0'], m => optimizer(m, opts))
    .node('optimized', ['optimizer', 'pipeline'], (run, p) => run(p))
    .node('rv32', ['optimized'], o => select(o.module))
    .node('machine', ['rv32'], rv => emit(rv, opts.inspect))
    .node('image', ['rv32', 'machine'], image)
    .node('listing', ['image'], img => listing(img));

  graph.stages().get('project').doc({ summary: 'Source files, entries and input ranges for one compilation.' });
  graph.stages().get('pipeline').doc(() => ({
    summary: 'Supply a pipeline. Derive a preset to edit individual occurrences.',
    detail: 'Named pipelines: ' + [...PIPELINES.keys()].join(', '),
    examples: ["O1.derive('trial').use(p => p.steps().get('4:fold').disable())"],
  }));
  graph.stages().get('r0').output('Initial Typed IR').doc({ summary: 'Parse, type-check and lift the project before optimization.' });
  graph.stages().get('optimizer').doc({ summary: 'Keep pass checkpoints for this initial module across pipeline edits.' });
  graph.stages().get('optimized').output('Optimized Typed IR').doc({
    summary: 'Replay the unchanged pass prefix and run the remaining passes on a copy.',
    detail: 'Inspect module, steps, reused and executed together.',
  });
  graph.stages().get('rv32').output('RV32 IR').doc({ summary: 'Select instructions with virtual registers.' });
  graph.stages().get('machine').doc({ summary: 'Allocate registers and emit machine instructions per function.' });
  graph.stages().get('image').output('RV32 image').doc({ summary: 'Assemble emitted functions with their call signatures.' });
  graph.stages().get('listing').output('Disassembly').doc({ summary: 'Disassemble the image into annotated instructions.' });
  return graph;
}
```
<!-- /code -->

Call `graph.stages().filter(s => s.label !== undefined)` to discover the initial and optimized modules, RV32 IR,
image and listing. Each handle provides `help()`, `dependencies`, `assigned` and `runs`. No compilation is needed
to read this information. The browser entry exports `r0`, `O1`, `O2` and the `PIPELINES` map. The compiler takes a toolkit `Pipeline`. Only the command line and Workbench decode user selections.

A graph keeps the checkpoints of its most recent pipeline. Each occurrence has a zero-based slot.
Disabling a step preserves the original ID, so the two occurrences of `fold` can be edited independently.

```ts
import { compiler, projectFrom } from '@go-go-golems/ctk-typed/browser';

const project = projectFrom('example', { 'main.typed': 'function add(x: i32): i32 { return x + 3 * 4; }' });
const graph = compiler(project, O1, { inspect: true });
const original = graph.get('optimized');
// O1 is exported by src/browser.ts. Each preset is sealed.
const variant = O1.derive('without the second fold');
variant.steps().get('4:fold').disable();
const edit = graph.set('pipeline', variant).get('optimized');
// original.executed === 8, edit.reused === 4, edit.executed === 3
const listing = graph.get('listing');
```

Changing `project` invalidates the graph's optimizer. The CLI and one-shot `optimize` request `keep: 0`
to avoid retaining intermediate programs. `inspect: true` asks the emitter for the machine values behind each
word, including both words of a relaxed branch. The compiler keeps those objects local to the worker.

Build the standalone page with `npm run build -w apps/workbench -- --typed` from the repository root.
Open `apps/workbench/dist/workbench-typed.html` and choose **Lab**. In **Constants**, select the second fold,
pin the step, then disable it. In **Strength**, inspect the retained operations in `signed`. In **Register lab**,
compare `mixer` and `accum` in Allocations. **Run** evaluates one deterministic input per function using the Typed
source evaluator. **Output** shows the assembled RV32 image.

The rest of this section follows one function, `smooth` from `corpus/start-here`, through every stage. That project
has two files. `smooth` calls `weight` and `clamp` from the other file, and reads a buffer in a loop:

<!-- code: corpus/start-here/kernels.typed /^function smooth/ 7 -->
`corpus/start-here/kernels.typed`:

```ts
function smooth(samples: buffer, n: i32, gain: i32): i32 {
    let s = 0;
    for (let i = 0; i < n; i = i + 1) {
        s = s + samples.charCodeAt(i) * weight(gain);
    }
    return clamp(s / 16, 0, 4000);
}
```
<!-- /code -->

<!-- code: corpus/start-here/helpers.typed /^function clamp/ 6 -->
`corpus/start-here/helpers.typed`:

```ts
function clamp(v: i32, lo: i32, hi: i32): i32 {
    return Math.max(lo, Math.min(v, hi));
}
function weight(k: i32): i32 {
    return k * 4 + 2 * 8;
}
```
<!-- /code -->

### The front end: a tape

The parser and type checker (`src/frontend/parser.ts`, `tape.ts`) are the workbench's front end, ported to
TypeScript. For each function they write a tape of Wasm-like stack operations. `text.checked_address` is the tape's
bounds-checked access to a buffer cell:

<!-- run: corpus/start-here --tape --fn smooth | lines 1-22 -->
```text
$ typed corpus/start-here --tape --fn smooth   # excerpt: lines 1-22
fn smooth(samples, n, gain) locals samples n gain s i
    0  i32.const 0
    1  local.set 3
    2  i32.const 0
    3  local.set 4
    4  block 64
    5  loop 64
    6  local.get 4
    7  local.get 1
    8  i32.lt_s 
    9  i32.eqz 
   10  br_if 1
   11  local.get 3
   12  local.get 4
   13  local.set 5
   14  text.checked_address 0 5
   15  i32.load16_u 1 4
   16  local.get 2
   17  call 1
   18  i32.mul 
   19  i32.add 
   20  local.set 3
```
<!-- /run -->

### Lifting: the `typed` IR at r0

A stack machine leaves its intermediate values implicit; a compiler needs them explicit. The lifter
(`src/frontend/lift.ts`) simulates the operand stack and builds **value trees**: each operation becomes a value whose
arguments are the values it popped. A tree ends at a **statement**, which is a `set` of a local, a `store`, an `eval`
(a call made for its effect), or a terminator. The IR keeps three invariants:

- Every value that is not a statement has exactly one use. The program is therefore a forest of expression trees.
- A tree's values stand together, operands first, just before the statement that uses them.
- Locals are not SSA. `get` and `set` name a local by its index. Temporaries come from two places. The front end
  keeps the index of a checked access in a local of its own (`t5`). The lifter stores a stack value in a temporary
  wherever leaving it on the stack would change the order of evaluation: before a call or a store, a load waiting on
  the stack is saved (`t6`), and a call's result is kept in a local (`t7`, `t8`).

The IR is defined with `tk.ir`. The integer and float operators are **fragments**: each fragment adds a family of ops in
one step. A single chain of seventy `.op()` calls would exceed the depth of type instantiation that TypeScript
supports.

<!-- code: src/ir.ts /^const i32Operators = tk/ 5 -->
`src/ir.ts`:

```ts
const i32Operators = tk
  .fragment('i32-operators')
  .define<{ [K in (typeof I32_BINARY)[number]]: { args: 2; attrs: {} } }>(ir => {
    for (const op of I32_BINARY) ir.op(op, { args: 2, eval: ([a, b]) => binop(op, a, b) });
  });
```
<!-- /code -->

<!-- code: src/ir.ts /^export const Typed = tk/ 10 -->
`src/ir.ts`:

```ts
export const Typed = tk
  .ir('typed')
  .use(tk.frag.edges, i32Operators, f32Operators)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('fconst', { attrs: { bits: 'i32' }, eval: (_, { bits }) => bits, format: v => `fconst ${formatF32(v.attrs.bits)}` })
  .op('get', {
    attrs: { local: 'int' },
    eval: (_, { local }, c: RunContext) => c.L[local],
    format: v => `get ${localName(v.fn, v.attrs.local)}`,
  })
```
<!-- /code -->

`--ir` prints the program at r0 and after the pipeline. Here is `smooth` at r0:

<!-- run: corpus/start-here -p r0 --ir --fn smooth | lines 1-47 -->
```text
$ typed corpus/start-here -p r0 --ir --fn smooth   # excerpt: lines 1-47
;; start-here at r0
fn smooth(%samples, %n, %gain) {
  b0:
    %3 = const 0
    set s = %3
    %4 = const 0
    set i = %4
    jump b1()
  b1:
    %5 = get i
    %6 = get n
    %7 = lt %5, %6
    %8 = eqz %7
    br %8, b2(), b3()
  b2:
    %24 = get s
    %25 = const 16
    %26 = div %24, %25
    %27 = const 0
    %28 = const 4000
    %29 = call clamp(%26, %27, %28)
    set t8 = %29
    %30 = get t8
    ret %30
  b3:
    %9 = get i
    set t5 = %9
    %10 = get samples
    %11 = get t5
    %12 = caddr %10, %11
    %13 = load16u %12+4
    set t6 = %13
    %14 = get gain
    %15 = call weight(%14)
    set t7 = %15
    %16 = get s
    %17 = get t6
    %18 = get t7
    %19 = mul %17, %18
    %20 = add %16, %19
    set s = %20
    %21 = get i
    %22 = const 1
    %23 = add %21, %22
    set i = %23
    jump b1()
}
```
<!-- /run -->

Because every op has an `eval` function, `module.run('smooth', args)` executes this IR. The toolkit interprets the
blocks, and the ops supply the meaning: `caddr` traps when the index is out of bounds, and `div` traps on zero. On
every function of the corpus, all 467 including Candela's, this evaluator agrees with the workbench's evaluator,
digest for digest.

### The single-assignment view

The IR is not SSA, but several passes reason about SSA names, for example to ask whether two reads see the same
assignment. `src/passes/analyses.ts` therefore computes an SSA *view* as an analysis. It places phis at the iterated
dominance frontier of each local's assignments, using the dominator tree from `tk.std.dominators`, and then renames
along a walk of that tree. `--ssa` prints the view: each block's phis, then what each statement defines and reads.

<!-- run: corpus/start-here -p r0 --ssa --fn smooth -->
```text
$ typed corpus/start-here -p r0 --ssa --fn smooth
fn smooth
  b0:
    set s.1
    set i.1
    jump
  b1:
    s.2 = phi(b0: s.1, b3: s.3)
    i.2 = phi(b0: i.1, b3: i.3)
    t5.1 = phi(b0: t5.0, b3: t5.2)
    t6.1 = phi(b0: t6.0, b3: t6.2)
    t7.1 = phi(b0: t7.0, b3: t7.2)
    br <- i.2 n.0
  b2:
    set t8.1 <- s.2
    ret <- t8.1
  b3:
    set t5.2 <- i.2
    set t6.2 <- samples.0 t5.2
    set t7.2 <- gain.0
    set s.3 <- s.2 t6.2 t7.2
    set i.3 <- i.2
    jump
```
<!-- /run -->

### Optimization: r0, O2 and speed

A pipeline is a list of passes. Each pass is a toolkit pass (`tk.pass(name)`). It reads analyses that are computed
for the function's current revision and cached until the function changes.

| Pipeline | Passes |
|---|---|
| `r0`, `O0` | none |
| `O1` | cfg fold simplify constprop fold simplify dce cfg |
| `O2` | O1, then licm lvn strength bce subst subst dce cfg |
| `speed` | inline inline cfg thread fold simplify constprop copies fold simplify dce cfg licm lvn strength thread guards bce subst-mem subst-mem dce cfg subst-mem identities rotate cfg |
| `O2+`, `loops`, `checks` | O2 and a subst; cfg simplify licm lvn subst dce cfg; cfg simplify bce cfg |
| `broken` | div-to-shift: a deliberately wrong pass, here to show that the checks catch it |

`fold` and `simplify` are **rewrite rules** (`tk.rules`). Each rule pairs a pattern over op trees with a replacement,
and the toolkit applies the rules until none matches. `src/passes/basic.ts` generates one rule per operator. Some of
the simplifications:

<!-- code: src/passes/basic.ts /^export const simplifyRules/ 7 -->
`src/passes/basic.ts`:

```ts
export const simplifyRules = (() => {
  const r = tk.rules('simplify', Typed) as any;
  const zero = (b: any) => b.const({ value: 0 });
  const pure = ({ x }: any) => isPure(x);
  r.rule('add-0')
    .match('add(x, const 0)')
    .to(({ x }: any) => x);
```
<!-- /code -->

A condition (`.when`) guards a rule, and a replacement may build new values with the builder it receives. The rules
that turn a multiplication by a power of two into a shift, and a negated comparison into the inverse comparison:

<!-- code: src/passes/basic.ts /r.rule\('mul-pow2'\)/ 4 -->
`src/passes/basic.ts`:

```ts
  r.rule('mul-pow2')
    .match('mul(x, const c)')
    .when(({ c }: any) => isPow2(c))
    .to(({ x, c }: any, b: any) => b.shl(x, b.const({ value: log2(c) })));
```
<!-- /code -->

<!-- code: src/passes/basic.ts /Object.entries\(INVERSE\)/ 4 -->
`src/passes/basic.ts`:

```ts
  for (const [k, inv] of Object.entries(INVERSE))
    r.rule(`not-${k}`)
      .match(`eqz(${k}(x, y))`)
      .to(({ x, y }: any, b: any) => b[inv](x, y));
```
<!-- /code -->

A pass that reads an analysis declares it with `.needs`. The pass body receives the analysis lazily: it is computed
for the function's current revision when the body first reads it. Here is `dce`, which reads liveness:

<!-- code: src/passes/basic.ts /^export const dce/ 19 -->
`src/passes/basic.ts`:

```ts
export const dce = fnPass<{ live: LiveView }>(
  'dce',
  'dead-code elimination: an assignment nobody reads, or a value computed for nothing, goes',
  (f, _, { live }) => {
    const dead: TypedValue[] = [];
    for (const b of f.blocks as TypedBlock[])
      for (const s of stmtsOf(b)) {
        if (
          (s.kind === 'set' && !live.after(s).has(s.attrs.local) && !hasEffect(s.args[0] as TypedValue)) ||
          (s.kind === 'eval' && !hasEffect(s.args[0] as TypedValue))
        ) {
          dead.push(s);
        }
      }
    for (const s of dead) eraseStmt(s);
    return dead.length > 0;
  },
  { live: liveness },
);
```
<!-- /code -->

Liveness is a `tk.analysis` over the toolkit's dataflow solver, `tk.std.dataflow`, run backward on the lattice of
sets:

<!-- code: src/passes/analyses.ts /^export const liveness/ 15 -->
`src/passes/analyses.ts`:

```ts
export const liveness = tk.analysis('typed.liveness', (f: TypedFn): LiveView => {
  const step = (s: TypedValue, live: Set<number>) => {
    if (s.kind === 'set') live.delete(s.attrs.local);
    for (const t of stmtTrees(s)) readsOf(t, live);
  };
  const r = tk.std.dataflow(f as any, {
    dir: 'backward',
    ...tk.lattice.sets,
    transfer: (b: any, out: Set<number>) => {
      const live = new Set(out);
      const ss = stmtsOf(b);
      for (let i = ss.length - 1; i >= 0; i--) step(ss[i], live);
      return live;
    },
  });
```
<!-- /code -->

**O2** on `smooth`. `--stages` prints the program after each pass. The `;;` lines name the passes; a pass is marked
"no change" when it changed no function of the project:

<!-- run: corpus/start-here -p O2 --stages --fn smooth | grep ^;; -->
```text
$ typed corpus/start-here -p O2 --stages --fn smooth   # excerpt: grep ^;;
;; after cfg
;; after fold
;; after simplify
;; after constprop (no change)
;; after fold (no change)
;; after simplify (no change)
;; after dce (no change)
;; after cfg (no change)
;; after licm (no change)
;; after lvn (no change)
;; after strength (no change)
;; after bce
;; after subst
;; after subst (no change)
;; after dce (no change)
;; after cfg (no change)
```
<!-- /run -->

After O2, `simplify` has turned `eqz (lt i, n)` into `ge i, n`. `subst` has moved the copy `t5 = i` into its only
reader, the checked address. `smooth` keeps its bounds check: its loop tests `i < n`, and `n` is not the buffer's
length. In `peak`, which loops to `samples.length`, `bce` proves the check redundant. The loop test's edge into the
body is the only way to the read. The SSA view shows that this test compared the same `i` against the same buffer's
length, and the ranges analysis shows `i >= 0`. The checked address `caddr samples, i` then becomes
`samples + (i << 1)`:

<!-- run: corpus/start-here -p O2 --ir --fn peak | from after O2 99 | from ^  b3: 9 -->
```text
$ typed corpus/start-here -p O2 --ir --fn peak   # excerpt: from after O2 99, from ^  b3: 9
  b3:
    %9 = get samples
    %8 = get i
    %22 = const 1
    %23 = shl %8, %22
    %24 = add %9, %23
    %12 = load16u %24+4
    set x = %12
    %13 = get x
```
<!-- /run -->

**speed** inlines two levels of calls first. `weight(gain)` becomes `gain * 4 + 16`, which `simplify` rewrites as
`(gain << 2) + 16`. This tree does not change inside the loop, so `licm` moves it into the preheader as the local
`inv`. `clamp` is inlined at the return, and `rotate` copies the loop test to the bottom of the loop. The beginning
and the end of `smooth` after speed:

<!-- run: corpus/start-here -p speed --ir --fn smooth | from after speed 99 | lines 1-17 -->
```text
$ typed corpus/start-here -p speed --ir --fn smooth   # excerpt: from after speed 99, lines 1-17
;; start-here after speed
fn smooth(%samples, %n, %gain) {
  b0:
    %3 = const 0
    set s = %3
    %4 = const 0
    set i = %4
    %46 = get gain
    %55 = const 2
    %56 = shl %46, %55
    %53 = const 16
    %52 = add %56, %53
    set inv = %52
    %64 = get i
    %65 = get n
    %66 = ge %64, %65
    br %66, b2(), b3()
```
<!-- /run -->

<!-- run: corpus/start-here -p speed --ir --fn smooth | from after speed 99 | from ^  b3: 22 -->
```text
$ typed corpus/start-here -p speed --ir --fn smooth   # excerpt: from after speed 99, from ^  b3: 22
  b3:
    %10 = get samples
    %11 = get i
    %12 = caddr %10, %11
    %13 = load16u %12+4
    set t6 = %13
    %16 = get s
    %17 = get t6
    %63 = get inv
    %19 = mul %17, %63
    %20 = add %16, %19
    set s = %20
    %21 = get i
    %22 = const 1
    %23 = add %21, %22
    set i = %23
    %67 = get i
    %68 = get n
    %69 = ge %67, %68
    br %69, b2(), b3()
}
```
<!-- /run -->

Each loop iteration now does a checked load, a multiplication by `inv`, an addition and the increment, where r0 also
made a call. `--run` shows the effect on the image as the number of instructions executed, for an eight-cell buffer
under each pipeline:

<!-- sh: for p in r0 O2 speed; do echo "-p $p"; node --conditions=ctk-source src/cli.ts corpus/start-here -p $p --run smooth "[10,20,30,40,50,60,70,80]" 8 3; done -->
```text
$ for p in r0 O2 speed; do echo "-p $p"; node --conditions=ctk-source src/cli.ts corpus/start-here -p $p --run smooth "[10,20,30,40,50,60,70,80]" 8 3; done
-p r0
evaluator: 630  (81 statements)
image:     630  (196 instructions)
-p O2
evaluator: 630  (73 statements)
image:     630  (172 instructions)
-p speed
evaluator: 630  (44 statements)
image:     630  (97 instructions)
```
<!-- /sh -->

### Instruction selection: `tk.lower` to the `rv32` IR

Selection is a toolkit **lowering**. `tk.lower(Typed, Rv32, 'select')` builds a new module in the `rv32` IR and calls
one case for each op of the source IR. A case receives the original value, a builder, and its operands already
lowered. Instruction choice is decided by inspecting those operands: an `li` that fits in twelve bits becomes an
immediate, and a multiplication by 2^k becomes a shift. The `rv32` IR is itself a toolkit IR, built on the
`tk.frag.machine` fragment, and each of its ops has both an `eval` and an `asm` template.

<!-- code: src/backend/select.ts /^  for \(const op of \['add', 'and', 'or', 'xor'\]\)/ 12 -->
`src/backend/select.ts`:

```ts
  for (const op of ['add', 'and', 'or', 'xor'])
    sel.op(op, (_: AnyValue, b: any, [x, y]: AnyValue[]) =>
      small(y) ? b[IMMEDIATE[op]](x, { imm: imm(y) }) : small(x) ? b[IMMEDIATE[op]](y, { imm: imm(x) }) : b[op](x, y),
    );
  sel.op('sub', (_: AnyValue, b: any, [x, y]: AnyValue[]) =>
    y.kind === 'li' && fits12(-y.attrs.imm) ? b.addi(x, { imm: -y.attrs.imm }) : b.sub(x, y),
  );
  sel.op('mul', (_: AnyValue, b: any, [x, y]: AnyValue[]) => {
    const k = y.kind === 'li' ? log2(y.attrs.imm) : -1;
    if (k === 0) return x;
    return k > 0 ? b.slli(x, { imm: k }) : b.mul(x, y);
  });
```
<!-- /code -->

`--rv32` prints the selected code through `tk.std.asm`. Locals remain locals (`local3` is `s`) until allocation. A
`# %13 = local 0` line is a read of a local, which costs no instruction. The comparison `cmp.ge` is fused with the
branch that tests it. The loop body of `smooth` after speed:

<!-- run: corpus/start-here -p speed --rv32 --fn smooth | from ^\.b3: 20 -->
```text
$ typed corpus/start-here -p speed --rv32 --fn smooth   # excerpt: from ^\.b3: 20
.b3:
  # %13 = local 0
  # %14 = local 4
  caddr %15, %13, %14
  lhu %16, 4(%15)
  mv local6, %16
  # %17 = local 3
  # %18 = local 6
  # %19 = local 19
  mul %20, %18, %19
  add %21, %17, %20
  mv local3, %21
  # %22 = local 4
  addi %24, %22, 1
  mv local4, %24
  # %25 = local 4
  # %26 = local 1
  cmp.ge %27, %25, %26
  bnez %27, .b2
  j .b3
```
<!-- /run -->

### Register allocation

`src/backend/regalloc.ts` performs linear-scan allocation (Poletto and Sarkar). Each local gets one interval, from
the first to the last point at which it is defined, read or live. Liveness here is another `tk.analysis` over
`tk.std.dataflow`. Each temporary gets an interval from its definition to its last use. An interval that crosses a
call takes a callee-saved register. Hints place parameters, call arguments and results where the convention expects
them, which spares moves. `--regs` prints the result:

<!-- run: corpus/start-here -p speed --regs --fn smooth -->
```text
$ typed corpus/start-here -p speed --regs --fn smooth
smooth: frame 0 bytes
  local gain               a2       [-2, 10]
  local n                  a1       [-2, 111]
  local samples            a0       [-2, 111]
  local s                  t0       [2, 111]
  local i                  t1       [6, 111]
  %7 = slli                t2       [10, 12]
  %9 = addi                a2       [12, 14]
  local inv                t2       [14, 111]
  %29 = li                 a2       [26, 28]
  %30 = div                a3       [28, 30]
  local clamp_v            a2       [30, 42]
  %32 = li                 a3       [34, 38]
  local clamp_t7           a3       [42, 62]
  %34 = li                 a2       [46, 48]
  local clamp_t8           a2       [62, 74]
  %15 = caddr              a2       [80, 82]
  %16 = lhu                a3       [82, 84]
  local t6                 a2       [84, 92]
  %20 = mul                a3       [92, 94]
  %21 = add                a2       [94, 96]
  %24 = addi               a2       [100, 102]
```
<!-- /run -->

After inlining, `smooth` makes no calls, so every value lives in a caller-saved register and the function needs no
frame. At r0, the same function keeps `n`, `samples`, `gain`, `s` and `i` in `s1` to `s5` across its calls to
`weight` and `clamp`.

### Emission, encoding and the image

`src/backend/emit.ts` writes machine instructions. It sets up the frame (outgoing argument words, frame arrays, spill
slots, saved registers) and expands the pseudo-instructions: a checked address becomes a load of the length word, a
`bltu` and an `ebreak`, and a division gets its zero check. Calls and returns become the parallel moves of the
ilp32f convention. `src/backend/image.ts` lays the functions out one after another, **relaxes** branches (a
conditional branch reaches ±4 KiB; one whose target is farther is inverted over a `jal`), and encodes every instruction:

<!-- code: src/backend/image.ts /^export function relax/ 31 -->
`src/backend/image.ts`:

```ts
export function relax(code: MInsn[]): MInsn[] {
  let cur = code,
    k = 0;
  for (;;) {
    const at = new Map<string, number>();
    let pc = 0;
    for (const m of cur) {
      if (m.op === 'label') at.set(m.name!, pc);
      pc += size(m);
    }
    pc = 0;
    let changed = false;
    const next: MInsn[] = [];
    for (const m of cur) {
      if (isBranch(m.op)) {
        const d = at.get(m.target!)! - pc;
        if (d < -4096 || d > 4094) {
          const over = `.R${k++}`;
          next.push({ ...m, op: INVERT[m.op], target: over }, { op: 'j', target: m.target }, { op: 'label', name: over });
          changed = true;
          pc += size(m);
          continue;
        }
      }
      next.push(m);
      pc += size(m);
    }
    cur = next;
    if (!changed) return cur;
  }
}
```
<!-- /code -->

The listing is the disassembler's reading of the encoded words, not the emitter's own text, so it shows exactly what
the image holds. Here is `smooth` after speed:

<!-- run: corpus/start-here -p speed --listing --fn smooth -->
```text
$ typed corpus/start-here -p speed --listing --fn smooth
smooth:
  000034  00000293  addi t0, zero, 0
  000038  00000313  addi t1, zero, 0
  00003c  00261393  slli t2, a2, 2
  000040  01038393  addi t2, t2, 16
  000044  04b34063  blt t1, a1, 0x84
  000048  01000613  addi a2, zero, 16
  00004c  02c2c633  div a2, t0, a2
  000050  000016b7  lui a3, 0x1
  000054  fa068693  addi a3, a3, -96
  000058  00d65663  bge a2, a3, 0x64
  00005c  00060693  addi a3, a2, 0
  000060  00c0006f  jal zero, 0x6c
  000064  000016b7  lui a3, 0x1
  000068  fa068693  addi a3, a3, -96
  00006c  00d05663  bge zero, a3, 0x78
  000070  00068613  addi a2, a3, 0
  000074  0080006f  jal zero, 0x7c
  000078  00000613  addi a2, zero, 0
  00007c  00060513  addi a0, a2, 0
  000080  0300006f  jal zero, 0xb0
  000084  00052e03  lw t3, 0(a0)
  000088  01c36463  bltu t1, t3, 0x90
  00008c  00100073  ebreak
  000090  00131e13  slli t3, t1, 1
  000094  01c50633  add a2, a0, t3
  000098  00465603  lhu a2, 4(a2)
  00009c  027606b3  mul a3, a2, t2
  0000a0  00d282b3  add t0, t0, a3
  0000a4  00130313  addi t1, t1, 1
  0000a8  fab350e3  bge t1, a1, 0x48
  0000ac  fd9ff06f  jal zero, 0x84
  0000b0  00008067  ret
```
<!-- /run -->

`-o` writes the image (the code as little-endian words) and an entry table with each function's address, signature
and frame size:

<!-- run: corpus/start-here -p speed -o dist/start-here.bin -->
```text
$ typed corpus/start-here -p speed -o dist/start-here.bin
wrote dist/start-here.bin (244 bytes) and dist/start-here.bin.json
```
<!-- /run -->

<!-- sh: node -e "const j = require('./dist/start-here.bin.json'); console.log(j.entries); console.log(j.fns.smooth)" -->
```text
$ node -e "const j = require('./dist/start-here.bin.json'); console.log(j.entries); console.log(j.fns.smooth)"
{ clamp: 0, weight: 40, smooth: 52, peak: 180 }
{
  sig: {
    params: [ 'buffer', 'i32', 'i32' ],
    paramNames: [ 'samples', 'n', 'gain' ],
    result: 'i32'
  },
  start: 52,
  bytes: 128,
  frame: 0
}
```
<!-- /sh -->

### Running the image

`src/backend/rv32-interp.ts` is the workbench's reference RV32IMF interpreter, ported. `runImage` places the
arguments as ilp32f requires, writes buffers into memory, runs the function until it returns, and reads the result.
It also checks that the function preserved the callee-saved registers. `--check` runs every function of the project
on 40 cases drawn from `project.json`'s input ranges, in the evaluator and on the image, and compares the result and
the final memory:

<!-- run: corpus/start-here -p speed --check -->
```text
$ typed corpus/start-here -p speed --check
meaning (speed): 160 agree, 0 inconclusive, 0 failures of 160
image (speed): 160 agree, 0 inconclusive, 0 failures of 160
```
<!-- /run -->

## The toolkit in this compiler

| Toolkit feature | Where Typed uses it |
|---|---|
| `tk.ir`, `.op`, `.use`, `IR.extend` | `src/ir.ts` `Typed`; `src/backend/rv32.ts` `Rv32` |
| `tk.fragment(…).define<…>()` | `src/ir.ts` `i32Operators`, `f32Operators` (one type step for each family of ops) |
| `tk.frag.edges` (`jump`, `br`, `ret`, `trap`, `setEdge`) | both IRs; `cfg`, `licm`, `thread`, `rotate`, `inline` redirect edges |
| `tk.frag.machine` | `src/backend/rv32.ts` (machine ops, asm templates) |
| builders, `mod.fn`, `addBlock`, `moveTo`, `replaceWith`, `removeBlocks` | `src/frontend/lift.ts` `lift`; every pass in `src/passes/` |
| `eval` on ops, `module.run` | `src/ir.ts` (the meaning); `src/eval.ts` `evaluate` (the evaluator) |
| `tk.rules` | `src/passes/basic.ts` `foldRules`, `simplifyRules`; `src/passes/speed.ts` (identities) |
| `tk.pass` with `.run`, `.module`, `.rules`, `.needs` | `src/passes/pass.ts` `fnPass`, `modulePass`, `rulesPass`; `dce`, `constprop`, `strength`, `bce`, `subst` |
| `tk.analysis` (cached per revision) | `src/passes/analyses.ts` `liveness`, `reaching`, `ranges`, `ssa`; `src/backend/liveness.ts` |
| `tk.std.dataflow`, `tk.lattice.sets`, `tk.view.graph` | liveness, reaching definitions, ranges (a graph with a node for each arm of a branch) |
| `tk.std.dominators`, `tk.std.loops`, `tk.std.depthFirst` | the SSA view, `bce`; `licm`, `rotate`; `cfg` (unreachable blocks) |
| `tk.std.dce` | `src/backend/select.ts` (values the tiles absorbed) |
| `tk.lower` | `src/backend/select.ts` `selection` |
| `tk.std.asm` | `--rv32` |
| `tk.graph` | `src/compiler.ts` `compiler` |
| `Module.clone`, `fn.meta`, `mod.meta` | `optimize` runs a pipeline on a clone; signatures and locals live in `fn.meta` |

Some parts of the compiler are plain code, because the toolkit offers nothing that fits them:

- **The front end** is a hand-written parser and type checker that emits a tape. The toolkit has no parsing layer.
- **Register allocation and emission** are plain code over the `rv32` module. The toolkit has no allocator. The
  intervals here are specific to locals that are not SSA, and the parallel moves of the calling convention mix
  registers of two classes with stack words at two bases.
- **Encoding and the emulator** are ports of the workbench's encoder and interpreter, written as plain code.
- **A branch on the result of a comparison** cannot be a terminator of its own: terminators with targets come only
  from `tk.frag.edges`. The `rv32` IR therefore uses `br` on a `cmp` whose only use is that branch, and the emitter
  fuses the two.
- **Edge-specific dataflow** (ranges narrowed differently on each arm of a branch) is not something
  `tk.std.dataflow` supports, because it has no edge transfer function. The ranges analysis solves over a graph view
  that has a node for each arm of a branch.
- **A lowering case cannot see its grandchildren**, only its lowered operands. The tiles therefore inspect those, and
  `tk.std.dce` removes what they absorbed.
- **TypeScript's type depth** limits a single chain of `.op()` calls to about 45 ops. Fragments with
  `.define<…>()` avoid the limit.

## Checking the output

A compiler is only as good as the evidence that its output is right. The evaluator defines what a program means. The
evidence is two comparisons, made for every project and every pipeline on the same cases. The cases are generated
from the project's input ranges with a fixed seed:

- the optimized program, run in the evaluator, agrees with r0 (`programAgrees`);
- the image, run on the emulator, agrees with the evaluator, in both the result and the final memory (`imageAgrees`).

A trap agrees with any trap. A run that reaches its step limit counts as inconclusive, not as agreement. `npm test`
checks a selection of projects. `npm run test:corpus` checks all of them, the chess search and Candela included,
under r0, O2 and speed. A run takes about two and a half minutes, Candela most of it:

<!-- slow sh: npm run --silent test:corpus | grep candela|chess|^(r0|O2|speed): -->
```text
$ npm run --silent test:corpus   # excerpt: grep candela|chess|^(r0|O2|speed):
ok   candela          332 fns  121.3 s
ok   chess-search     50 fns  7.5 s
r0: 51 projects, 18575 cases agree, 105 inconclusive, of 18680; 232968 image bytes, 11055555 instructions run
O2: 51 projects, 18576 cases agree, 104 inconclusive, of 18680; 199340 image bytes, 10497692 instructions run
speed: 51 projects, 18576 cases agree, 104 inconclusive, of 18680; 350704 image bytes, 7988972 instructions run
```
<!-- /sh -->

The totals also show what each pipeline buys. O2's images are smaller than r0's and run fewer instructions. speed's
images are the largest, because inlining copies function bodies into their callers, but they run about a quarter
fewer instructions than O2's on the same cases.

The deliberately wrong pipeline `broken` shows why both comparisons are needed. Its one pass rewrites `x / 2^k` as
`x >> k` for every `x`. For a negative `x` the two differ, because `/` rounds toward zero and `>>` rounds toward
negative infinity. The meaning check catches this. The image check does not, because the backend compiles the wrong
program faithfully:

<!-- run: corpus/wrong-shift -p broken --check -->
```text
$ typed corpus/wrong-shift -p broken --check
meaning (broken): 53 agree, 0 inconclusive, 27 failures of 80
  eighth#0 (-100): expected -12, got -13
  eighth#1 (-78): expected -9, got -10
  eighth#5 (-2): expected 0, got -1
  eighth#7 (-63): expected -7, got -8
  eighth#8 (-27): expected -3, got -4
  … and 22 more
image (broken): 80 agree, 0 inconclusive, 0 failures of 80
```
<!-- /run -->

## Running it

```sh
npm install                                  # at the repository root
cd apps/typed
npm run typed -- <project dir | file.typed> [options]
npm test                                     # type check, then the fast tests
npm run test:corpus                          # the long check (-- --pipelines r0,O1 --only gcd --skip candela)
```

<!-- code: src/cli.ts /^\/\/   -p, --pipeline/ 14 -->
`src/cli.ts`:

```ts
//   -p, --pipeline NAME   r0 (default: the project's pipeline), O1, O2, speed, …, or passes: cfg,fold,dce
//   --pipelines           list the pipelines; --passes lists the passes
//   --tape                print the front end's tape: each function's stack code
//   --ir                  print the program after the front end (r0) and after the pipeline
//   --stages              print the program after each pass that changed it
//   --ssa                 print the single-assignment view of the optimized program (phis, definitions, reads)
//   --rv32                print the selected machine IR (virtual registers)
//   --regs                print the register allocation (each local's and temporary's location and interval)
//   --fn NAME             print only function NAME (with --ir, --stages, --ssa, --rv32, --regs, --listing)
//   --listing             print the image's assembly
//   -o, --out FILE        write the image: FILE (the code) and FILE.json (entries and signatures)
//   --run FN ARGS…        run FN on the image and in the evaluator (i32 arguments, f32 as 1.5, buffers as [1,2,3])
//   --check               every function on 40 cases: the program agrees with r0 (the evaluator), and the image
//                         agrees with the evaluator
```
<!-- /code -->

## Source layout

| File | What it holds |
|---|---|
| `src/frontend/parser.ts`, `tape.ts` | the parser and type checker; the tape format |
| `src/frontend/lift.ts` | tape to `typed` IR: value trees, temporaries, positions |
| `src/read-project.ts` | load a project from disk in Node |
| `src/browser.ts` | compiler exports for in-memory projects |
| `src/project.ts` | projects: files, `project.json`, positioned errors, `compile` |
| `src/ir.ts` | the `typed` IR: ops, eval lambdas, metadata, tree helpers |
| `src/f32.ts` | single-precision arithmetic on bit patterns |
| `src/eval.ts` | the evaluator, memory images, case generation, `agrees` |
| `src/passes/analyses.ts` | liveness, reaching definitions, ranges, the SSA view |
| `src/passes/pass.ts` | how a pass is written; the tree invariants |
| `src/passes/basic.ts` | the O1 and O2 passes |
| `src/passes/substitute.ts` | shared forward substitution for subst and subst-mem |
| `src/passes/speed*.ts` | inline, thread, copies, guards, subst-mem, identities, rotate |
| `src/passes/named*.ts` | sccp, pe, specialize, promote, webs, bcm, dfe (run by name: `-p sccp`) |
| `src/passes/pipelines.ts` | the pass registry, the pipelines, `optimize` |
| `src/backend/rv32.ts` | the `rv32` machine IR |
| `src/backend/select.ts` | instruction selection with `tk.lower` |
| `src/backend/liveness.ts`, `regalloc.ts` | local liveness; linear-scan allocation |
| `src/backend/emit.ts`, `ilp32f.ts` | emission; the calling convention |
| `src/backend/encode.ts`, `image.ts` | encoding, disassembly; layout, relaxation, the image, `runImage` |
| `src/backend/rv32-interp.ts` | the RV32IMF emulator |
| `src/check.ts` | `imageAgrees`, `programAgrees` |
| `src/compiler.ts` | the stage graph |
| `src/cli.ts` | the command line |
| `scripts/corpus.ts` | the long check |
| `corpus/` | the 51 projects |
| `examples/` | the type-error example |

## Relation to the workbench

This compiler is ported from the compiler workbench's Typed compiler. The port keeps the language, the front end, the
lifter, the `typed` IR and its evaluator, the analyses, every pass of the pipelines above and the seven passes that
run by name, the backend's design, the encoder, the emulator, and the corpus. Run alone on each corpus project,
`fold`, `simplify`, `constprop`, `dce`, `licm`, `strength` and `div-to-shift` change as many projects here as in the
workbench. `lvn` changes two more projects and `bce` one more. `cfg` and `subst` differ more, because the two
compilers lift different code. The workbench compiles its corpus through a Wasm front end, which expands a checked
address into a length load and a branch; this port lifts the tape, which keeps the address as one op. `bce` is
extended here to work on that op: when `i < buf.length` with `i >= 0` holds on an edge that every path to it takes,
`caddr buf, i` becomes `buf + (i << 1)`.

Typed records fold outcomes and range proofs in the browser. The port leaves out the original workbench's checking machinery: certificates and evidence for each pass, rule verification,
mutation testing, strong case generation, edit classes, fact checking, missed-optimization tables, the parallel
runner, selection checks, and the symbolic and equation checkers. It also leaves out the equality-saturation
pipelines (`O2+egraph`, `speed+egraph`). This port is checked by running programs, in the evaluator and on the image,
as described above.
