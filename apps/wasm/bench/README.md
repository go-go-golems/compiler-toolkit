# apps/wasm/bench: the benchmark kernels

Thirteen freestanding C programs, the kernels, measure how fast compiled WebAssembly runs. They began as phase 0 of
ticket CTK-006 (a Wasm compiler on the toolkit, x86-64 first). This directory holds the kernels (`src/`), their sizes
(`benchmarks.ts` for the desktop, `p4.ts` for the ESP32-P4), their builds with clang (`build.ts`: the wasm32 modules,
the SIMD modules and the native shared objects, with their flags) and the driver that times one shared object
(`driver/native.c`). The runner that builds them every way (clang and gcc natively, clang's modules and ctk-c's through
our backend, plain, checked and SIMD), times them in rounds and writes the results is the repository's
[`tools/bench`](../../../tools/bench): every build must return clang's checksum.

## Running it

```sh
node --conditions=ctk-source tools/bench/bench.ts check     # every build of every kernel, one call: checksums against clang's
tools/bench/uu.sh NAME LABEL                                # timed, on uu's reserved CPU (tools/bench/README.md)
node apps/wasm/bench/build.ts [--only fib,sieve]            # only clang's builds into out/, and the self-tests
```

The kernels' builds need, none downloaded:

- clang 18 with the `wasm32` target (Ubuntu's `clang` package has it);
- `rust-lld` from a rustup toolchain, found under `~/.rustup/toolchains/*/lib/rustlib/x86_64-unknown-linux-gnu/bin/`
  (`stable` first; `$RUST_LLD` overrides). No system `wasm-ld` is installed; `rust-lld -flavor wasm` is the same
  linker;
- Node 22.18 or later, which runs the TypeScript directly. Type-check the scripts with
  `node_modules/.bin/tsc -p apps/wasm/bench`.

Build outputs go to `out/` (or tools/bench's work directory), which git ignores. Nothing built is committed.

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
- `n` was chosen so one native call takes about 0.5 s on the reference machine. `n_interp`, in `benchmarks.ts`, is a
  smaller argument for interpreters (apps/wasm's IR interpreter, in CTK-008's checksum runs).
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

tools/bench's builds `ours+simd` and `ours-checked+simd` are our backend on these modules. Native is the same
reference for both kinds: clang's native build vectorizes with SSE2.

One difference remains by design: wasm32 is ILP32. A `binary_trees` node is two pointers, 8 bytes in wasm and 16
natively, so the native build touches twice the memory there.

## Methodology

- **What is timed:** one call of `bench_run(n)`, timed on its own. The native driver (`driver/native.c`) uses
  `clock_gettime(CLOCK_MONOTONIC)`. It first makes W untimed warm-up calls (default 1), then C timed calls (default
  9), and prints their median; that is one round's sample of a build (tools/bench, which runs several rounds).
- **What is excluded:** process start, `dlopen` and a module's instantiation (`bench_init`, recorded as `init_ns`).
  Every build and kernel runs in a fresh process, one after another, never in parallel.
- **Checksums:** every build must return clang's checksum. The driver also fails if the checksum changes between
  calls.
- **Where:** timed runs happen on uu's reserved CPU only (tools/uu/README.md, "Timed runs"), never on the laptop.

## Results files

`results/` holds the results of the earlier runner (`run.ts`, removed by CTK-016), from 2026-12-05 and 2026-12-06,
as history: per benchmark and engine the driver's JSON line, and the tables. tools/bench writes the format that
replaces it (tools/bench/README.md, "Results").

## Plugging in a compiler

The native driver times any shared object that keeps this contract, so phase 2's compiler output is measured exactly
as native is:

1. For benchmark `<name>`, the compiler produces `<DIR>/<name>.so` from `<name>.wasm` (or from `<name>.simd.wasm`,
   the SIMD module).
2. The object exports **`bench_run`**, callable with the **SysV x86-64 ABI** as `uint32_t bench_run(uint32_t n)`.
   For `xorshift64`, the result is `uint64_t`. That is the wasm export's signature, `(i32) -> i32` or `(i32) -> i64`,
   mapped to C.
3. It may export **`int bench_init(void)`**. The driver calls it once after `dlopen` and before any timed call;
   nonzero means failure. This is where a compiled module instantiates itself: it reserves and maps linear memory,
   copies the data segments, and initializes globals. Its time is reported as `init_ns` and is not part of the call
   times. Without `bench_init`, the object must initialize itself (an ELF constructor, or lazily on the first call,
   which would then be the warm-up).
4. Every call with the same `n` returns the same checksum, and calls do not leak (the driver makes R + W of them). The
   benchmarks re-initialize their own state in linear memory, so a module instance can be called repeatedly.
5. It is loaded with `dlopen(RTLD_NOW | RTLD_LOCAL)` into a process that has libc, so the runtime may use libc.

Then:

```sh
node --conditions=ctk-source tools/bench/bench.ts run --extra mine=/path/to/DIR
```

The build `mine` becomes a column in every table, with its ratio to clang. Its checksum must match clang's. Our own
backend is built in (`ours`, `ours-checked`, …); another tree's compiler is measured the same way, from the objects
`tools/bench/bench.ts build --work DIR` made there. To time one object by hand:
`out/bench-native DIR/fib.so 1000 --runs 9 --warmup 1 --name fib` (add `--result i64` for `xorshift64`).

## History

The phase 0 baseline (2026-12-05, `results/2026-12-05-f*.json`) also timed wazero v1.9.0's compiler and interpreter,
through a Go harness: wazero's compiler was the bar for our backend (2.21× native, geometric mean), and why it pays
what it pays is CTK-006's reference document
[How wazero's amd64 code differs from native](../../../ttmp/2026/12/05/CTK-006--apps-wasm-a-webassembly-compiler-on-the-toolkit-x86-64-first-measured-against-wazero/reference/01-how-wazero-s-amd64-code-differs-from-native.md).
Once our backend ran in about 0.55× wazero's time, the comparison ended (2026-12-06), and CTK-016 removed wazero and
its harness from the repository. The results files of that period keep their wazero columns.
