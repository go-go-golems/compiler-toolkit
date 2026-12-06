# Tix: an index-notation tensor language compiled to CUDA

`@go-go-golems/ctk-tensor` is a compiler built on `@go-go-golems/compiler-toolkit`. It compiles Tix, a small
language of tensor statements in index notation, to one CUDA translation unit per function. The unit holds the
kernels and a host program that reads its inputs, launches the kernels and writes the result. Tix is a port of the
Tix compiler in the compiler-workbench (`src/tensor/`). For every configuration tested, the port prints the same
CUDA, byte for byte. The workbench's certificates, evidence objects, contracts and per-step checks are left out. The
checks this port keeps are plain functions in `src/check.ts` and `src/remote.ts`.

```tix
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

## The language

```
program   := fn+
fn        := 'fn' name '(' param (',' param)* ')' ':' type '{' statement* 'return' name ';' '}'
param     := name ':' type                     type := 'f32' '[' affine (',' affine)* ']'
statement := name '[' binders ']' (':' type)? '=' expr ';'
expr      := + - * / with the usual precedence; unary -; ( expr ); a number; a shape symbol (its value);
             name '[' affine, ... ']'           a read
             exp | log | sqrt | tanh '(' expr ')'
             max | min '(' expr ',' expr ')'
             sum '(' binders ')' expr           a reduction, in the binders' order
             max '(' binders ')' expr
```

- **Shapes.** Shapes are affine forms over shape symbols, such as `f32[N, H-2, 2*N-1]`. The parser infers a
  statement's shape from its reads. An annotation (`y[i]: f32[N-1] = …`) states the shape, and the parser checks
  it. Every read must stay inside its tensor's shape.
- **Indices.** An index is an affine form over the statement's binders and the reductions' binders, such as
  `x[n, c, y+dy, xpos+dx]`.
- **Precision.** Every value is binary32. Each input, literal and operation is rounded to binary32. A sum adds its
  terms in the order of its binders (lexicographic), starting from +0. A max starts from -∞ and uses the IEEE
  `maximum`: a NaN propagates, and -0 is below +0. `exp`, `log` and `tanh` are computed in double precision and then
  rounded.
- **Errors.** Every error is a `TixSyntaxError` whose message starts with `line:col`. Examples: an unbound index, a
  read outside its tensor, a shape annotation that does not match, a binder used twice, a non-affine index.

The f32 evaluator (`src/evaluate.ts`) defines the meaning of a program. It is the oracle every check compares to.
Called with `precision: 'f64'` and `track`, it also computes each element's running error bound.

## Running it

```sh
npm install                       # once, at the repository root
cd apps/tensor
node --conditions=ctk-source bin/tix.ts corpus/matmul.tix                 # the CUDA unit, to stdout
node --conditions=ctk-source bin/tix.ts corpus/attention.tix --print all  # every stage
node --conditions=ctk-source bin/tix.ts corpus/layernorm.tix --pass inline --pass split-sum --check
node --conditions=ctk-source bin/tix.ts corpus/matmul.tix --pass split-k:4 --split -o matmul.cu
CUDA_REMOTE_HOST=user@gpu-host node --conditions=ctk-source bin/tix.ts corpus/mlp.tix --gpu
```

Options:

| Option | Effect |
|---|---|
| `--fn NAME` | Choose the function to lower. Default: the first. |
| `--pass P` | Apply a pass, in order: `inline`, `split-sum`, `contract`, `split-k:W[:stmts]`, `split-max:W[:stmts]`. |
| `--print S,…` | Print these stages: `tix`, `optimized`, `unfused`, `fused`, `tiled`, `warped`, `schedule`, `cuda`, `manifest`, `history`, or `all`. |
| `--fusion rule\|unfused`, `--loops rule\|none`, `--warps rule\|none` | Each scheduling decision: the rule, or the alternative. |
| `--split` | Split-aware scheduling: a split sum becomes a tiled two-phase contraction, and split reductions use warp lanes. |
| `--stage2` | One kernel per statement, nothing tiled. |
| `--check` | Check each pass on sample inputs. An exact pass must match the revision before it bit for bit. A pass that changes rounding must stay within the origin's running error bound. |
| `--gpu` | Compile and run the unit on `CUDA_REMOTE_HOST` in every launch mode, and compare it with the f32 meaning. |
| `--gpu-describe` | Print the GPU machine's GPU, driver and nvcc. |

Tests:

```sh
npm test               # type-check, then the network-free suite (also run by the root `npm test`)
CUDA_REMOTE_HOST=manuel@bling.local npm run test:gpu   # nvcc + run on the GPU machine
```

## The pipeline

The compiler is a toolkit stage graph (`src/index.ts`, `tk.graph`):

```
source ─► parsed ─► optimized ─► fn ─► scheduled ─► schedule ─► cuda
          (Tix IR)  (Tix IR,         (kernels IR:   (what the   (translation unit
                     passes)          unfused,       emitter     + kernel manifest)
                                      fused, tiled,  reads)
                                      warped)
```

`compile(source, options)` returns the graph, and `g.get('cuda')` computes only the stages it needs. If you call
`g.set('options', …)`, the stages after the options are recomputed and the parse is kept.

### 1. Parsing into the Tix IR (`src/parser.ts`, `src/ir.ts`)

The Tix IR is `tk.ir('tix').use(tk.frag.cfg, copying)`. Each function holds:

- the tensor parameters;
- one `define` value per statement, with the statement's name, axes and shape as attributes;
- `ret`.

A statement's expression is the tree of values its `define` uses:

- `load` takes the tensor value it reads (a parameter or an earlier `define`), with its affine indices as an
  attribute;
- `lit` and `dim` are the leaves;
- `add` … `min`, `neg`, `exp` … `tanh` and `fma` are the scalar operations;
- `reduce.sum` and `reduce.max` carry their axes (binder, extent) and the `fused` mark.

Because a `load`'s argument is the tensor value, the toolkit's use lists give the producer-consumer edges directly.
The `inline` pass and fusion both rely on this.

The parser builds the IR with the toolkit's builder. It gives every value its source position (`b.loc`), so a value's
trace leads back to a line of the program. Each scalar op declares its meaning as an `eval` lambda and its CUDA as a
template in a spec field (`cuda`).

| Toolkit feature | Used for |
|---|---|
| `tk.ir`, `.op` specs with `attrs`, `format`, `eval`, extra fields | The Tix ops, their printing, their f32 meaning and their CUDA templates. |
| `tk.fragment(…).builder` | `copyExpr`, which copies an expression tree with its indices substituted. The split rules and `inline` use it. |
| `mod.fn`, the builder, `b.loc`, `f.meta` | Parsing. The function's tensor signature is kept in `meta`. |
| `tk.analysis` | `statements(fn)`, the statement list, cached until the function changes. |

### 2. Passes (`src/passes.ts`)

| Pass | What it does | Relation to the meaning | Toolkit |
|---|---|---|---|
| `inline` | Substitutes a pointwise statement that is read once (and is not the result) into its reader. | exact | `tk.pass(...).run`, `replaceWith`, `eraseAll` |
| `split-sum` | Rewrites `sum(k)` over one dimension as a sum over blocks of 4 of a sum over each block's lanes. | changes rounding | `tk.rules`, then `tk.std.dce` |
| `split-k:W`, `split-max:W` | The same split with width W, of sums or of maxes, optionally of named statements only. | `split-k` changes rounding; `split-max` is exact | `tk.rules` with `.when((b, v) => …)` |
| `contract` | Rewrites `x*y + z` and `z + x*y` as `fma`, and a sum of a product as a fused sum. | changes rounding | `tk.rules` |

Several rules need the attributes of the reduction they match (its axes, its `fused` mark). A toolkit pattern binds
an attribute only for an op that has exactly one, so this port adds a toolkit change: `.when` and `.to` receive the
matched value. See "Toolkit changes" below.

`optimize` applies the passes to a clone, so the parsed module stays as it was.

### 3. Scheduling (`src/fusion.ts`, `src/schedule.ts`, `src/strategy.ts`)

A schedule is a second toolkit IR, `tk.ir('kernels')`. A function of it has:

- the Tix function's parameters;
- one value per CUDA kernel, in launch order (`pointwise`, `rows` or `contraction`), whose arguments are the tensors
  the kernel reads from global memory;
- one `out` per tensor a kernel stores;
- `ret`.

The kernel kinds are:

- **pointwise:** one thread per element, with the members in registers;
- **rows:** block mode. There is one block per point of the shared leading axes. Rows are staged in shared memory,
  the terms of a reduction are computed in parallel and folded in order, and a launch gate decides between the fused
  kernel and its members run one by one;
- **contraction:** a group whose one reduction is a tileable contraction. It has loop-nest variants over the dims
  b/m/n/r, both operand tiles are staged in shared memory, and a launch rule picks the variant. A split contraction
  computes chunk partials and folds them in chunk order.

The schedule is built in four stages, one pass each. Each stage runs on a clone of the previous one, so every stage
can be printed, and a kernel's trace shows which pass made it (`--print history`).

1. **unfused** (plain code): one pointwise kernel per statement.
2. **fuse** (`tk.pass(...).run`): the new kernels are built with `f.builder(firstOldKernel)` before the kernels they
   replace. The old `out`s pass their uses to the new ones (`replaceUses`), and the old values are erased together.
   The grouping is a `FusionChoice`, decided by `chooseFusion` (greedy, with fission when a tileable contraction
   would land in block mode), by `unfused`, or given explicitly. `fusionEligible` checks it.
3. **tile** (`replaceWith`): every kernel the loop plan names becomes a `contraction`. Before that, the pass checks
   that the plan is legal:
   - every variant keeps each output's accumulation order (dependence directions, strip-mining);
   - the bindings and tile sizes fit;
   - the launch rule is total and minimal.

   `chooseLoops` gives variant 0 (one thread per output) and three tiled variants (128×64×8/8×4, 32×32×8/4×4,
   32×32×8/2×2), with the launch rule over blocks per SM and terms per output.
4. **warp** (`setAttr`): one-statement kernels with an outermost split reduction get one warp per element.

The plan (`SchedulePlan`) chooses each decision: the rule or the alternative. The workbench chose among the
alternatives by GPU time, with its autotuner. Here the rules are the default, and the alternatives can be chosen
with options. `STAGE2` is the workbench's stage 2: one kernel per statement, with no tiling.

### 4. CUDA (`src/cuda.ts`, `src/cuda-support.ts`)

`emitCuda(schedule)` prints the translation unit: the kernels, then the host code, then `main`. `main` reads the
request (`TIXCUDA1`, then per case each parameter's dims and words), runs the cases and writes the result, the GPU
time, and one byte per launch gate. It takes `--gate=fused|unfused`, `--variant=N` and `--benchmark`.

The emitter writes plain code over the IR values, and does not use `tk.lower`, for two reasons:

- A kernel is a loop nest written top-down: the loop header comes before its body, and a reduction's accumulator
  comes before its loop. A fused kernel also prints one expression in several places (block mode and each member's
  fallback).
- `tk.lower` lowers value by value, arguments first, and maps one value to one value.

The scalar printer reads each op's CUDA template from its spec. The arithmetic is explicitly round-to-nearest
(`__fadd_rn`, …), so nvcc contracts nothing, and the GPU's results equal the f32 evaluator's bit for bit.

### Checks

- **`npm test`** (network-free, 30 tests):
  - the language tests;
  - every pass on every corpus program, checked against the meaning with the workbench's rules: an exact pass must
    match bit for bit (NaN as a class); a pass that changes rounding must stay within the origin's running error
    bound;
  - the scheduling legality checks;
  - the CLI;
  - byte identity with the workbench: for each of 6 corpus programs and the 6 functions of the schedule-features
    fixture, in 10 configurations of passes × schedule plans (120 units), the CUDA source's sha256 and length, the
    kernel manifest and the optimized module equal the workbench's (`test/fixtures/reference.json`, made by CTK-004
    script 02).
- **`npm run test:gpu`** (needs `CUDA_REMOTE_HOST`):
  - every distinct unit of those 120 (95 of them) is compiled with nvcc for sm_121 and run on the GB10, in every
    launch mode;
  - every case-run (8,900 in all) must equal the f32 evaluator bit for bit;
  - a mutant unit must be caught.

  The runner (`src/remote.ts`, ported from the workbench's `tools/cuda-remote.mjs`) works in
  `~/irwb-cuda/ctk-tensor/` on the remote machine:
  - it caches compiled programs by hash;
  - it retries connections that sshd dropped;
  - for timed runs, it takes the GPU's shared exclusive lock (`flock ~/irwb-cuda/.gpu.lock`).

## Toolkit changes made for this app

- `08752d5` — "toolkit: a rule's .when and .to receive the matched value": `rule.when((bindings, matched) => …)` and
  `rule.to((bindings, builder, matched) => …)`. With this, a rule can read the attributes of the value it rewrites.
  Patterns bind attributes only for single-attribute ops. Added: a test in `more.test.ts`, a case in
  `types.test.ts`, and guide section 7.
