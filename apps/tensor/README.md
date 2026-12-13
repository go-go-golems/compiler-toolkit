# Tix: tensor index notation compiled to CUDA

Tix is a small language for tensor programs written in index notation. A program is a list of statements, such as
`y[i,j] = sum(k) a[i,k] * b[k,j]`. Each statement defines a tensor by giving the value of every element. The
compiler turns one Tix function into one CUDA translation unit, which contains the kernels and a host program that
reads the inputs, launches the kernels and writes the result. Every scalar operation in that unit rounds the way the
language says it rounds, so the GPU computes the language's meaning bit for bit. The compiler is built on
[`@go-go-golems/compiler-toolkit`](../../packages/toolkit). Its two intermediate representations, its passes, its
rewrite rules and its pipeline are all toolkit objects. This README describes the language, follows one program
through the compiler stage by stage, and says what the toolkit did for this compiler and where it did not fit.

Here is the whole matmul program from the corpus:

<!-- output: cat corpus/matmul.tix -->
```text
$ cat corpus/matmul.tix
fn matmul(a: f32[M,K], b: f32[K,N]): f32[M,N] {
  y[i,j] = sum(k) a[i,k] * b[k,j];
  return y;
}
```

When the compiler is asked for the simplest schedule, `--stage2` (one GPU thread per output element, one kernel per
statement), it gives this kernel:

<!-- output: npx tix corpus/matmul.tix --stage2 | sed -n '/^__global__/,/^}/p' -->
```cuda
$ npx tix corpus/matmul.tix --stage2 | sed -n '/^__global__/,/^}/p'
__global__ void k0(I d0, I d1, I d2, const float* t0, const float* t1, float* result, U count) {
  const U thread = static_cast<U>(blockIdx.x) * blockDim.x + threadIdx.x;
  if (thread >= count) return;
  U coordinate = thread;
  const I i0 = coordinate % (d2);
  coordinate /= (d2);
  const I i1 = coordinate % (d0);
  float v0 = 0.0f;
  const I end_i2 = (d1);
  for (I i2 = 0; i2 < end_i2; ++i2) {
    float v1 = __fmul_rn(t0[((i1) * (d1) + (i2))], t1[((i2) * (d2) + (i0))]);
    v0 = __fadd_rn(v0, v1);
  }
  result[thread] = v0;
}
```

Each thread computes one element of `y`. It decodes its thread number into a coordinate, last axis first, so `i0`
in the kernel is the source's `j` and `i1` is `i`. The sum over `k` becomes a loop that starts from `0.0f` and adds
the terms in order. `__fmul_rn` and `__fadd_rn` are CUDA's round-to-nearest intrinsics. With them, nvcc is not
allowed to fuse the multiply and the add into one FMA. The fusion would change the rounding, so the result would no
longer be the language's meaning. `d0`, `d1` and `d2` are the sizes of the shape symbols `M`, `K` and `N`, which the
host reads from the input shapes.

Without `--stage2` the compiler chooses its own schedule, and the same program becomes a much larger unit. It holds
four variants of the kernel: the one above, and three tilings that stage blocks of `a` and `b` in shared memory. A
launch rule chooses among them at run time from the problem size:

<!-- output: npx tix corpus/matmul.tix | wc -l -->
```text
$ npx tix corpus/matmul.tix | wc -l
398
```

The rest of this README explains how the compiler gets from the four lines of source to those four variants.

## Contents

1. [The language](#1-the-language)
2. [How the compiler works](#2-how-the-compiler-works)
3. [The toolkit in this compiler](#3-the-toolkit-in-this-compiler)
4. [Checking the output](#4-checking-the-output)
5. [Running it](#5-running-it)
6. [Source layout](#6-source-layout)
7. [Relation to the compiler-workbench](#7-relation-to-the-compiler-workbench)

## 1. The language

### Functions, statements and shapes

A Tix program is one or more functions. A function names its input tensors and their shapes, then defines new
tensors one statement at a time, and returns one of them. Every tensor holds binary32 values. Its shape is a list of
extents written over shape symbols such as `M`, `N` and `K`. The symbols take their values from the shapes of the
actual inputs when the function runs.

A statement `y[i, j] = …` defines `y` over the binders `i` and `j`. The right-hand side gives the element at
`(i, j)`. The compiler infers each binder's extent from its uses. A binder that appears alone as an index takes the
extent of that axis: if `i` indexes the second axis of an `x: f32[M, N]`, then `i` ranges over `N`. `y`'s shape is
the list of its binders' extents. In the transpose below, `--print notation` prints the function after inference.
It shows each statement with its shape, and the binders renamed to the compiler's axis names:

<!-- output: echo 'fn transpose(x: f32[M, N]): f32[N, M] { y[i, j] = x[j, i]; return y; }' | npx tix - --print notation -->
```text
$ echo 'fn transpose(x: f32[M, N]): f32[N, M] { y[i, j] = x[j, i]; return y; }' | npx tix - --print notation
;; ---- notation (no passes) ----
fn transpose(x: f32[M, N]): f32[N, M] {
  y[i0, i1]: f32[N, M] = x[i1, i0];
  return y;
}
```

Extents and indices are affine forms: sums of symbols and binders with integer coefficients, plus a constant. A
binder that appears only inside compound indices such as `i+1` gets no extent from them, so its statement must
state its shape in an annotation (`y[i]: f32[N-1] = …`). The convolution in the corpus uses both: shifted indices
`y+dy`, and an output shape `H-2` that the annotation states:

<!-- output: cat corpus/conv2d.tix -->
```text
$ cat corpus/conv2d.tix
fn conv2d(x: f32[N,C,H,W], kernel: f32[O,C,3,3]): f32[N,O,H-2,W-2] {
  out[n,o,y,xpos]: f32[N,O,H-2,W-2] = sum(c,dy,dx) x[n,c,y+dy,xpos+dx] * kernel[o,c,dy,dx];
  return out;
}
```

The parser checks each read against its axis. With `i < N-1`, the index `i+1` reaches at most `N-1`, which is inside
`x: f32[N]`. `--eval` runs the function on inputs written as nested JSON arrays, whose nesting is the shape:

<!-- output: echo 'fn shift(x: f32[N]): f32[N-1] { y[i]: f32[N-1] = x[i+1]; return y; }' | npx tix - --eval 'x=[1, 4, 9, 16]' -->
```text
$ echo 'fn shift(x: f32[N]): f32[N-1] { y[i]: f32[N-1] = x[i+1]; return y; }' | npx tix - --eval 'x=[1, 4, 9, 16]'
y: f32[3] = [4, 9, 16]
```

Every plain use of a binder, and the annotation, must give it the same extent. A difference `x[i+1] - x[i]` is
therefore refused: the annotation says `i < N-1`, and the plain read `x[i]` says `i < N`:

<!-- output: echo 'fn diff(x: f32[N]): f32[N-1] { y[i]: f32[N-1] = x[i+1] - x[i]; return y; }' | npx tix - 2>&1 -->
```text
$ echo 'fn diff(x: f32[N]): f32[N-1] { y[i]: f32[N-1] = x[i+1] - x[i]; return y; }' | npx tix - 2>&1
stdin:1:60: Inconsistent extent
    fn diff(x: f32[N]): f32[N-1] { y[i]: f32[N-1] = x[i+1] - x[i]; return y; }
                                                               ^
```

A bound that depends on the shape symbols must be proven for every value the symbols can take when the read runs.
Each symbol is the length of an input axis, so it is at least 0, and the read runs only when every loop around it
does, so each binder's extent is at least 1. The parser proves the bound from these facts by Fourier-Motzkin
elimination, and refuses what it cannot prove, because nothing checks a read at run time. In the program below,
`i < M` but `x` has `N` elements; with `N = 1` and `M = 3` the read would run past the end of `x`:

<!-- output: echo 'fn f(x: f32[N], w: f32[M]): f32[M] { y[i]: f32[M] = x[i+0] + w[i]; return y; }' | npx tix - 2>&1 -->
```text
$ echo 'fn f(x: f32[N], w: f32[M]): f32[M] { y[i]: f32[M] = x[i+0] + w[i]; return y; }' | npx tix - 2>&1
stdin:1:55: Index not proven inside axis: highest M - 1, axis N
    fn f(x: f32[N], w: f32[M]): f32[M] { y[i]: f32[M] = x[i+0] + w[i]; return y; }
                                                          ^
```

The same read is proven when `x` is declared with `2*N` elements and `i < N`: its highest index, `N - 1`, is below
`2*N` for every `N`.

### Indices are explicit

Tix has no implicit summation. In Einstein notation a repeated index is summed; in Tix every index on the right-hand
side must be bound, either by the left-hand side or by a reduction that encloses it. A forgotten reduction is
therefore an error, not a silent sum:

<!-- output: echo 'fn rows(x: f32[N, D]): f32[N] { y[i] = x[i, j]; return y; }' | npx tix - 2>&1 -->
```text
$ echo 'fn rows(x: f32[N, D]): f32[N] { y[i] = x[i, j]; return y; }' | npx tix - 2>&1
stdin:1:45: Unknown index
    fn rows(x: f32[N, D]): f32[N] { y[i] = x[i, j]; return y; }
                                                ^
```

### Reductions

`sum(k) body` and `max(k) body` reduce over one or more binders, which are bound only inside `body`. The extent of a
binder is inferred the same way as a statement's. A reduction is an expression, so it can appear anywhere in a
larger expression. The two-argument `max(a, b)` and `min(a, b)` are ordinary functions; the parser tells
`max(j) x[i, j]` from `max(x, y)` by what follows the parenthesis:

<!-- output: echo 'fn f(x: f32[N, D]): f32[N] { y[i] = max(j) x[i, j] - max(x[i, 0], 0); return y; }' | npx tix - --eval 'x=[[1, 5, -2], [-3, -1, -4]]' -->
```text
$ echo 'fn f(x: f32[N, D]): f32[N] { y[i] = max(j) x[i, j] - max(x[i, 0], 0); return y; }' | npx tix - --eval 'x=[[1, 5, -2], [-3, -1, -4]]'
y: f32[2] = [4, -1]
```

A reduction's order is part of its meaning. `sum(a, b)` adds its terms in lexicographic order of `(a, b)`, starting
from +0, and each addition is rounded to binary32. With the terms 2^24, 1, -2^24, 1, the two orders below give
different results. Both results are correct, because each is the meaning of its program:

<!-- output: echo 'fn f(x: f32[1, D, D]): f32[1] { y[i] = sum(a, b) x[i, a, b]; return y; }' | npx tix - --eval 'x=[[[16777216, 1], [-16777216, 1]]]' -->
```text
$ echo 'fn f(x: f32[1, D, D]): f32[1] { y[i] = sum(a, b) x[i, a, b]; return y; }' | npx tix - --eval 'x=[[[16777216, 1], [-16777216, 1]]]'
y: f32[1] = [1]
```

<!-- output: echo 'fn f(x: f32[1, D, D]): f32[1] { y[i] = sum(b, a) x[i, a, b]; return y; }' | npx tix - --eval 'x=[[[16777216, 1], [-16777216, 1]]]' -->
```text
$ echo 'fn f(x: f32[1, D, D]): f32[1] { y[i] = sum(b, a) x[i, a, b]; return y; }' | npx tix - --eval 'x=[[[16777216, 1], [-16777216, 1]]]'
y: f32[1] = [2]
```

In the first order, 2^24 + 1 rounds back to 2^24, then 2^24 - 2^24 gives 0, and the last 1 gives 1. In the second
order, the two 2^24 terms cancel first, so both 1s survive and the result is 2. This rule matters for the compiler. A
schedule that adds a sum's terms in a different order computes a different function, so every schedule the compiler
makes must keep each sum's order, or must be a pass whose change of rounding is checked (section 4).

A sum over an empty extent is +0, and a max over an empty extent is -∞. A program may hold several functions, and
`--fn` chooses which one to run or compile:

<!-- output: echo 'fn total(x: f32[N, D]): f32[N] { y[i] = sum(j) x[i, j]; return y; } fn peak(x: f32[N, D]): f32[N] { y[i] = max(j) x[i, j]; return y; }' | npx tix - --fn peak --eval 'x=[[], []]' -->
```text
$ echo 'fn total(x: f32[N, D]): f32[N] { y[i] = sum(j) x[i, j]; return y; } fn peak(x: f32[N, D]): f32[N] { y[i] = max(j) x[i, j]; return y; }' | npx tix - --fn peak --eval 'x=[[], []]'
y: f32[2] = [-Infinity, -Infinity]
```

### Binary32 semantics

Every input, every literal and every operation is rounded to binary32. Here 16777217 is not a binary32 number, so it
rounds to 16777216, and `1 + 16777216` rounds back to 16777216. The difference with 16777216 is therefore 0. `--f64`
evaluates the same program in binary64, where the result is 2:

<!-- output: echo 'fn f(x: f32[N]): f32[N] { y[i] = x[i] + 16777217 - 16777216; return y; }' | npx tix - --eval 'x=[1]' -->
```text
$ echo 'fn f(x: f32[N]): f32[N] { y[i] = x[i] + 16777217 - 16777216; return y; }' | npx tix - --eval 'x=[1]'
y: f32[1] = [0]
```

<!-- output: echo 'fn f(x: f32[N]): f32[N] { y[i] = x[i] + 16777217 - 16777216; return y; }' | npx tix - --eval 'x=[1]' --f64 -->
```text
$ echo 'fn f(x: f32[N]): f32[N] { y[i] = x[i] + 16777217 - 16777216; return y; }' | npx tix - --eval 'x=[1]' --f64
y: f64[1] = [2]
```

The operations are `+ - * /`, unary `-`, `sqrt`, `exp`, `log`, `tanh`, `max` and `min`. `max` and `min` are the IEEE
754-2019 `maximum` and `minimum`: a NaN operand gives NaN, and -0 is below +0. `exp`, `log` and `tanh` are
computed in binary64 and then rounded once. A shape symbol used as a value, as in `/ sqrt(D)` in the attention
program below, is the extent converted to binary32.

### Errors carry their position

Every error is a `TixSyntaxError` whose message starts with `line:col`. The CLI prints it with the file name and the
source line:

<!-- output: echo 'fn f(x: f32[N]): f32[N] { y[i]: f32[N] = x[i+1]; return y; }' | npx tix - 2>&1 -->
```text
$ echo 'fn f(x: f32[N]): f32[N] { y[i]: f32[N] = x[i+1]; return y; }' | npx tix - 2>&1
stdin:1:44: Index outside axis
    fn f(x: f32[N]): f32[N] { y[i]: f32[N] = x[i+1]; return y; }
                                               ^
```

<!-- output: echo 'fn f(x: f32[N]): f32[N] { y[i] = x[i*i]; return y; }' | npx tix - 2>&1 -->
```text
$ echo 'fn f(x: f32[N]): f32[N] { y[i] = x[i*i]; return y; }' | npx tix - 2>&1
stdin:1:37: Non-affine product
    fn f(x: f32[N]): f32[N] { y[i] = x[i*i]; return y; }
                                        ^
```

### Grammar

```
program   := fn+
fn        := 'fn' name '(' param (',' param)* ')' ':' type '{' statement* 'return' name ';' '}'
param     := name ':' type
type      := 'f32' '[' affine (',' affine)* ']'
statement := name '[' binders ']' (':' type)? '=' expr ';'
expr      := expr ('+' | '-' | '*' | '/') expr  |  '-' expr  |  '(' expr ')'
           | number  |  symbol                          a shape symbol, as a value
           | name '[' affine (',' affine)* ']'          a read
           | ('exp' | 'log' | 'sqrt' | 'tanh') '(' expr ')'
           | ('max' | 'min') '(' expr ',' expr ')'
           | ('sum' | 'max') '(' binders ')' expr        a reduction
affine    := integer combinations of symbols (in shapes) or binders (in indices), and a constant
```

`//` starts a comment that runs to the end of the line.

## 2. How the compiler works

The compiler is a pipeline of stages:

```mermaid
flowchart LR
  S["source .tix"] -->|"parse<br/>(builder, b.loc)"| T["Tix IR"]
  T -->|"passes<br/>inline, split-sum, split-k,<br/>split-max, contract"| O["Tix IR,<br/>optimized"]
  O -->|"unfused:<br/>a kernel per statement"| U["kernels IR"]
  U -->|"pass fuse"| F["kernels IR,<br/>fused"]
  F -->|"pass tile"| L["kernels IR,<br/>tiled"]
  L -->|"pass warp"| W["kernels IR,<br/>warped"]
  W -->|"scheduleOf"| D["schedule<br/>(plain data)"]
  D -->|"emitCuda"| C["CUDA unit<br/>+ manifest"]
  O -.->|"evaluate (f32)"| M["the meaning:<br/>the oracle"]
```

The compiler uses two IRs, both made with `tk.ir`. The **Tix IR** holds the program itself: each statement and its
expression. The **kernels IR** holds a schedule: which kernels run, in what order, which statements each kernel
computes, and how. The passes on the Tix IR change what is computed. The passes on the kernels IR change only how it
is computed. Keeping the two apart has a practical consequence. The f32 evaluator reads only the Tix IR, so the
meaning of the optimized program is known before any scheduling decision is made. Every schedule, and the CUDA
printed from it, is then compared with that one meaning.

The rest of this section follows the attention program from the corpus through every stage:

<!-- output: cat corpus/attention.tix -->
```text
$ cat corpus/attention.tix
fn attention(q: f32[Q,D], k: f32[K,D], v: f32[K,V]): f32[Q,V] {
  score[i,j] = (sum(d) q[i,d] * k[j,d]) / sqrt(D);
  shift[i] = max(j) score[i,j];
  e[i,j] = exp(score[i,j] - shift[i]);
  z[i] = sum(j) e[i,j];
  weight[i,j] = e[i,j] / z[i];
  out[i,c] = sum(j) weight[i,j] * v[j,c];
  return out;
}
```

### 2.1 Parsing into the Tix IR

The parser builds the Tix IR directly with the toolkit's builder. There is no separate syntax tree. A function of
the Tix IR has three kinds of values: the input tensors (its parameters), one `define` per statement, and a `ret`.
A statement's expression is the tree of values that its `define` uses:

<!-- output: npx tix corpus/attention.tix --print tix -->
```text
$ npx tix corpus/attention.tix --print tix
;; ---- tix (parsed) ----
fn attention(%q, %k, %v) {
  entry:
    %3 = load %q[i0, i2]
    %4 = load %k[i1, i2]
    %5 = mul %3, %4
    %6 = reduce.sum(i2 < D) %5
    %7 = dim D
    %8 = sqrt %7
    %9 = div %6, %8
    %score = define score[i0 < Q, i1 < K] = %9
    %11 = load %score[i3, i4]
    %12 = reduce.max(i4 < K) %11
    %shift = define shift[i3 < Q] = %12
    %14 = load %score[i5, i6]
    %15 = load %shift[i5]
    %16 = sub %14, %15
    %17 = exp %16
    %e = define e[i5 < Q, i6 < K] = %17
    %19 = load %e[i7, i8]
    %20 = reduce.sum(i8 < K) %19
    %z = define z[i7 < Q] = %20
    %22 = load %e[i9, i10]
    %23 = load %z[i9]
    %24 = div %22, %23
    %weight = define weight[i9 < Q, i10 < K] = %24
    %26 = load %weight[i11, i13]
    %27 = load %v[i13, i12]
    %28 = mul %26, %27
    %29 = reduce.sum(i13 < K) %28
    %out = define out[i11 < Q, i12 < V] = %29
    ret %out
}
```

Two decisions in this representation do most of the later work.

- **A load takes the tensor value it reads as its argument.** In `%11 = load %score[i3, i4]`, the argument is
  `%score`, the `define` of `score`. The toolkit keeps every value's list of users, so asking which statements
  read `score` is a lookup on `%score.uses`, and no separate dependence analysis is needed. Inlining and fusion are
  both built on these edges.
- **A reduction's body is the subtree of values below it.** `%6 = reduce.sum(i2 < D) %5` sums `%5` over `i2`,
  where `%5` is the multiply of two loads that are indexed by `i2`. The toolkit has no nested regions, so a
  reduction cannot hold its body as a region of its own. Instead, the binder `i2` is an attribute, and the loads
  below the reduction use it in their indices.

The `score` statement as a graph of values:

```mermaid
flowchart BT
  q["%q (param)"] --> l3["%3 = load q[i0, i2]"]
  k["%k (param)"] --> l4["%4 = load k[i1, i2]"]
  l3 --> m5["%5 = mul"]
  l4 --> m5
  m5 --> r6["%6 = reduce.sum(i2 < D)"]
  d7["%7 = dim D"] --> s8["%8 = sqrt"]
  r6 --> d9["%9 = div"]
  s8 --> d9
  d9 --> def["%score = define score[i0 < Q, i1 < K]"]
  def --> l11["%11 = load score[i3, i4] (in shift)"]
  def --> l14["%14 = load score[i5, i6] (in e)"]
```

The IR is declared once, op by op. A scalar op's spec carries three things: its symbol and precedence, which the
printer uses; its `eval`, the binary32 meaning, which rounds through the context it is given; and its CUDA template,
which the emitter fills in. In `apps/tensor/src/ir.ts`:

<!-- excerpt: src/ir.ts /^const binary = / /^}\);$/ -->
```ts
const binary = (sym: Sym, prec: number, cuda: string, f: (a: number, b: number) => number) => ({
  args: 2 as const,
  sym,
  prec,
  cuda,
  eval: ([a, b]: number[], _: unknown, ctx: EvalCtx) => ctx.round(f(a, b)),
});
```

<!-- excerpt: src/ir.ts /^export const Tix = tk$/ /\.op\('div'/ -->
```ts
export const Tix = tk
  .ir('tix')
  .use(tk.frag.cfg, copying)
  .op('lit', { attrs: { text: 'str' }, eval: (_, { text }, ctx: EvalCtx) => ctx.round(Number(text)), format: v => `lit ${v.attrs.text}` })
  .op('dim', { attrs: { symbol: 'str' }, format: v => `dim ${v.attrs.symbol}` })
  .op('load', {
    args: 1,
    attrs: { indices: 'any' },
    format: v => `load ${v.arg(0).ref}[${fmtIndices(v.attrs.indices)}]`,
  })
  .op('add', binary('+', 1, '__fadd_rn({0}, {1})', (a, b) => a + b))
  .op('sub', binary('-', 1, '__fsub_rn({0}, {1})', (a, b) => a - b))
  .op('mul', binary('*', 2, '__fmul_rn({0}, {1})', (a, b) => a * b))
  .op('div', binary('/', 2, '__fdiv_rn({0}, {1})', (a, b) => a / b))
```

The reductions and `define` carry their structure in attributes:

<!-- excerpt: src/ir.ts /^  \.op\('reduce\.sum', \{$/ /^  \}\);$/ -->
```ts
  .op('reduce.sum', {
    args: 1,
    attrs: { axes: 'any', fused: 'bool?' },
    format: v => `reduce.sum${v.attrs.fused ? '.fused' : ''}(${fmtAxes(v.attrs.axes)}) ${v.arg(0).ref}`,
  })
  .op('reduce.max', {
    args: 1,
    attrs: { axes: 'any' },
    format: v => `reduce.max(${fmtAxes(v.attrs.axes)}) ${v.arg(0).ref}`,
  })
  .op('define', {
    args: 1,
    effect: 'write',
    attrs: { tensor: 'str', axes: 'any', shape: 'any' },
    format: v => `define ${v.attrs.tensor}[${fmtAxes(v.attrs.axes)}] = ${v.arg(0).ref}`,
  });
```

The parser creates a function with `mod.fn`, whose callback receives a builder and the parameter values. Every value
is built through `this.at(token)`, which returns the builder with the token's source position set (`b.loc`). The
position stays with the value through every pass, which is how `--print history` can lead a kernel back to its
source line. In `apps/tensor/src/parser.ts`, a reduction:

<!-- excerpt: src/parser.ts /^      if \(n === 'sum' \|\|/ /^        return n === 'sum'/ -->
```ts
      if (n === 'sum' || (n === 'max' && this.maxBinderList())) {
        const outer = this.scope;
        this.scope = new Map(outer);
        const binders = this.binders();
        this.expect(')');
        const body = this.expr(),
          axes = this.axes(binders);
        this.scope = outer;
        return n === 'sum' ? this.at(t)['reduce.sum'](body, { axes }) : this.at(t)['reduce.max'](body, { axes });
```

Most of the compiler asks for "the statements of this function, in order". That list is a toolkit analysis. The
toolkit caches its result per function and recomputes it after any change to the function. In
`apps/tensor/src/ir.ts`:

<!-- excerpt: src/ir.ts /^\/\*\* A function's statements/ /^export const statements = / -->
```ts
/** A function's statements, in order: an analysis, cached until the function changes. */
export const statementsOf = tk.analysis('tix.statements', (fn: TixFn): Statement[] =>
  fn.values('define').map(def => ({
    name: def.attrs.tensor,
    shape: def.attrs.shape,
    axes: def.attrs.axes,
    expr: def.arg(0),
    def,
  })),
);
export const statements = (fn: TixFn) => fn.get(statementsOf);
```

### 2.2 Passes on the Tix IR

Five passes rewrite the program. Two of them, `inline` and `split-max`, keep the meaning exactly. The other three
change the rounding, so section 4 checks them against an error bound instead of bit for bit.

| Pass | What it does | Why | Meaning |
|---|---|---|---|
| `inline` | Substitutes a pointwise statement that is read exactly once into its reader. | Avoids writing and reading a tensor through global memory. | exact |
| `split-sum` | Turns `sum(k)` over one extent into a sum over blocks of 4 of a sum over each block's lanes. | Exposes parallelism inside a sum. | changes rounding |
| `split-k:W` / `split-max:W` | The same split with width W, of sums or of maxes, optionally of named statements only (`split-k:4:z`). | Lets a contraction compute its chunks in parallel and fold them in order. | `split-k` changes rounding; `split-max` is exact |
| `contract` | Turns `x*y + z` and `z + x*y` into `fma(x, y, z)`, and a sum of products into a fused sum, which rounds once per term. | Gives fewer roundings and lets the GPU use FMA. | changes rounding |

`--print passes` applies the passes one at a time. For each one, it prints the toolkit's diff of what the pass did
(`mod.diff(snapshot)`, counted by rule) and the function afterwards in Tix notation. `--check` runs each pass's
check on the sample inputs (section 4):

<!-- output: npx tix corpus/attention.tix --pass inline --pass split-sum --pass contract --print passes --check 2>&1 -->
```text
$ npx tix corpus/attention.tix --pass inline --pass split-sum --pass contract --print passes --check 2>&1
;; ---- pass inline ----
attention  29 -> 27 values
  inline: create 3, replace 1, erase 4

fn attention(q: f32[Q, D], k: f32[K, D], v: f32[K, V]): f32[Q, V] {
  score[i0, i1]: f32[Q, K] = (sum(i2) q[i0, i2] * k[i1, i2]) / sqrt(D);
  shift[i3]: f32[Q] = max(i4) score[i3, i4];
  e[i5, i6]: f32[Q, K] = exp(score[i5, i6] - shift[i5]);
  z[i7]: f32[Q] = sum(i8) e[i7, i8];
  out[i11, i12]: f32[Q, V] = sum(i13) e[i11, i13] / z[i11] * v[i13, i12];
  return out;
}

;; ---- pass split-sum ----
attention  27 -> 30 values
  split-sum: split-sum: create 15, replace 3
  dce: erase 9

fn attention(q: f32[Q, D], k: f32[K, D], v: f32[K, V]): f32[Q, V] {
  score[i0, i1]: f32[Q, K] = (sum(i2/block < ceil(D / 4)) sum(i2/lane < min(4, D - 4*i2/block)) q[i0, 4*i2/block + i2/lane] * k[i1, 4*i2/block + i2/lane]) / sqrt(D);
  shift[i3]: f32[Q] = max(i4) score[i3, i4];
  e[i5, i6]: f32[Q, K] = exp(score[i5, i6] - shift[i5]);
  z[i7]: f32[Q] = sum(i8/block < ceil(K / 4)) sum(i8/lane < min(4, K - 4*i8/block)) e[i7, 4*i8/block + i8/lane];
  out[i11, i12]: f32[Q, V] = sum(i13/block < ceil(K / 4)) sum(i13/lane < min(4, K - 4*i13/block)) e[i11, 4*i13/block + i13/lane] / z[i11] * v[4*i13/block + i13/lane, i12];
  return out;
}

;; ---- pass contract ----
attention  30 -> 30 values
  contract: fused-sum: create 2, replace 2

fn attention(q: f32[Q, D], k: f32[K, D], v: f32[K, V]): f32[Q, V] {
  score[i0, i1]: f32[Q, K] = (sum(i2/block < ceil(D / 4)) sum.fused(i2/lane < min(4, D - 4*i2/block)) q[i0, 4*i2/block + i2/lane] * k[i1, 4*i2/block + i2/lane]) / sqrt(D);
  shift[i3]: f32[Q] = max(i4) score[i3, i4];
  e[i5, i6]: f32[Q, K] = exp(score[i5, i6] - shift[i5]);
  z[i7]: f32[Q] = sum(i8/block < ceil(K / 4)) sum(i8/lane < min(4, K - 4*i8/block)) e[i7, 4*i8/block + i8/lane];
  out[i11, i12]: f32[Q, V] = sum(i13/block < ceil(K / 4)) sum.fused(i13/lane < min(4, K - 4*i13/block)) e[i11, 4*i13/block + i13/lane] / z[i11] * v[4*i13/block + i13/lane, i12];
  return out;
}

tix: inline (exact): agrees on 40 cases
tix: split-sum (tolerance): agrees on 30 cases
tix: contract (tolerance): agrees on 30 cases
```

What each pass did:

- **`inline`** substituted `weight`, which is pointwise and read once, into `out`. The diff counts what that took:
  three values created by copying the expression, one load replaced, and four values erased (the old `define` and
  its expression).
- **`split-sum`** rewrote the three one-axis sums. `shift`'s max is not a sum, so it was left alone. The new axes
  are named after the old one: `i8/block` ranges over `ceil(K / 4)` blocks, and `i8/lane` over the `min(4, K -
  4*i8/block)` lanes of each block, so the last block may be partial. `dce` then erased the nine values the rewrite
  left unused.
- **`contract`** marked the two inner lane sums whose body is a product as `sum.fused`. In such a sum, each term is
  added with one rounding (`fma(x, y, acc)`) instead of two. Attention has no `x*y + z` outside a sum.
  `layernorm`'s last statement has one:

<!-- output: npx tix corpus/layernorm.tix --pass contract --print notation -->
```text
$ npx tix corpus/layernorm.tix --pass contract --print notation
;; ---- notation (contract) ----
fn layernorm(x: f32[N, D], gamma: f32[D], beta: f32[D], eps: f32[1]): f32[N, D] {
  mean[i0]: f32[N] = (sum(i1) x[i0, i1]) / D;
  centered[i2, i3]: f32[N, D] = x[i2, i3] - mean[i2];
  variance[i4]: f32[N] = (sum.fused(i5) centered[i4, i5] * centered[i4, i5]) / D;
  y[i6, i7]: f32[N, D] = fma(centered[i6, i7] / sqrt(variance[i6] + eps[0]), gamma[i7], beta[i7]);
  return y;
}
```

`inline` is a plain pass written with `.run`. It finds a candidate statement and replaces the load that reads it
with a copy of the statement's expression, with the indices substituted: `copyExpr` is a builder method that the
app adds to the IR through a fragment. Then it erases the statement. In `apps/tensor/src/passes.ts`:

<!-- excerpt: src/passes.ts /^export const inline = tk$/ /^  \}\);$/ -->
```ts
export const inline = tk
  .pass('inline')
  .doc({ summary: 'substitute a pointwise statement read once into its reader' })
  .run(fn => {
    const f = fn as TixFn;
    const result = metaOf(f).result;
    for (let i = 0; ; i++) {
      const all = statements(f);
      if (i >= all.length) break;
      const p = all[i];
      if (p.name === result) continue;
      let pointwise = true;
      visit(p.expr, e => {
        if (isReduce(e)) pointwise = false;
      });
      if (!pointwise || p.def.uses.length !== 1) continue;
      const read = p.def.uses[0];
      const subst = new Map(p.axes.map((a, k) => [a.id, read.attrs.indices[k]]));
      read.replaceWith(b => b.copyExpr(p.expr, subst));
      const dead: AnyValue[] = [p.def];
      visit(p.expr, e => void dead.push(e));
      f.eraseAll(dead as any);
      i--;
    }
  });
```

The splits and `contract` are toolkit rule sets: a pattern over op names, a condition and a replacement. A pattern
can bind an attribute only for an op that has exactly one attribute, and a reduction has two (its axes and its
`fused` mark). The rules therefore need the matched value itself. This compiler added that to the toolkit (commit
`08752d5`): `.when` and `.to` receive the matched value as their last argument. The split rule reads the
reduction's axes from it, and refuses a reduction that is already fused or already split. In
`apps/tensor/src/passes.ts`:

<!-- excerpt: src/passes.ts /^  return tk$/ /^    \}\);$/ -->
```ts
  return tk
    .rules(name, Tix)
    .rule(name)
    .match(`${kind}(body)`)
    .when((_, v) => {
      const axes = v.attrs.axes as Axis[];
      // a fused sum is another operator (the workbench's IRWB-078-A): splitting it would drop the mark
      if (axes.length !== 1 || axes[0].extent.kind !== 'dim' || v.attrs.fused) return false;
      const s = statementOf(v);
      return s !== undefined && (!only || only.includes(s));
    })
    .to(({ body }, b, v) => {
      const [{ id, extent }] = v.attrs.axes as Axis[];
      const { dim } = extent;
      const chunk = `${id}/${chunkTag}`,
        lane = `${id}/${laneTag}`;
      const copy = b.copyExpr(body, new Map([[id, add(variable(lane), variable(chunk), w)]]));
      const widthField = width === undefined ? {} : { width };
      const inner = b[kind](copy, { axes: [{ id: lane, extent: { kind: 'tail', dim, block: chunk, ...widthField } }] });
      return b[kind](inner, {
        axes: [{ id: chunk, extent: { kind: 'blocks', dim, rounding: 'ceil', ...widthField } }],
      });
    });
```

<!-- excerpt: src/passes.ts /^export const contractRules = tk$/ /^  \.to\(\(_, b, v\)/ -->
```ts
export const contractRules = tk
  .rules('contract', Tix)
  .rule('fma-add')
  .match('add(mul(x, y), z)')
  .to(({ x, y, z }, b) => b.fma(x, y, z))
  .rule('fma-add-right')
  .match('add(z, mul(x, y))')
  .to(({ x, y, z }, b) => b.fma(x, y, z))
  .rule('fused-sum')
  .match('reduce.sum(mul(x, y))')
  .when((_, v) => v.is('reduce.sum') && !v.fused)
  .to((_, b, v) => (v.is('reduce.sum') ? b['reduce.sum'](v.arg(0), { axes: v.axes, fused: true }) : null));
```

### 2.3 Scheduling: the kernels IR

A schedule is a function of the second IR. It has the Tix function's parameters, one value per CUDA kernel in
launch order, and one `out` value per tensor a kernel stores to global memory. A kernel's arguments are the tensors
it reads from global memory. Its attributes say which statements it computes (its fusion group) and how. In
`apps/tensor/src/schedule.ts`:

<!-- excerpt: src/schedule.ts /^export const Kernels = tk$/ /^  \}\)$/ -->
```ts
export const Kernels = tk
  .ir('kernels')
  .use(tk.frag.cfg)
  .op('pointwise', {
    args: '*',
    effect: 'launch',
    attrs: { group: 'any', warp: 'bool?' },
    format: v => `pointwise ${groupText(v)} reads ${readsText(v)}`,
  })
```

A `rows` kernel and a `contraction` kernel are declared the same way, and `out` takes one argument. The schedule
starts as one `pointwise` kernel per statement. Three passes then change it: `fuse`, `tile` and `warp`. Each pass
runs on a clone of the previous stage's module, so every stage can be printed. Here are the first two stages of
attention:

<!-- output: npx tix corpus/attention.tix --print unfused,fused -->
```text
$ npx tix corpus/attention.tix --print unfused,fused
;; ---- unfused (attention) ----
fn attention(%q, %k, %v) {
  entry:
    %k0 = pointwise [score] depth 2 reads %q, %k
    %score = out %k0 score
    %k1 = pointwise [shift] depth 1 reads %score
    %shift = out %k1 shift
    %k2 = pointwise [e] depth 2 reads %score, %shift
    %e = out %k2 e
    %k3 = pointwise [z] depth 1 reads %e
    %z = out %k3 z
    %k4 = pointwise [weight] depth 2 reads %e, %z
    %weight = out %k4 weight
    %k5 = pointwise [out] depth 2 reads %weight, %v
    %out = out %k5 out
    ret %out
}

;; ---- fused (attention) ----
fn attention(%q, %k, %v) {
  entry:
    %k0 = pointwise [score] depth 2 reads %q, %k
    %score = out %k0 score
    %k1 = rows [shift, e, z, weight] depth 1 gated stores weight reads %score
    %weight = out %k1 weight
    %k2 = pointwise [out] depth 2 reads %weight, %v
    %out = out %k2 out
    ret %out
}
```

**Fusion** puts statements in one kernel when that saves a round trip through global memory. `shift`, `e`, `z` and
`weight` all have rows indexed by `i` (one row per query), so they fuse into a `rows` kernel: one GPU block per row.
The members run one after another inside the block, separated by barriers, and the row of `score` is staged in a
buffer. The greedy grouping alone would put all six statements into that one block-mode kernel. `score` and `out`
are tileable contractions, sums of the product of two loads, and the workbench measured tiled kernels to be faster
for them than one block per row. `chooseFusion` therefore refuses block mode for a tileable contraction and groups
again, which leaves `score` and `out` in kernels of their own.

The `fuse` pass builds each new kernel with a builder placed before the first old kernel it replaces
(`f.builder(value)`). It then moves the uses of each old `out` to the new one (`replaceUses`), and erases the old
kernels and outs together (`eraseAll`). In `apps/tensor/src/schedule.ts`:

<!-- excerpt: src/schedule.ts /^export function fusePass/ /^  \}\);$/ -->
```ts
export function fusePass(tix: TixFn, choice: FusionChoice) {
  return tk.pass('fuse').doc({ summary: 'group the statements into kernels as the fusion plan says' }).run(fn => {
    const f = fn as KernelsFn;
    if (f.values('contraction').length) throw Error('fuse: a contraction kernel is already scheduled');
    const plan: FusionPlan = fusionPlan(tix, choice);
    const old = kernelValues(f);
    const oldOuts = f.values('out');
    const tensors = new Map<string, AnyValue>(f.params.map(p => [p.name!, p]));
    const kernelOf = new Map<string, AnyValue>();
    for (const k of old) for (const n of (k.attrs.group as FusionGroup).statements) kernelOf.set(n, k);
    for (const group of plan.groups) {
      const b = f.builder(kernelOf.get(group.statements[0])! as any);
      buildGroups(b, tix, [group], tensors);
    }
    for (const o of oldOuts) {
      const now = tensors.get(o.attrs.tensor);
      if (now && now !== o) o.replaceUses(now as any);
    }
    f.eraseAll([...old, ...oldOuts] as any);
  });
```

**Tiling** replaces each pointwise kernel whose statement is a tileable contraction with a `contraction` kernel
(`replaceWith`). A contraction has dims `m` (output axes that only the first operand reads), `n` (output axes that
only the second operand reads), `b` (output axes both operands read) and `r` (the reduction axes). It gets four
variants, each a loop nest over those dims, and a launch rule. `--print schedule` describes the result:

<!-- output: npx tix corpus/attention.tix --print schedule -->
```text
$ npx tix corpus/attention.tix --print schedule
;; ---- schedule (attention) ----
k0: contraction [score] reads q, k, stores score
  contraction score: m=(i0) n=(i1) b=() r=(i2)
  variant 0: b.0 thread, m.0 thread, n.0 thread, r.0 serial
  variant 1: b.0 block.z, m.0 block.y, n.0 block.x, m.1 thread.y x16, n.1 thread.x x16, r.0 serial, r.1 unroll x8, m.2 unroll x8, n.2 unroll x4; m tile staged at r.0 (fast r), n tile staged at r.0 (fast r)
  variant 2: b.0 block.z, m.0 block.y, n.0 block.x, m.1 thread.y x8, n.1 thread.x x8, r.0 serial, r.1 unroll x8, m.2 unroll x4, n.2 unroll x4; m tile staged at r.0 (fast r), n tile staged at r.0 (fast r)
  variant 3: b.0 block.z, m.0 block.y, n.0 block.x, m.1 thread.y x16, n.1 thread.x x16, r.0 serial, r.1 unroll x8, m.2 unroll x2, n.2 unroll x2; m tile staged at r.0 (fast r), n tile staged at r.0 (fast r)
  launch: variant 1 if blocks >= 16 per SM; variant 2 if blocks >= 2 per SM and terms >= 256; variant 3 if blocks >= 1 per SM; else variant 0
k1: rows [shift, e, z, weight] reads score, stores weight
  - one block per point of [Q] instead of one thread per element; the members run in order, separated by barriers, each element by one thread
  - thread 0 computes shift (one element per row) in the meaning's order
  - thread 0 computes z (one element per row) in the meaning's order
  - rows of score are staged in the row buffer
  - e is written over the row of score
  gate: fused if the longest row >= 96 or the grid <= 1024 blocks; else the members one by one
k2: contraction [out] reads weight, v, stores out
  contraction out: m=(i11) n=(i12) b=() r=(i13)
  variant 0: b.0 thread, m.0 thread, n.0 thread, r.0 serial
  variant 1: b.0 block.z, m.0 block.y, n.0 block.x, m.1 thread.y x16, n.1 thread.x x16, r.0 serial, r.1 unroll x8, m.2 unroll x8, n.2 unroll x4; m tile staged at r.0 (fast r), n tile staged at r.0 (fast n)
  variant 2: b.0 block.z, m.0 block.y, n.0 block.x, m.1 thread.y x8, n.1 thread.x x8, r.0 serial, r.1 unroll x8, m.2 unroll x4, n.2 unroll x4; m tile staged at r.0 (fast r), n tile staged at r.0 (fast n)
  variant 3: b.0 block.z, m.0 block.y, n.0 block.x, m.1 thread.y x16, n.1 thread.x x16, r.0 serial, r.1 unroll x8, m.2 unroll x2, n.2 unroll x2; m tile staged at r.0 (fast r), n tile staged at r.0 (fast n)
  launch: variant 1 if blocks >= 16 per SM; variant 2 if blocks >= 2 per SM and terms >= 256; variant 3 if blocks >= 1 per SM; else variant 0
```

A loop nest is read outermost first. Each loop is `dim.level`, bound to a GPU index, a serial loop, or an unrolled
loop of fixed length. Variant 1, for example, is a 128×64 output tile per block. Its 16×16 threads each compute 8×4
outputs, and `r` advances 8 terms at a time while both operand tiles are staged in shared memory. Variant 0 is the
plain kernel of the opening example. The launch rule picks the first variant whose condition holds for the actual
sizes: large problems get the large tile, and small ones the plain kernel.

Before the tile pass accepts a plan, it checks it. Every variant must keep each output's accumulation order, because
of the rule in section 1: a nest that binds `r` to threads, or puts `r.1` outside `r.0`, would reassociate the sum,
and the pass refuses it. The check works on dependence directions and strip-mining over the four dims, in
`accumulationViolation`. It also checks that the bindings fit, that the tiles fit in shared memory, and that the
launch rule covers every case. The replacement itself is one call. In `apps/tensor/src/schedule.ts`:

<!-- excerpt: src/schedule.ts /^      const \{ statement, form, k \} = found;$/ /^      \);$/ -->
```ts
      const { statement, form, k } = found;
      k.replaceWith((b: any) =>
        b.contraction(...k.args, {
          group: k.attrs.group,
          contraction: statement,
          dims: form.dims,
          operands: form.operands,
          variants: entry.variants.map(v => ({ loops: v.loops.map(l => ({ ...l })), stages: v.stages.map(s => ({ ...s })) })),
          select: entry.select.map(a => ({ ...a })),
          ...(form.split && { split: { chunk: form.split.chunk, fold: 'serial' as const } }),
        }),
      );
```

**Warp lanes** are for split reductions. After `split-k` and `split-max`, a reduction is a sum over chunks of a sum
over lanes. A kernel that computes one such statement alone can then give each output element a warp of 32 threads:
lane `t` computes chunk `t`'s partial, and the partials are folded in chunk order, so the order of the terms is
kept. With `--split`, a split sum is also a tileable contraction, whose chunks become a batch dim and are folded by
a second kernel. Unfused, attention shows both:

<!-- output: npx tix corpus/attention.tix --pass split-k:4 --pass split-max:4 --split --fusion unfused --print schedule | grep -v '^  variant' -->
```text
$ npx tix corpus/attention.tix --pass split-k:4 --pass split-max:4 --split --fusion unfused --print schedule | grep -v '^  variant'
;; ---- schedule (attention) ----
k0: contraction [score] reads q, k, stores score
  contraction score: m=(i0) n=(i1) b=(i2/chunk) r=(i2/lane), split: chunk i2/chunk folded in order
  launch: variant 1 if blocks >= 16 per SM; variant 2 if blocks >= 2 per SM and terms >= 64; variant 3 if blocks >= 1 per SM; else variant 0
k1: pointwise (one warp per element) [shift] reads score, stores shift
k2: pointwise [e] reads score, shift, stores e
k3: pointwise (one warp per element) [z] reads e, stores z
k4: pointwise [weight] reads e, z, stores weight
k5: contraction [out] reads weight, v, stores out
  contraction out: m=(i11) n=(i12) b=(i13/chunk) r=(i13/lane), split: chunk i13/chunk folded in order
  launch: variant 1 if blocks >= 16 per SM; variant 2 if blocks >= 2 per SM and terms >= 64; variant 3 if blocks >= 1 per SM; else variant 0
```

The warp pass checks that each kernel it names qualifies, then sets an attribute. In `apps/tensor/src/schedule.ts`:

<!-- excerpt: src/schedule.ts /^export function warpPass/ /^  \}\);$/ -->
```ts
export function warpPass(tix: TixFn, kernels: readonly string[]) {
  return tk.pass('warp').doc({ summary: 'one warp per element for the split reductions of the named kernels' }).run(fn => {
    const f = fn as KernelsFn;
    for (const name of kernels) {
      const why = warpViolation(f, tix, name);
      if (why) throw Error(`warp: ${why}`);
      kernelValues(f)
        .find(x => (x.attrs.group as FusionGroup).kernel === name)!
        .setAttr('warp', true);
    }
  });
```

The decisions are kept apart from the passes that apply them. `strategy.ts` holds the rules that make each plan
(`chooseFusion`, `chooseLoops`, `chooseWarps`, the tile sizes and the launch rule). A `SchedulePlan` chooses, for
each decision, the rule or an alternative. Each pass runs on a clone, and each stage is kept. In
`apps/tensor/src/strategy.ts`:

<!-- excerpt: src/strategy.ts /^export function schedule\(/ /^}$/ -->
```ts
export function schedule(tix: TixFn, plan: SchedulePlan = {}): Scheduled {
  const { fusion = 'rule', loops = 'rule', split = false, warps = split ? 'rule' : 'none' } = plan;
  const start = unfused(tix);
  const choice = fusion === 'rule' ? chooseFusion(tix, { split }) : fusion === 'unfused' ? unfusedChoice(tix) : fusion;
  if (typeof fusion === 'object') {
    const ok = fusionEligible(tix, fusion);
    if (!ok.ok) throw Error('fusion plan: ' + ok.reason);
  }
  const fused = start.clone().apply(fusePass(tix, choice));
  const tiled = loops === 'rule' ? fused.clone().apply(tilePass(tix, chooseLoops(fused, tix, { split }))) : fused;
  const warped = warps === 'rule' ? tiled.clone().apply(warpPass(tix, chooseWarps(tiled, tix))) : tiled;
  return { unfused: start, fused, tiled, warped };
}
```

Because the passes are toolkit mutations, every kernel value records which pass made it, and its trace follows the
value through the clones. `--print history` prints the trace of each value of the final schedule. A row lists the
value as it is now, the value it replaced, and the pass that made each:

<!-- output: npx tix corpus/attention.tix --print history -->
```text
$ npx tix corpus/attention.tix --print history
;; ---- history of the kernels ----
kernels %k0 = contraction [score] depth 2 of score b=() m=(i0) n=(i1) r=(i2) 4 variants reads %q, %k   tile
kernels %k0 = pointwise [score] depth 2 reads %q, %k                                                   fuse
kernels %score = out %k0 score   fuse
kernels %k1 = rows [shift, e, z, weight] depth 1 gated stores weight reads %score   fuse
kernels %weight = out %k1 weight   fuse
kernels %k2 = contraction [out] depth 2 of out b=() m=(i11) n=(i12) r=(i13) 4 variants reads %weight, %v   tile
kernels %k2 = pointwise [out] depth 2 reads %weight, %v                                                    fuse
kernels %out = out %k2 out   fuse
kernels ret %out
```

### 2.4 Printing CUDA

The emitter turns a schedule into the translation unit: the fixed support code, one `__global__` function per
kernel, a `run_case` host function that launches the kernels in order, and `main`. The kernels of attention:

<!-- output: npx tix corpus/attention.tix | grep -E '^// k[0-9]|^__global__|^template <int' | cut -c1-140 -->
```text
$ npx tix corpus/attention.tix | grep -E '^// k[0-9]|^__global__|^template <int' | cut -c1-140
// k0: score; contraction score, m = (i0), n = (i1), b = (), r = (i2); variants plain, 128x64x8/8x4, 32x32x8/4x4, 32x32x8/2x2
template <int V>
__global__ void __launch_bounds__(V == 1 ? 256 : V == 2 ? 64 : V == 3 ? 256 : 256) k0(I d0, I d1, I d2, I d3, const float* t0, const float* 
// k1: shift, e, z, weight; one block per point of [Q] instead of one thread per element; the members run in order, separated by barriers, e
template <int Mode>
__global__ void k1(I d0, I d1, I d2, I d3, const float* t3, float* t4, float* t5, float* t6, float* t7, float* scratch, U count) {
// k2: out; contraction out, m = (i11), n = (i12), b = (), r = (i13); variants plain, 128x64x8/8x4, 32x32x8/4x4, 32x32x8/2x2
template <int V>
__global__ void __launch_bounds__(V == 1 ? 256 : V == 2 ? 64 : V == 3 ? 256 : 256) k2(I d0, I d1, I d2, I d3, const float* t7, const float*
```

A contraction kernel is a template over the variant `V`, with one `if constexpr` branch per loop nest. Here is the
inner loop of variant 1 of `k0`, after both operand tiles are in shared memory (`As`, `Bs`), and its epilogue, the
`/ sqrt(D)` of the `score` statement, applied to each finished accumulator. The additions are still
`__fadd_rn(acc, __fmul_rn(a, b))`, one output's terms in order:

<!-- output: npx tix corpus/attention.tix | sed -n '/if constexpr (V == 1)/,/if constexpr (V == 2)/{p;/if constexpr (V == 2)/q}' | sed -n '/^        __syncthreads();$/,/^          t3\[/p' -->
```cuda
$ npx tix corpus/attention.tix | sed -n '/if constexpr (V == 1)/,/if constexpr (V == 2)/{p;/if constexpr (V == 2)/q}' | sed -n '/^        __syncthreads();$/,/^          t3\[/p'
        __syncthreads();
        #pragma unroll
        for (int kk = 0; kk < BK; ++kk) {
          float a[TM], b[TN];
          #pragma unroll
          for (int q = 0; q < 8; q += 4) *reinterpret_cast<float4*>(&a[q]) = *reinterpret_cast<const float4*>(&As[kk][ty * TM + q]);
          #pragma unroll
          for (int q = 0; q < 4; q += 4) *reinterpret_cast<float4*>(&b[q]) = *reinterpret_cast<const float4*>(&Bs[kk][tx * TN + q]);
          #pragma unroll
          for (int i = 0; i < TM; ++i)
          #pragma unroll
            for (int j = 0; j < TN; ++j) acc[i][j] = __fadd_rn(acc[i][j], __fmul_rn(a[i], b[j]));
        }
        __syncthreads();
      }
      #pragma unroll
      for (int i = 0; i < TM; ++i)
      #pragma unroll
        for (int j = 0; j < TN; ++j) {
          const U m = m0 + ty * TM + i, n = n0 + tx * TN + j;
          if (m >= extent_m || n >= extent_n) continue;
          const I om0 = static_cast<I>(m);
          const I on0 = static_cast<I>(n);
          const I o0 = om0;
          const I o1 = on0;
          float v0 = __fsqrt_rn(__ll2float_rn(d1));
          float v1 = __fdiv_rn(acc[i][j], v0);
          t3[((o0) * (d2) + (o1))] = v1;
```

The host evaluates the launch rules at run time. The contraction's rule picks a variant from the grid size and the
number of SMs. The rows kernel's gate decides between the fused kernel and its members one by one. `--variant=N`
and `--gate=fused|unfused` force either rule, which the GPU check uses to run every variant:

<!-- output: npx tix corpus/attention.tix | grep -E 'const int variant_k0 =|const bool fused_k1 =' -->
```text
$ npx tix corpus/attention.tix | grep -E 'const int variant_k0 =|const bool fused_k1 ='
  const int variant_k0 = variant_mode >= 0 && variant_mode < 4 && (variant_mode == 0 || (variant_mode == 1 && fits_k0_1) || (variant_mode == 2 && fits_k0_2) || (variant_mode == 3 && fits_k0_3)) ? variant_mode : fits_k0_1 && blocks_k0_1 >= 16ULL * sm_count ? 1 : fits_k0_2 && blocks_k0_2 >= 2ULL * sm_count && extent_r_k0 >= 256ULL ? 2 : fits_k0_3 && blocks_k0_3 >= 1ULL * sm_count ? 3 : 0;
  const bool fused_k1 = gate_mode ? gate_mode == 1 : (longest_k1 >= 96 || grid_k1 <= 1024);
```

The scalar code of every kernel comes from one tree walk over the Tix IR values. A scalar op is printed by filling
in its CUDA template from the op spec. In `apps/tensor/src/cuda.ts`:

<!-- excerpt: src/cuda.ts /^  function scalar\(e: AnyValue\): string \{$/ /^    if \(isScalar\(e\)\)/ -->
```ts
  function scalar(e: AnyValue): string {
    switch (e.kind) {
      case 'lit':
        return literal(e.attrs.text);
      case 'dim':
        return `__ll2float_rn(${dimensions.get(e.attrs.symbol)!})`;
      case 'load':
        return load(e, offset);
    }
    if (isScalar(e)) return temporary(instantiate(e.spec.cuda as string, e.args.map(scalar)));
```

### 2.5 The pipeline as a stage graph

The stages are nodes of a toolkit stage graph. `g.get('cuda')` computes only the nodes it needs, and each node at
most once. `g.set('options', …)` recomputes only the nodes that depend on the options, so the parse is kept when
the passes or the schedule change. The CLI and the tests both call `compile`. In `apps/tensor/src/index.ts`:

<!-- excerpt: src/index.ts /^export function compile/ /^}$/ -->
```ts
export function compile(source: string, options: CompileOptions = {}, file = 'tix') {
  return tk
    .graph('tix')
    .node('source', () => source)
    .node('options', () => options)
    .node('parsed', ['source'], s => parse(s, file))
    .node('optimized', ['parsed', 'options'], (m, o) => optimize(m, o.passes ?? []))
    .node('fn', ['optimized', 'options'], (m, o): TixFn => (o.fn ? m.fn(o.fn) : m.fns[0]))
    .node('scheduled', ['fn', 'options'], (f, o) => schedule(f, o.plan ?? {}))
    .node('schedule', ['scheduled', 'fn'], (s, f) => scheduleOf(s.warped.fn(f.name), f))
    .node('cuda', ['schedule'], s => emitCuda(s));
}
```

## 3. The toolkit in this compiler

| Toolkit feature | Where this compiler uses it |
|---|---|
| `tk.ir(name).use(…).op(…)` with `attrs`, `format`, `eval` and extra spec fields | `Tix` in `src/ir.ts` (the program, with each op's meaning and CUDA template); `Kernels` in `src/schedule.ts` (the schedule) |
| `tk.frag.cfg` | Both IRs: parameters, `ret` |
| `tk.fragment(…).builder({…})` | `copying` in `src/ir.ts`: `b.copyExpr(e, subst)`, used by `inline` and the split rules |
| `mod.fn`, the builder, `b.loc`, `v.named`, `f.meta` | `src/parser.ts`: parsing builds the IR directly; the tensor signature goes in `meta` |
| Use lists (`v.uses`) | `inline` (single-use test), `statementOf` in `src/passes.ts`, fusion's producer/consumer edges |
| `tk.analysis` | `statementsOf` in `src/ir.ts` |
| `tk.pass(…).run` | `inline` (`src/passes.ts`); `fusePass`, `tilePass`, `warpPass` (`src/schedule.ts`) |
| `tk.rules(…).rule().match().when().to()` with the matched value | `splitRules`, `contractRules` (`src/passes.ts`) |
| `tk.seq`, `tk.std.dce` | Each rule pass is followed by dead-code elimination (`splitSum`, `splitPass`, `contract`) |
| `f.builder(value)`, `replaceUses`, `replaceWith`, `setAttr`, `eraseAll` | The scheduling passes (`src/schedule.ts`) |
| `mod.clone()`, `mod.apply(pass)` | `optimize` (`src/passes.ts`); each scheduling stage (`schedule` in `src/strategy.ts`) |
| `mod.snapshot()`, `mod.diff(snapshot)` | `--print passes` (`bin/tix.ts`) |
| `v.trace()` | `--print history` (`bin/tix.ts`) |
| `tk.graph(…).node(…)`, `get`, `set`, `runs` | `compile` in `src/index.ts`; the recompute test in `test/schedule.test.ts` |
| The checks mode, `TK_CHECKS=1` (a misspelled member, a stale analysis result or an analysis read a pass did not declare throws at once) | `npm test` runs the whole suite with it |
| `ValueOf`, `FnOf`, `ModuleOf`, `ValueOfBuilder`, `BuilderOfIR` | The app's types (`TixValue`, `TixFn`, `KernelsFn`, …) |

### Where the toolkit did not fit

The toolkit did not fit in three places. Each is a fact about what the toolkit does today, so this section doubles
as feedback for it.

**Evaluation of reductions.** An op's `eval` receives its arguments already evaluated, once. A reduction must
evaluate its body once per point of its axes, with the binders set, and the toolkit has no regions in which to
express a body that is evaluated repeatedly. `IR.eval` and `mod.run` therefore cannot run a Tix function.
`src/evaluate.ts` walks the expression trees itself. It handles reads, binders, reductions, fused sums and error
bounds, and it calls only the scalar ops' `eval` lambdas from the spec, which keeps one definition of each
operator's meaning. A toolkit facility for an op whose argument is evaluated in a loop it controls would let the
evaluator be an `eval`.

**Printing CUDA with `tk.lower`.** `tk.lower` lowers one value at a time, its arguments first, each value to one
value. CUDA for a kernel is written from the outside in: the loop header comes before the loop body, and a
reduction's accumulator before its loop. A fused kernel also prints the same expression in several places (its
block-mode body, and each member's fallback in the gate's other branch), and one fusion group of several statements
becomes one kernel. `src/cuda.ts` is therefore plain code over the IR values, and it reads each op's template from
its spec. `tk.lower` would need top-down generation, and a lowering that is not one-to-one, to express this.

**`scheduleOf`.** The emitter reads the schedule as plain data (`Schedule`: the Tix function and a list of
`ScheduleKernel` records), not as kernels-IR values. The data matches what the workbench's emitter read, which let
the emitter be ported line for line and compared byte for byte. The boundary is the function `scheduleOf` in
`src/schedule.ts`, which converts the kernel values into those records. With a top-down lowering in the toolkit,
the emitter could read the values directly, and this conversion would go away.

## 4. Checking the output

The compiler is checked at three points, and each check answers a different question.

**Do the passes keep the meaning?** The meaning of a function is its f32 evaluation (`src/evaluate.ts`). A pass that
keeps the meaning exactly (`inline`, `split-max`) must give the revision before it bit for bit, on sample inputs:

- every shape symbol set to 1, 3, 4 and 7;
- all symbols different;
- all symbols 0, and each symbol 0 with the others 3;
- for each of those shapes, signed, positive, half-ulp and all-zero data.

NaN is compared as a class. JavaScript does not preserve a NaN's sign and payload through stores and arithmetic,
and the language does not specify them. A pass that changes rounding (`split-sum`, `split-k`, `contract`) is
compared with the origin's binary64 evaluation instead. It must stay within the running error bound, which the
evaluator computes per element and which holds for every f32 evaluation of the origin with its sums in any order.
`--check` runs these checks for the passes on the command line. `test/passes.test.ts` runs them on every corpus
program.

**Is the CUDA the workbench's?** The compiler is a port of the Tix compiler in the compiler-workbench, whose CUDA had
been checked on the GPU. The port prints the same text for the same input. `test/reference.test.ts` compiles 120
units: the 6 corpus programs and the 6 functions of `corpus/schedule-features.tix`, each in 10 configurations of
passes and schedule plans. For every unit, the sha256 and length of the CUDA source, the kernel manifest and the
optimized module all equal the workbench's. The expected values are in `test/fixtures/reference.json`, which
CTK-004's scripts 01 and 02 made from the workbench's own output. This check runs in `npm test` and needs no network:

<!-- output: npm test 2>&1 | grep -E '^ℹ (tests|pass|fail) ' -->
```text
$ npm test 2>&1 | grep -E '^ℹ (tests|pass|fail) '
ℹ tests 31
ℹ pass 31
ℹ fail 0
```

**Does the GPU compute the meaning?** `src/remote.ts` compiles a unit with nvcc on a GPU machine over ssh, runs it on
the sample cases, and reads the results back. `checkCuda` runs every case in every mode of the unit's launch rules:
each contraction variant forced in turn, paired alternately with the two sides of the gate when the unit has one.
It compares each result with the f32 evaluation of the optimized function, bit for bit. Bit-exact results are
possible because the emitted arithmetic rounds exactly as the language does:

- every operation uses an explicit round-to-nearest intrinsic;
- `exp`, `log` and `tanh` are computed in double and then rounded;
- `minmax` implements the IEEE `maximum` and `minimum`;
- `__fmaf_rn` appears only where `contract` placed an `fma` or a fused sum.

NaN is again compared as a class. The GPU and V8 produce different NaN bit patterns: the workbench recorded `sqrt`
of -2^-149 giving 0x7fffffff on the GPU and 0xffc00000 in V8.

From `apps/tensor`, one program:

<!-- output gpu: CUDA_REMOTE_HOST=manuel@bling.local npx tix corpus/attention.tix --gpu 2>&1 -->
```text
$ CUDA_REMOTE_HOST=manuel@bling.local npx tix corpus/attention.tix --gpu 2>&1
tix: GPU agrees with the f32 meaning: 160 case-runs, 40 cases in 4 modes [{"gate":"fused","variant":0},{"gate":"unfused","variant":1},{"gate":"fused","variant":2},{"gate":"unfused","variant":3}]
```

The whole corpus, in every configuration of the byte-identity test, runs from `apps/tensor` with `npm run test:gpu`
(about three minutes on the GB10). Configurations that give a function the same unit are run once, which leaves 95
distinct units and 8,900 case-runs. Each test prints how many units it ran:

<!-- output gpu: CUDA_REMOTE_HOST=manuel@bling.local npm run test:gpu 2>&1 | grep -E ': [0-9]+ units$|^ℹ (tests|pass|fail) ' -->
```text
$ CUDA_REMOTE_HOST=manuel@bling.local npm run test:gpu 2>&1 | grep -E ': [0-9]+ units$|^ℹ (tests|pass|fail) '
attention: 10 units
conv2d: 7 units
layernorm: 7 units
matmul: 7 units
mlp: 10 units
schedule-features: 47 units
softmax: 7 units
ℹ tests 9
ℹ pass 9
ℹ fail 0
```

The test also compiles a mutant, a split-sum unit with the partial-block term deleted from its loop bound, and checks
that the GPU check rejects it. A check that never fails would prove nothing. The remote runner is a port of the
workbench's `tools/cuda-remote.mjs`, and it is careful on a machine it shares with others:

- it works only under `~/irwb-cuda/ctk-tensor/`;
- it caches compiled programs by the hash of the source and the flags;
- it retries connections that sshd dropped;
- it removes each run directory when the run is done;
- it takes the shared GPU lock (`flock ~/irwb-cuda/.gpu.lock`) for timed runs.

## 5. Running it

```sh
npm install              # once, at the repository root
cd apps/tensor
npx tix corpus/matmul.tix                       # the CUDA unit, to stdout
npx tix corpus/attention.tix --print all        # every stage
npx tix corpus/layernorm.tix --pass inline --pass split-sum --check
npx tix corpus/matmul.tix --pass split-k:4 --split -o matmul.cu
echo 'fn f(x: f32[N]): f32[N] { y[i] = x[i] * 2; return y; }' | npx tix - --eval 'x=[1, 2]'
CUDA_REMOTE_HOST=user@gpu-host npx tix corpus/mlp.tix --gpu
```

`npx tix` runs `bin/tix.ts`, which Node runs as TypeScript (Node ≥ 22.18, with `--conditions=ctk-source`, so that
the toolkit is loaded from its sources). The options, from the header of `apps/tensor/bin/tix.ts`:

<!-- excerpt: bin/tix.ts /^\/\/   tix <file\.tix/ /^\/\/     --gpu-describe/ -->
```ts
//   tix <file.tix | -> [options]          (- reads the program from stdin)
//     --fn NAME             the function to lower (default: the first)
//     --pass P              apply a pass, in order: inline, split-sum, contract, split-k:W[:stmts], split-max:W[:stmts]
//     --print STAGES        comma-separated (default: cuda, or nothing with --check, --gpu or --eval):
//                             tix        the Tix IR after parsing
//                             notation   the function after the passes, in Tix notation
//                             passes     each pass: the toolkit's diff of what it changed, and the function after it
//                             optimized  the Tix IR after the passes
//                             unfused, fused, tiled, warped   the kernels IR after each scheduling pass
//                             schedule   the kernels in words: groups, reasons, gates, loop nests, launch rules
//                             cuda, manifest, history (the trace of each kernel value), all
//     --fusion rule|unfused fusion decision (default rule)
//     --loops rule|none     tiled contractions (default rule)
//     --warps rule|none     warp lanes for split reductions (default: rule with --split, else none)
//     --split               split-aware scheduling (a split sum is a tileable contraction; warp lanes)
//     --stage2              one kernel per statement, nothing tiled (--fusion unfused --loops none --warps none)
//     -o FILE               write the CUDA unit to FILE
//     --eval NAME=JSON      evaluate the function on this input (nested arrays give the shape), once per parameter;
//                           prints the result, computed in f32 (or f64 with --f64); prints no CUDA
//     --check               check each pass against the origin on sample inputs (exact or within the error bound)
//     --gpu                 compile and run the CUDA unit on CUDA_REMOTE_HOST, against the f32 meaning, in every mode
//     --gpu-describe        print the GPU machine's GPU, driver and compiler, and exit
```

| npm script (in `apps/tensor`) | What it does |
|---|---|
| `npm test` | Type-checks, then runs the network-free suite in the toolkit's checks mode (`TK_CHECKS=1`). The repository root's `npm test` runs it too. |
| `npm run check` | Type-checks only (`tsc`). |
| `CUDA_REMOTE_HOST=user@host npm run test:gpu` | The GPU suite. It needs ssh access to a machine with nvcc (`CUDA_REMOTE_NVCC`, default `/usr/local/cuda-13.0/bin/nvcc`). |

## 6. Source layout

| File | Contents |
|---|---|
| `bin/tix.ts` | The command line: stages, passes, schedule options, `--eval`, `--check`, `--gpu`. |
| `src/index.ts` | The stage graph (`compile`) and the package's API. |
| `src/parser.ts` | The parser, which builds the Tix IR directly; positioned `TixSyntaxError`s. |
| `src/ir.ts` | The Tix IR (`Tix`), the `copyExpr` fragment, the `statements` analysis, and the printers. |
| `src/affine.ts` | Affine forms, plus the dependence directions and strip-mining used by the loop legality check. |
| `src/num.ts` | Binary32 FMA, IEEE `maximum`/`minimum`, and the running error-bound rules. |
| `src/evaluate.ts` | The meaning: f32 and f64 evaluation, with per-element error bounds. |
| `src/passes.ts` | `inline`, `split-sum`, `split-k`, `split-max`, `contract`; `optimize`. |
| `src/fusion.ts` | Fusion decisions and plans: thread and block mode, staged rows, term passes, in-place rows, the gate. |
| `src/schedule.ts` | The kernels IR (`Kernels`); the `fuse`, `tile` and `warp` passes; contraction forms and loop legality; `scheduleText`. |
| `src/strategy.ts` | The rules (`chooseFusion`, `chooseLoops`, `chooseWarps`, tiles, launch rule), `SchedulePlan`, and `schedule`. |
| `src/cuda.ts` | The CUDA emitter: thread, block and contraction kernels, host code, manifest. |
| `src/cuda-support.ts` | The fixed text of every unit: helpers, buffers, timing, `main`. |
| `src/check.ts` | Sample cases, tolerance rules, the pass check, the CUDA compare, launch modes. |
| `src/remote.ts` | The GPU runner (ssh, nvcc, cache, lock), the request/response encoding, `checkCuda`. |
| `corpus/*.tix` | The corpus (attention, conv2d, layernorm, matmul, mlp, softmax) and `schedule-features.tix`. |
| `test/*.test.ts` | Language, passes, scheduling and CLI, and byte identity with the workbench. |
| `test/gpu/*.test.ts` | The GPU suite. |
| `test/fixtures/reference.json` | The workbench's hashes, manifests and modules for the 120 units. |

## 7. Relation to the compiler-workbench

Tix began in the compiler-workbench (`src/tensor/`), a research codebase in which every transformation is wrapped in
contracts, evidence and certificates. This app ports the compiler and leaves the research framework behind.

**What was ported.** The language and its parser, with the same error messages. The evaluator and the error-bound
rules. The five passes. Fusion, loop scheduling, the tile configurations, the launch rules and warp lanes. The CUDA
emitter, whose text is byte-identical to the original. The sample-case generator and the comparison rules. The
remote GPU runner.

**What was left out, and why.**

- **Certificates, evidence objects, contracts and per-step gates as framework objects.** The checks they performed
  are kept as plain functions in `src/check.ts` and `src/remote.ts`. The point of this app is to show a compiler on
  the toolkit, and the research framework would hide it.
- **The autotuner.** The workbench timed schedule alternatives on the GPU and kept the fastest. Here the workbench's
  measured rules are the default, and every alternative remains selectable with `--fusion`, `--loops`, `--warps` and
  `--split`. `runCuda(…, { benchmark: true, timed: true })` already returns GPU times under the GPU lock, so an
  autotuner could be added on top.
- **A C target.** A second emitter would check a second lowering, not the CUDA. The CUDA is checked directly: it is
  byte-identical to the workbench's, and it runs bit-exact on the GPU.

**One deliberate difference.** The workbench's exact pass check compared bit patterns, NaN included. This port
compares NaN as a class, because a NaN that the evaluator stores in an intermediate tensor and the same NaN computed
inline can differ in their bits. `layernorm` under `inline` showed this.
