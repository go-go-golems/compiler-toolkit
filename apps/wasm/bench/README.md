# apps/wasm/bench: the benchmark suite and its baselines

This directory measures how fast compiled WebAssembly runs. It is phase 0 of ticket CTK-006 (a Wasm compiler on the
toolkit, x86-64 first): before our compiler exists, it fixes the numbers to beat. Thirteen freestanding C programs are
each compiled to a `.wasm` module and to native shared objects. The suite then times them under four engines:

- **native**: clang `-O2`, the upper bound;
- **native-novec**: the same without auto-vectorization, the fairer upper bound, since the wasm modules use no SIMD;
- **wazero-compiler**: wazero v1.9.0's optimizing compiler (wazevo), the competitor;
- **wazero-interpreter**: wazero's interpreter, a sanity reference.

Every engine must return the same checksum. Later phases add our compiler as a fifth engine (see
[Plugging in a compiler](#plugging-in-a-compiler)). Each benchmark is also built as a SIMD module (`-msimd128`, see
[SIMD modules](#simd-modules)); `--simd` times those beside the scalar ones.

## Running it

```sh
node apps/wasm/bench/run.ts                      # build, run everything, write results/<date>-<host>.{json,md}
node apps/wasm/bench/run.ts --only fib,sieve --runs 3 --no-write   # a quick look
node apps/wasm/bench/build.ts                    # only build into out/ and run the self-tests
node apps/wasm/bench/run.ts --render results/2026-12-05-f.json     # re-print the tables of a results file
```

A full run takes seven to eight minutes. The options are documented at the top of `run.ts`: `--runs`, `--warmup`,
`--interp-runs`, `--only`, `--engines`, `--extra NAME=DIR`, `--simd`, `--out`, `--no-write`, `--no-build` and
`--render`. The
command exits nonzero if any checksum disagrees.

It needs, all present on the reference machine and none downloaded:

- clang 18 with the `wasm32` target (Ubuntu's `clang` package has it);
- `rust-lld` from a rustup toolchain, found under `~/.rustup/toolchains/*/lib/rustlib/x86_64-unknown-linux-gnu/bin/`
  (`stable` first; `$RUST_LLD` overrides). No system `wasm-ld` is installed; `rust-lld -flavor wasm` is the same
  linker;
- Go with `github.com/tetratelabs/wazero@v1.9.0` in the module cache. The harness builds offline
  (`GOFLAGS=-mod=mod GOPROXY=off`), from `wazero/go.mod` and `go.sum`;
- Node 22.18 or later, which runs the TypeScript directly. Type-check the scripts with
  `node_modules/.bin/tsc -p apps/wasm/bench`.

Build outputs go to `out/`, which git ignores. Nothing built is committed.

## The benchmarks

The set exercises what decides a Wasm compiler's speed: calls, integer loops, memory access patterns, 64-bit
integers, floating point and branches (design section 5).

| benchmark | n | what it exercises | why it is in the set |
|---|--:|---|---|
| `fib` | 1000 | calls and returns | Doubly recursive Fibonacci (fib(27) or fib(28) per unit). The cost of a call: prologue, epilogue, argument registers, and any per-call check a runtime adds. |
| `sieve` | 32 | byte stores, 8 MiB of memory traffic | The sieve of Eratosthenes over 8 Mi byte flags: larger than L2, within L3. Strided stores, then a sequential count. |
| `matmul` | 140 | f64 multiply-add, row streaming | 256×256 doubles, i-k-j order: the inner loop streams a row of B and a row of C, with two loads, a multiply, an add and a store per element. |
| `nbody` | 11,000,000 | f64 with sqrt and division | The Benchmarks Game's five-body simulation: register-heavy straight-line f64 code with `sqrt` and division. |
| `mandelbrot` | 96 | f64 loop with a data-dependent exit | 256×256 points, up to 64 iterations each. Latency-bound f64 multiply-add chains and an unpredictable exit. |
| `fannkuch` | 30 | small-array permutations, branches | fannkuch-redux of size 9: short loops over 9-element arrays, loads and stores at variable indices, many branches. |
| `sha256` | 7500 | i32 rotates, shifts, big-endian loads | SHA-256 (FIPS 180-4) of a 16 KiB buffer: long unrolled rounds of 32-bit rotates, shifts, `and`/`xor`/`add`; byte loads assembled into words. |
| `chacha20` | 22,000 | i32 add-rotate-xor in registers | ChaCha20 (RFC 8439): sixteen words in registers, add-rotate-xor rounds, then little-endian loads and stores. Tests register allocation under pressure. |
| `crc32` | 17,000 | table lookups in a serial chain | CRC-32 (IEEE, reflected) a byte at a time with a 256-entry table: a load-xor-shift dependency chain through memory. |
| `quicksort` | 34 | unpredictable branches, swaps | Quicksort of 256 Ki random u32 (median of three, Hoare partition, insertion sort below 16), with recursion. |
| `xorshift64` | 200,000,000 | i64 multiply, shift, xor | Vigna's xorshift64*: a serial chain of 64-bit shifts and xors, a 64-bit multiply and add. Returns an i64. |
| `jacobi2d` | 2250 | a 5-point f64 stencil | Jacobi relaxation on 512×512 doubles (two grids, 4 MiB): five loads, four adds and a multiply per point. The loop shape that vectorizes best natively. |
| `binary_trees` | 10 | bump allocation, pointer chasing | The Benchmarks Game's binary-trees schedule (depth 16) on a bump allocator in a static arena: recursive allocation, then recursive traversal through pointers. |

Sources and conventions:

- `src/<name>.c` with `src/bench.h`. No libc, no system headers: `bench.h` defines the integer types, `memcpy`,
  `memmove` and `memset` (which clang may call for loops and copies), `bench_sqrt` (`__builtin_sqrt`), and the checksum
  helpers `fold_f64` and `mix32`.
- Each benchmark exports one function, `bench_run(n)`, and everything else is `static`. `xorshift64` returns 64 bits;
  the others return 32. A benchmark's work is linear in `n` (repetitions, steps or calls), so a time can be scaled by
  `n`. Every call re-initializes the benchmark's state, so repeated calls return the same checksum.
- Floating-point results are exact and reproducible: no fast-math, and no FMA contraction on either target. A
  vectorized native loop keeps each element's order of operations. So the checksums of f64 benchmarks agree bit for
  bit across engines.
- `n` was chosen so one native call takes about 0.5 s on the reference machine. `n_interp`, in `benchmarks.ts`, is
  the smaller argument for the interpreter: about 0.7–2 s per call there, except `binary_trees`, whose smallest unit
  (one round of the whole schedule) takes about 4.5 s.
- Known-answer self-tests, compiled only with `-DBENCH_SELFTEST`, check that the algorithms are the ones named:
  - SHA-256: `"abc"`, the empty string and a two-block message;
  - ChaCha20: the block function vector of RFC 8439 §2.3.2;
  - CRC-32: `"123456789"` gives 0xCBF43926;
  - fannkuch: sizes 7, 9 and 10 give 228/16, 8629/30 and 73196/38;
  - nbody: energy −0.169075164, then −0.169087605 after 1000 steps;
  - also fib values, π(100) and π(10⁶) for sieve, a matmul element, sortedness for quicksort, and node counts for
    binary_trees.

  `build.ts` runs them every time.
- Credits are in each file's header: nbody, fannkuch and binary_trees follow programs of the Computer Language
  Benchmarks Game (revised BSD license) and are independent C versions; xorshift64* is Vigna's (public domain);
  jacobi2d has the shape of PolyBench/C's jacobi-2d; SHA-256, ChaCha20 and CRC-32 are written from their
  specifications.

## The builds

`build.ts` builds four things from each `src/<name>.c` into `out/`:

| output | command |
|---|---|
| `<name>.wasm` | `clang --target=wasm32 -O2 -nostdlib -c`, then `rust-lld -flavor wasm --no-entry --export=bench_run` |
| `<name>.simd.wasm` | the same plus `-msimd128` (see [SIMD modules](#simd-modules)) |
| `<name>.so` | `clang -O2 -fPIC -shared -nostdlib -fno-math-errno -Wl,-z,defs` |
| `<name>.novec.so` | the same plus `-fno-vectorize -fno-slp-vectorize` |
| `<name>.selftest.so` | the native build with `-DBENCH_SELFTEST` |

All are compiled with `-Wall -Wextra -Werror`. Each module is checked to import nothing and to export `bench_run` and
`memory`. clang 18's default wasm CPU ("generic") enables only sign-extension and mutable globals: the modules
use no SIMD, no bulk memory and no multi-value.

The native flags beyond `-O2 -fPIC -shared` are there to make native run the same program as wasm:

- `-nostdlib -Wl,-z,defs`: the shared object has no libc, like the module. Any call the compiler invents (`memcpy`,
  `memset`, `__stack_chk_fail`) must bind to the benchmark's own definitions, or the link fails. `bench.h` gives those
  definitions hidden visibility, so they are not glibc's vectorized routines.
- `-fno-math-errno`, which is wasm32's default in clang: x86-64 `sqrt` is then one `sqrtsd`, without a branch to libm
  for negative inputs. Wasm's `f64.sqrt` sets no errno either.
- No `-march`: the native code is baseline x86-64 (SSE2), as is clang's wasm.
- `static` helpers make native calls direct (no PLT), as calls inside a module are. `objdump -T` shows `bench_run` as
  the only dynamic symbol.

### SIMD modules

`<name>.simd.wasm` is the same source compiled with `-msimd128`, so that clang's auto-vectorizer may use the 128-bit
SIMD proposal (no intrinsics: the C is unchanged). The scalar `.wasm` stays as it is. The SIMD module computes the
same checksum: clang does not reassociate float arithmetic without `-ffast-math`, so a vectorized loop keeps each
element's order of operations. Of the 13 benchmarks, 9 contain SIMD instructions; fib, mandelbrot, xorshift64 and
binary_trees do not vectorize (their SIMD module has no SIMD instruction).

With `--simd`, `run.ts` adds the engine **wazero-compiler+simd** (wazero's compiler on `<name>.simd.wasm`) and, for
every `--extra NAME=DIR`, an engine **NAME+simd** that times `DIR/<name>.simd.so`. The `+simd` column sits right of
its scalar one in every table. In the table relative to wazero, a `+simd` engine is compared with
wazero-compiler+simd (wazero on the same modules), and wazero-compiler+simd with wazero on the scalar modules. Native
is the same reference for both: clang's native build vectorizes with SSE2.

```sh
node apps/wasm/bench/build.ts && npm run bench:build -w apps/wasm      # also builds ours*/<name>.simd.so
node apps/wasm/bench/run.ts --simd --extra ours=apps/wasm/bench/out/ours --extra ours-checked=apps/wasm/bench/out/ours-checked
```

One difference remains by design: wasm32 is ILP32. A `binary_trees` node is two pointers, 8 bytes in wasm and 16
natively, so the native build touches twice the memory there.

## Methodology

- **What is timed:** one call of `bench_run(n)`, timed on its own. The native driver (`driver/native.c`) uses
  `clock_gettime(CLOCK_MONOTONIC)`; the wazero harness (`wazero/main.go`) uses Go's monotonic clock around
  `CallWithStack`. Each engine first makes W untimed warm-up calls (default 1), then R timed calls (default 9). The
  reported time is the **median** of the R calls; all R times are in the JSON. The interpreter makes 3 timed calls
  at `n_interp`.
- **What is excluded:** process start, `dlopen`, and wazero's compilation and instantiation. Those last two are
  recorded separately (`compile_ns`, `instantiate_ns`; the tables show the compile time), as a runtime's user pays
  them once per module. Every engine and benchmark runs in a fresh process, one after another, never in parallel.
- **Ratios** are time ratios: below 1.00 is faster. The interpreter's ratio is taken against native at the same
  `n_interp`, so it does not rely on linearity. Its time in the times table is scaled by `n / n_interp` and marked
  `≈`. Geometric means are over the thirteen benchmarks.
- **Checksums:** every engine at `n` must return native's checksum; the interpreter must return native's checksum at
  `n_interp`. Each harness also fails if the checksum changes between calls.
- **The machine:** each results file records the CPU, kernel, CPU-frequency driver, governor, energy-performance
  preference, turbo state, load average at start and end, and the tool versions. The suite changes no system
  setting. On the reference machine the governor is `powersave` (intel_pstate with HWP, which still boosts under
  load) with turbo enabled; the warm-up call absorbs the ramp-up. Processes are not pinned to a CPU.
- **Noise:** other work on the machine shows up in the times. Several agents may compile or run tests on this machine
  at the same time, and the recorded load average shows it. Medians over several runs reduce that noise. A quiet
  machine gives better numbers; compare runs from similar conditions, and rerun a surprising result before believing
  it.

## Results files

`results/<date>-<host>.json` holds everything: machine, tools, flags, configuration, and per benchmark and engine the
driver's JSON line (checksum, every time, median, min, max, and for wazero the compile and instantiation times).
`results/<date>-<host>.md` holds the tables. A run never overwrites a results file; a second run on the same day gets
`-2`. The baseline results are committed for later phases (see [Baseline results](#baseline-results)).

## Plugging in a compiler

The native driver times any shared object that keeps this contract, so phase 2's compiler output is measured exactly
as native is:

1. For benchmark `<name>`, the compiler produces `<DIR>/<name>.so` from `out/<name>.wasm` (and, for `--simd`,
   `<DIR>/<name>.simd.so` from `out/<name>.simd.wasm`).
2. The object exports **`bench_run`**, callable with the **SysV x86-64 ABI** as `uint32_t bench_run(uint32_t n)`.
   For `xorshift64`, the result is `uint64_t`. That is the wasm export's signature, `(i32) -> i32` or `(i32) -> i64`,
   mapped to C.
3. It may export **`int bench_init(void)`**. The driver calls it once after `dlopen` and before any timed call;
   nonzero means failure. This is where a compiled module instantiates itself: it reserves and maps linear memory,
   copies the data segments, and initializes globals. Its time is reported as `init_ns` and is not part of the call
   times, as wazero's instantiation is not. Without `bench_init`, the object must initialize itself (an ELF
   constructor, or lazily on the first call, which would then be the warm-up).
4. Every call with the same `n` returns the same checksum, and calls do not leak (the driver makes R + W of them). The
   benchmarks re-initialize their own state in linear memory, so a module instance can be called repeatedly.
5. It is loaded with `dlopen(RTLD_NOW | RTLD_LOCAL)` into a process that has libc, so the runtime may use libc.

Then:

```sh
node apps/wasm/bench/run.ts --extra ours=/path/to/DIR
```

The engine `ours` becomes a column in every table, with its ratio to native and to wazero's compiler. Its checksum
must match the other engines'. A benchmark whose `<name>.so` is missing is skipped for that engine. To time one
object by hand:
`out/bench-native DIR/fib.so 1000 --runs 9 --warmup 1 --name fib --engine ours` (add `--result i64` for
`xorshift64`).

## Baseline results

Two full runs on 2026-12-05 on the reference machine, with other work running (load average about 1.5–2):

- `results/2026-12-05-f.json` (and `.md`), the first;
- `results/2026-12-05-f-2.json`, the second, shown below. It matches the current sources: between the two runs,
  `bench.h` stopped marking `memcpy`, `memmove` and `memset` as `used`, so the modules no longer carry unused copies.
  The code of every `bench_run` is unchanged, and so are all checksums.

The two runs agree. The geometric mean of wazero's compiler is 2.16× native in the first and 2.21× in the second,
1.96× and 1.97× native-novec. Per benchmark, the ratios agree within about 5 %, except fib under wazero (2.33×, then
2.86×).

Across the 9 timed calls of an engine, the spread (max − min) is 2–40 % of the median. The outliers are one-sided
(slow calls), so medians hold, but differences under about 5 % between two engines are within noise. On benchmarks
that do not vectorize, native and native-novec differ by that much in both directions.

fib under wazero is the noisiest, and its noise comes in phases. `scripts/04-fib-wazero-variance.sh` in the ticket
showed one process steady at 1.10–1.15 s per call, and another going from 1.13 s to 1.32–1.52 s halfway through. That
is interference from other load, not Go's asynchronous preemption (`GODEBUG=asyncpreemptoff=1` did not change it).
On a calm machine, fib under wazero is about 2.0× native.

- **Machine:** 11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz, 8 threads, 63 GiB; Ubuntu 24.04.2 LTS, kernel 6.8.0-151-generic.
- **CPU frequency:** driver intel_pstate, governor powersave, EPP balance_performance, turbo enabled. Load average at start 1.61 1.52 1.42, at end 1.49 1.52 1.46.
- **Tools:** Ubuntu clang version 18.1.3 (1ubuntu1); LLD 20.1.5; go version go1.25.5 linux/amd64; wazero v1.9.0; node v24.18.0.
- **Method:** each time is the median of 9 timed calls of `bench_run(n)` after 1 untimed warm-up call(s), in a fresh process per engine and benchmark; wazero's interpreter makes 3 timed calls at the smaller n_interp. Compilation and instantiation are not timed in the call times. Every engine's checksum agrees with native's: yes.

### Times (median, ms)

| benchmark | n | native | native-novec | wazero-compiler | wazero-interpreter* | wazero compile |
|---|---:|---:|---:|---:|---:|---:|
| fib | 1000 | 543 | 577 | 1551 | ≈104990 | 0.2 |
| sieve | 32 | 637 | 675 | 1244 | ≈61899 | 0.6 |
| matmul | 140 | 614 | 1088 | 3726 | ≈277820 | 0.6 |
| nbody | 11000000 | 590 | 646 | 1720 | ≈103447 | 1.1 |
| mandelbrot | 96 | 552 | 556 | 676 | ≈33209 | 0.3 |
| fannkuch | 30 | 493 | 531 | 816 | ≈36791 | 1.0 |
| sha256 | 7500 | 582 | 614 | 1222 | ≈91766 | 0.8 |
| chacha20 | 22000 | 542 | 537 | 1067 | ≈112272 | 0.5 |
| crc32 | 17000 | 512 | 508 | 701 | ≈33577 | 0.3 |
| quicksort | 34 | 562 | 556 | 843 | ≈25208 | 0.6 |
| xorshift64 | 200000000 | 471 | 469 | 471 | ≈34345 | 0.2 |
| jacobi2d | 2250 | 603 | 1158 | 6583 | ≈274216 | 0.6 |
| binary_trees | 10 | 550 | 552 | 910 | ≈44782 | 0.8 |

\* The interpreter ran `bench_run(n_interp)`; its time is scaled by n / n_interp (work is linear in n).

### Time relative to native (lower is faster; 1.00 = native clang -O2)

| benchmark | native-novec | wazero-compiler | wazero-interpreter |
|---|---:|---:|---:|
| fib | 1.06 | 2.86 | 87.81 |
| sieve | 1.06 | 1.95 | 88.69 |
| matmul | 1.77 | 6.07 | 433.90 |
| nbody | 1.09 | 2.91 | 167.45 |
| mandelbrot | 1.01 | 1.22 | 54.22 |
| fannkuch | 1.08 | 1.66 | 74.88 |
| sha256 | 1.05 | 2.10 | 146.64 |
| chacha20 | 0.99 | 1.97 | 187.24 |
| crc32 | 0.99 | 1.37 | 44.60 |
| quicksort | 0.99 | 1.50 | 44.32 |
| xorshift64 | 1.00 | 1.00 | 63.32 |
| jacobi2d | 1.92 | 10.91 | 348.03 |
| binary_trees | 1.00 | 1.65 | 82.13 |
| **geometric mean** | **1.13** | **2.21** | **106.46** |

The interpreter is compared with native at the same n_interp.

### Time relative to wazero's compiler (lower is faster; 1.00 = wazero)

| benchmark | native | native-novec |
|---|---:|---:|
| fib | 0.35 | 0.37 |
| sieve | 0.51 | 0.54 |
| matmul | 0.16 | 0.29 |
| nbody | 0.34 | 0.38 |
| mandelbrot | 0.82 | 0.82 |
| fannkuch | 0.60 | 0.65 |
| sha256 | 0.48 | 0.50 |
| chacha20 | 0.51 | 0.50 |
| crc32 | 0.73 | 0.72 |
| quicksort | 0.67 | 0.66 |
| xorshift64 | 1.00 | 1.00 |
| jacobi2d | 0.09 | 0.18 |
| binary_trees | 0.60 | 0.61 |
| **geometric mean** | **0.45** | **0.51** |

What the baseline says:

- **wazero's compiler takes 2.2× native's time** (geometric mean), and about 1.97× native-novec's. That is the bar
  for phase 3: at or below wazero means a geometric mean at or below 1.00 in the last table.
- It is close to native where a loop lives in registers: xorshift64 (1.00×), mandelbrot (1.22×), crc32 (1.37×).
- It is furthest where every iteration loads and stores through linear memory: jacobi2d (10.9× native, 5.7×
  native-novec) and matmul (6.1×, 3.4×). Vectorization explains only the native/novec part of that gap.
- Calls cost it about 2–2.9× (fib; see above).
- The interpreter is about 105–110× native: a sanity reference only.

Why wazero pays what it pays is read from its source and its generated code in the ticket's reference document,
[How wazero's amd64 code differs from native](../../../ttmp/2026/12/05/CTK-006--apps-wasm-a-webassembly-compiler-on-the-toolkit-x86-64-first-measured-against-wazero/reference/01-how-wazero-s-amd64-code-differs-from-native.md).
In short: an explicit bounds check on every memory access (no guard region), the memory base and length reloaded at
every loop header, two context pointers per function, a stack check and a frame pointer in every prologue, and no
LICM, GVN or constant folding.
