# CTK-014 gap 3: our RV32 backend against clang -O2's own riscv32 code, on the P4 cycle model

The 13 kernels of `apps/wasm/bench/src` at the P4 model sizes (n = P4 n / 8, as CTK-008's model table), each run on a
packages/rv32 `Machine` + `CycleModel(P4_V1)` with the same placement and the same f64 helper costs, by three
engines: **(a)** clang-18 -O2 `--target=riscv32 -march=rv32imafc` native code, **(b)** clang -O2 → wasm32 → our RV32
backend, **(c)** ctk-c → wasm32 → our RV32 backend. Data: `rv32-gap3.json` (one row per kernel and engine: cycles,
instret, the model's events and cycles per class, cache and predictor counters, instruction mix, checksum).
Scripts: `scripts/30-rv32-gap3.ts` (build and run), `scripts/31-rv32-gap3-table.py` (these tables). All checksums of
every engine equal (b)'s. The model is deterministic: two complete runs gave identical rows.

## The answer

- **Against clang -O2 as briefed (generic riscv32 tuning), our backend is ahead:** (b) takes **0.918** of (a)'s
  cycles (geomean), (c) **0.981**. Only quicksort loses by more than 10 % (b/a **1.321**, c/a 1.426).
- **Against clang tuned for an in-order core** (`-mtune=sifive-7-series -fno-builtin`, engine `a-best`), (b) takes
  **0.986** (geomean), and against the fastest of five clang configurations per kernel **0.996**. Two kernels lose by
  more than 10 %: quicksort (b/a-best 1.260) and fannkuch (1.152); crc32, sieve and jacobi2d lose 4-5 %.
- **Where we lose, it is the Wasm sandbox, then unrolling:** per memory access a bounds-check branch and an add of
  the memory base (quicksort: 5.29 M checks and 5.28 M base adds, more than its whole instruction gap), a load-use
  stall the scheduler does not hide behind the check, and loops that tuned clang unrolls and we do not.
- **Where we win, it is our own inliner and scheduler, and clang's wasm32 unrolling:** recursive self-inlining
  (fib 0.635, binary_trees 0.87; no clang configuration does it), load-use scheduling for the P4 (clang's generic
  riscv32 has no scheduling model), and module (b) arrives unrolled because clang's wasm32 target unrolls and its
  generic riscv32 target does not.
- **f64 kernels are a tie:** the same helper calls on both sides, 85-89 % of the cycles in the helpers.

## Cycles and instructions, (a) as briefed

| benchmark | n | (a) clang rv32 Mcycles | (b) clang→wasm→ours Mcycles | (c) ctk-c→wasm→ours Mcycles | **b/a** | **c/a** | (a) Minstret | (b) Minstret | (c) Minstret | instret b/a | instret c/a | checksum |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|
| fib | 6 | 58.38 | 37.07 | 40.35 | **0.635** | **0.691** | 53.96 | 34.55 | 31.15 | 0.640 | 0.577 | `0x9204c5d6` |
| sieve | 1 | 1327.52 | 1356.17 | 1424.39 | **1.022** | **1.073** | 135.04 | 161.67 | 231.92 | 1.197 | 1.717 | `0xe87734a4` |
| matmul | 1 | 168.67 | 168.04 | 174.40 | **0.996** | **1.034** | 15.76 | 15.13 | 21.43 | 0.959 | 1.360 | `0xa7d182f2` |
| nbody | 1000 | 38.10 | 38.30 | 38.40 | **1.005** | **1.008** | 2.49 | 2.77 | 2.86 | 1.112 | 1.150 | `0x4311511c` |
| mandelbrot | 1 | 93.64 | 93.96 | 95.70 | **1.003** | **1.022** | 7.30 | 7.58 | 7.45 | 1.039 | 1.021 | `0xe988b7cf` |
| fannkuch | 1 | 151.86 | 99.64 | 147.51 | **0.656** | **0.971** | 143.59 | 88.30 | 130.56 | 0.615 | 0.909 | `0x91ce352d` |
| sha256 | 34 | 44.77 | 39.58 | 40.79 | **0.884** | **0.911** | 44.67 | 38.92 | 40.54 | 0.871 | 0.908 | `0xacc5f6a6` |
| chacha20 | 90 | 47.68 | 44.20 | 45.42 | **0.927** | **0.953** | 47.48 | 43.23 | 44.56 | 0.911 | 0.938 | `0x6fbf0e61` |
| crc32 | 244 | 44.16 | 38.39 | 40.71 | **0.869** | **0.922** | 40.14 | 38.38 | 40.68 | 0.956 | 1.014 | `0x842f4aad` |
| quicksort | 7 | 38.16 | 50.40 | 54.43 | **1.321** | **1.426** | 31.47 | 40.98 | 42.78 | 1.302 | 1.360 | `0x641a3d00` |
| xorshift64 | 1250000 | 47.51 | 43.75 | 45.01 | **0.921** | **0.947** | 45.00 | 43.75 | 45.00 | 0.972 | 1.000 | `0xa4993ac61cfc753d` |
| jacobi2d | 6 | 55.00 | 56.63 | 56.93 | **1.030** | **1.035** | 3.44 | 5.17 | 5.36 | 1.505 | 1.561 | `0x766f221f` |
| binary_trees | 1 | 615.16 | 533.02 | 556.89 | **0.866** | **0.905** | 465.00 | 345.80 | 360.74 | 0.744 | 0.776 | `0x568c4a97` |
| **geomean** | | | | | **0.918** | **0.981** | | | | 0.957 | 1.057 | |

The f64 kernels: calls of the stubbed f64 helpers (same count = same f64 work), the share of (a)'s cycles
spent in the helper hooks (the same for every engine), and the ratios of the cycles outside the hooks.

| benchmark | helper calls a / b / c | hook share of (a) | b/a outside the hooks | c/a outside the hooks |
|---|--:|--:|--:|--:|
| matmul | 1833985 / 1833985 / 1833985 | 0.850 | 0.975 | 1.223 |
| nbody | 320320 / 320320 / 320358 | 0.892 | 1.049 | 1.072 |
| mandelbrot | 1130865 / 1130865 / 1130865 | 0.865 | 1.022 | 1.012 |
| jacobi2d | 594672 / 594672 / 594672 | 0.881 | 1.248 | 1.295 |

## Variants of (a): what clang's own choices are worth

`a-unroll`: the wasm32 TTI's unrolling preferences by hand (`-mllvm -unroll-runtime -mllvm -unroll-allow-partial
-mllvm -unroll-partial-threshold=30`; unlike the wasm32 TTI this also unrolls loops with calls, which is why fib gets
worse). `a-tune`: `-mtune=sifive-7-series`, an in-order scheduling model and RISC-V's own partial/runtime unrolling of
small call-free loops. `a-nobuiltin`: `-fno-builtin`, so no loop becomes a call of bench.h's byte-wise
`memcpy`/`memset`. `a-best`: `a-tune` and `a-nobuiltin` together. All checksums equal (b)'s.

Variants of (a): the same sources and placement, other clang flags (see the method). Cycles in millions;
b over each; the last columns: the fastest native engine and b over it.

| benchmark | a | a-unroll | a-tune | a-nobuiltin | a-best | b | b/a | b/a-unroll | b/a-tune | b/a-nobuiltin | b/a-best | fastest native | b/fastest | c/fastest |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|--:|--:|
| fib | 58.38 | 82.76 | 58.38 | 58.38 | 58.38 | 37.07 | 0.635 | 0.448 | 0.635 | 0.635 | 0.635 | a | **0.635** | 0.691 |
| sieve | 1327.52 | 1311.72 | 1299.06 | 1327.52 | 1298.01 | 1356.17 | 1.022 | 1.034 | 1.044 | 1.022 | 1.045 | a-best | **1.045** | 1.097 |
| matmul | 168.67 | 167.26 | 166.23 | 168.48 | 166.14 | 168.04 | 0.996 | 1.005 | 1.011 | 0.997 | 1.011 | a-best | **1.011** | 1.050 |
| nbody | 38.10 | 38.10 | 38.09 | 38.10 | 38.11 | 38.30 | 1.005 | 1.005 | 1.006 | 1.005 | 1.005 | a-tune | **1.006** | 1.008 |
| mandelbrot | 93.64 | 93.64 | 93.16 | 93.64 | 93.16 | 93.96 | 1.003 | 1.003 | 1.009 | 1.003 | 1.009 | a-tune | **1.009** | 1.027 |
| fannkuch | 151.86 | 126.64 | 112.77 | 96.76 | 86.46 | 99.64 | 0.656 | 0.787 | 0.884 | 1.030 | 1.152 | a-best | **1.152** | 1.706 |
| sha256 | 44.77 | 44.74 | 39.14 | 44.78 | 39.14 | 39.58 | 0.884 | 0.885 | 1.011 | 0.884 | 1.011 | a-best | **1.011** | 1.042 |
| chacha20 | 47.68 | 47.66 | 47.12 | 47.68 | 47.12 | 44.20 | 0.927 | 0.927 | 0.938 | 0.927 | 0.938 | a-tune | **0.938** | 0.964 |
| crc32 | 44.16 | 38.13 | 36.61 | 44.16 | 36.61 | 38.39 | 0.869 | 1.007 | 1.049 | 0.869 | 1.049 | a-tune | **1.049** | 1.112 |
| quicksort | 38.16 | 37.30 | 39.99 | 38.16 | 39.99 | 50.40 | 1.321 | 1.351 | 1.260 | 1.321 | 1.260 | a-unroll | **1.351** | 1.459 |
| xorshift64 | 47.51 | 46.25 | 44.07 | 47.51 | 44.07 | 43.75 | 0.921 | 0.946 | 0.993 | 0.921 | 0.993 | a-tune | **0.993** | 1.021 |
| jacobi2d | 55.00 | 54.99 | 54.28 | 55.00 | 54.28 | 56.63 | 1.030 | 1.030 | 1.043 | 1.030 | 1.043 | a-tune | **1.043** | 1.049 |
| binary_trees | 615.16 | 614.81 | 655.55 | 615.16 | 655.55 | 533.02 | 0.866 | 0.867 | 0.813 | 0.866 | 0.813 | a-unroll | **0.867** | 0.906 |
| **geomean** |  |  |  |  |  |  | **0.918** | **0.922** | **0.966** | **0.951** | **0.986** | | **0.996** | 1.063 |

Stack placement check: (a) with its stack in PSRAM above .bss (where clang's wasm keeps its shadow stack)
over (a) with the stack in SRAM (the native stack of our images).

| benchmark | a Mcycles | a-psram Mcycles | a-psram / a | checksum equal |
|---|--:|--:|--:|:-:|
| fib | 58.38 | 58.38 | 1.0000 | yes |
| sieve | 1327.52 | 1327.52 | 1.0000 | yes |
| matmul | 168.67 | 168.67 | 1.0000 | yes |
| nbody | 38.10 | 38.10 | 1.0000 | yes |
| mandelbrot | 93.64 | 93.64 | 1.0000 | yes |
| fannkuch | 151.86 | 151.86 | 1.0000 | yes |
| sha256 | 44.77 | 44.77 | 1.0000 | yes |
| chacha20 | 47.68 | 47.68 | 1.0000 | yes |
| crc32 | 44.16 | 44.16 | 1.0000 | yes |
| quicksort | 38.16 | 38.16 | 1.0000 | yes |
| xorshift64 | 47.51 | 47.51 | 1.0000 | yes |
| jacobi2d | 55.00 | 55.00 | 1.0000 | yes |
| binary_trees | 615.16 | 615.29 | 1.0002 | yes |

## Event breakdowns where (b) loses by more than 10 %

Against (a) as briefed:

#### quicksort: b/a = 1.321 (n = 7)

| cycles by event group | (a) Mcycles | (b) Mcycles | b − a Mcycles | share of the gap |
|---|--:|--:|--:|--:|
| instructions (retire) | 31.47 | 40.98 | 9.51 | 78 % |
| load-use interlock (hz.load) | 0.25 | 2.50 | 2.24 | 18 % |
| mul/div interlock (hz.mul, hz.div) | 0.00 | 0.00 | -0.00 | -0 % |
| taken branches/jumps, BTB hit (br.hit0/1/2) | 0.02 | 0.02 | 0.00 | 0 % |
| taken, not in BTB (br.nobtb) | 0.07 | 0.11 | 0.04 | 0 % |
| mispredicted (br.mis) | 5.92 | 6.35 | 0.43 | 4 % |
| returns, indirect jumps (ret.*, jalr) | 0.01 | 0.01 | 0.00 | 0 % |
| data memory (d.*, s.*, wb) | 0.42 | 0.42 | 0.00 | 0 % |
| **total** | 38.16 | 50.40 | 12.23 | 100 % |

| events (millions) | (a) | (b) | b/a |
|---|--:|--:|--:|
| retired instructions | 31.467 | 40.981 | 1.302 |
| loads | 4.807 | 4.956 | 1.031 |
| stores | 2.468 | 2.421 | 0.981 |
| branches | 6.408 | 11.681 | 1.823 |
| taken | 3.351 | 3.804 | 1.135 |
| jumps | 0.752 | 0.378 | 0.502 |
| calls | 0.024 | 0.024 | 1.000 |
| muldiv | 0.000 | 0.000 | 1.000 |
| hooks | 0.000 | 0.000 | inf |
| hz.load events | 0.253 | 2.496 | 9.852 |
| hz.mul events | 0.000 | 0.000 | 0.778 |
| br.mis events | 1.618 | 1.736 | 1.073 |
| br.nobtb events | 0.035 | 0.057 | 1.623 |
| ret.miss events | 0.000 | 0.000 | 1.000 |
| d.l2 events | 0.041 | 0.041 | 1.001 |
| s.l2 events | 0.014 | 0.014 | 1.000 |

Against `a-best` (clang tuned for an in-order core):

#### fannkuch: b/a-best = 1.152 (n = 1)

| cycles by event group | (a-best) Mcycles | (b) Mcycles | b − a-best Mcycles | share of the gap |
|---|--:|--:|--:|--:|
| instructions (retire) | 78.71 | 88.30 | 9.59 | 73 % |
| load-use interlock (hz.load) | 0.62 | 0.62 | -0.00 | -0 % |
| mul/div interlock (hz.mul, hz.div) | 0.00 | 0.00 | -0.00 | -0 % |
| taken branches/jumps, BTB hit (br.hit0/1/2) | 0.06 | 0.78 | 0.72 | 5 % |
| taken, not in BTB (br.nobtb) | 0.78 | 0.16 | -0.62 | -5 % |
| mispredicted (br.mis) | 6.29 | 9.78 | 3.49 | 26 % |
| returns, indirect jumps (ret.*, jalr) | 0.00 | 0.00 | 0.00 | 0 % |
| data memory (d.*, s.*, wb) | 0.00 | 0.00 | 0.00 | 0 % |
| instruction fetch (i.*) | 0.00 | 0.00 | 0.00 | 0 % |
| **total** | 86.46 | 99.64 | 13.18 | 100 % |

| events (millions) | (a-best) | (b) | b/a-best |
|---|--:|--:|--:|
| retired instructions | 78.709 | 88.298 | 1.122 |
| loads | 16.484 | 16.242 | 0.985 |
| stores | 14.833 | 14.833 | 1.000 |
| branches | 13.552 | 20.029 | 1.478 |
| taken | 5.074 | 5.524 | 1.089 |
| jumps | 0.544 | 2.778 | 5.104 |
| calls | 0.000 | 0.000 | inf |
| muldiv | 0.000 | 0.000 | 1.000 |
| hooks | 0.000 | 0.000 | inf |
| hz.load events | 0.624 | 0.624 | 1.000 |
| hz.mul events | 0.000 | 0.000 | 0.500 |
| br.mis events | 1.719 | 2.673 | 1.555 |
| br.nobtb events | 0.392 | 0.081 | 0.206 |
| ret.miss events | 0.000 | 0.000 | 1.000 |
| s.psram events | 0.000 | 0.000 | 1.500 |
| i.psram events | 0.000 | 0.000 | 1.200 |

#### quicksort: b/a-best = 1.260 (n = 7)

| cycles by event group | (a-best) Mcycles | (b) Mcycles | b − a-best Mcycles | share of the gap |
|---|--:|--:|--:|--:|
| instructions (retire) | 28.24 | 40.98 | 12.74 | 122 % |
| load-use interlock (hz.load) | 4.13 | 2.50 | -1.64 | -16 % |
| mul/div interlock (hz.mul, hz.div) | 0.00 | 0.00 | 0.00 | 0 % |
| taken branches/jumps, BTB hit (br.hit0/1/2) | 0.10 | 0.02 | -0.08 | -1 % |
| taken, not in BTB (br.nobtb) | 0.92 | 0.11 | -0.80 | -8 % |
| mispredicted (br.mis) | 6.17 | 6.35 | 0.18 | 2 % |
| returns, indirect jumps (ret.*, jalr) | 0.01 | 0.01 | 0.00 | 0 % |
| data memory (d.*, s.*, wb) | 0.42 | 0.42 | 0.00 | 0 % |
| **total** | 39.99 | 50.40 | 10.40 | 100 % |

| events (millions) | (a-best) | (b) | b/a-best |
|---|--:|--:|--:|
| retired instructions | 28.237 | 40.981 | 1.451 |
| loads | 4.831 | 4.956 | 1.026 |
| stores | 2.492 | 2.421 | 0.971 |
| branches | 5.996 | 11.681 | 1.948 |
| taken | 2.062 | 3.804 | 1.845 |
| jumps | 0.897 | 0.378 | 0.421 |
| calls | 0.024 | 0.024 | 1.000 |
| muldiv | 0.000 | 0.000 | 1.000 |
| hooks | 0.000 | 0.000 | inf |
| hz.load events | 4.131 | 2.496 | 0.604 |
| hz.mul events | 0.000 | 0.000 | 2.333 |
| br.mis events | 1.688 | 1.736 | 1.029 |
| br.nobtb events | 0.458 | 0.057 | 0.124 |
| ret.miss events | 0.000 | 0.000 | 1.000 |
| d.l2 events | 0.041 | 0.041 | 1.000 |
| s.l2 events | 0.014 | 0.014 | 1.000 |

fannkuch against `a-best`: the flip loop (`perm[i] <-> perm[j]`). a-best unrolls it by four, 7 instructions per swap
and no checks; ours is 12 per swap: `bgeu t4,a7` and `bgeu t3,s10` (two checks), `add s1,s11,t3` (the base add on
the `j` side, whose start `k*4 + 1120` is not a constant, so `nativ.ts` keeps it an offset; the `i` side starts at a
constant and is native), three increments, and the loop is entered by a jump into its middle (2.78 M jumps against
0.54 M). The extra branches also mispredict more (2.67 M against 1.72 M).

## Where (b) loses: quicksort

quicksort is the only kernel where (b) needs more than 1.10 of (a)'s cycles, and it loses against every clang
configuration (1.26 to 1.35).
The breakdown against (a) (below) puts 78 % of the gap in retired instructions, 18 % in load-use interlocks and 4 %
in mispredictions; memory is identical. The extra instructions are almost all conditional branches (11.68 M against
6.41 M) plus one add per access.

The hot loops, `do i++; while (v[i] < pivot);` (the `j` loop and the insertion sort are alike), from
`30-rv32-gap3.ts --prof quicksort --engine a|b`:

```
(a) clang riscv32, 4 instructions, 1.64 M iterations    (b) clang wasm32 → ours, 6 instructions
  lw    a3, 0(a2)                                          addi  a0, a0, 1           # i
  addi  a1, a1, 1           # i                            addi  a1, a1, 4           # byte offset of v[i]
  addi  a2, a2, 4           # &v[i+1]                      bgeu  a1, s10, trap       # bounds check
  bltu  a3, a0, loop        # 2.34 cycles                  add   a5, s11, a1         # + memory base
                                                           lw    a4, 0(a5)
                                                           bltu  a4, a3, loop        # 3.31 cycles: load-use stall
```

Three things, in order of size:

1. **The bounds check** (`bgeu a1, s10`): 5.29 M executed checks in all, which is the whole excess of conditional
   branches (11.68 M − 6.41 M = 5.27 M). The loop's exit depends on the data, so the check cannot be hoisted; only
   a guard region behind the linear memory would remove it (an access there faulting in hardware, possibly through
   the P4's PMP; not verified). That is a runtime design change (CTK-007: "RV32 has no guard region").
2. **The base add** (`add a5, s11, a1`): 5.28 M executed in all, 3.36 M of them in the two scan loops. `nativ.ts`
   would carry the offset as a native address (`q = s11 + x`, check `bgeu q, lim`, then `lw 0(q)`), but it requires
   a constant start when the loop has a check (nativ.ts line 87, for its no-wrap argument), and this loop starts at
   `i*4 + 1024`. A variable start with one check of the start on the entry edge would keep the argument and drop
   the add.
3. **The load-use stall** (2.24 M cycles): the loop branch reads the loaded value in the next instruction. The
   independent `addi a0, a0, 1` could move between the load and the branch, but the check branch before the load
   keeps the scheduler from moving it down. Letting ALU instructions cross a trap-only check (the trap path needs no
   live values) would hide the stall.

Checks and base adds are 10.6 M of (b)'s 40.98 M instructions, more than the whole instruction gap (9.51 M; the rest
of our code is a little leaner, e.g. half the jumps). (1) is the largest and the most expensive to fix; (2) (about
3.4 M instructions, 7 % of (b)'s cycles) and (3) (up to 2.2 M cycles, 4 %) are local to `nativ.ts` and `sched.ts`.

## Where (b) wins, and why

- **fib (0.635) and binary_trees (0.87): recursive inlining.** Our backend inlines `fib`, `bottom_up` and `check`
  into themselves (fib three levels deep), so it makes about a quarter (fib) or a third (binary_trees: 5.45 M calls
  of `bottom_up` against 14.99 M) of the calls. Clang does not inline a recursive function into itself at -O2; its
  `fib` is one accumulator loop with a full prologue and epilogue on every call, leaves included. No clang variant
  changes this.
- **crc32, sieve, xorshift64: unrolling that clang gives the wasm32 target but not generic riscv32.** The wasm32
  TTI asks for partial and runtime unrolling (threshold 30), the generic RISC-V target for neither, so module (b)
  arrives unrolled (crc32 and xorshift64 by two) and (a) does not. With `-mtune=sifive-7-series` clang unrolls
  riscv32 too (by eight) and catches up or passes (crc32 a-tune 36.61 against b 38.39).
- **Scheduling for the P4's latencies.** Clang's generic riscv32 target has no scheduling model: crc32's `lbu
  a1,0(a3); xor a1,a2` stalls on every byte, and xorshift64 (a) waits 2.50 M cycles on multiply results (`hz.mul`;
  (b) none). Our `sched.ts` places loads and multiplies ahead of their uses. The in-order model of
  `-mtune=sifive-7-series` closes most of this (sha256 a-tune 39.14 against b 39.58; xorshift64 a-tune 44.07 against
  43.75).
- **chacha20 (0.927; 0.938 against a-tune):** (b) retires fewer instructions (43.23 M against 46.70 M for a-tune) and
  makes less than half the stores (0.78 M against 1.86 M); I did not analyze it further.
- **fannkuch (0.656): a harness artifact.** Both targets turn `for (i…) perm[i] = perm1[i]` into a 36-byte
  `llvm.memcpy`; the wasm32 backend expands it inline, the riscv32 backend calls `memcpy` (9 word stores are over
  LLVM's default limit of 8 for an inline copy, `MaxStoresPerMemcpy`), which is bench.h's byte loop: 45 % of (a)'s
  cycles. With `-fno-builtin` the copy stays a loop and (a) takes 96.76 Mcycles, 0.97 of (b); with the in-order
  tuning as well (`a-best`, which also unrolls the flip loop) 86.46, and (b) loses 1.152 (above).

## The f64 kernels

matmul, nbody, mandelbrot and jacobi2d make exactly the same f64 helper calls in (a) and (b), and the hooks are
85-89 % of their cycles, so the totals differ by at most 3 %. Outside the hooks, (b) needs 0.975 (matmul) to 1.248
(jacobi2d) of (a)'s cycles: jacobi2d's stencil runs 1.5 times the instructions (address arithmetic and checks per
point). On the board this is noise next to the soft-float.

## What would help our RV32 backend (for the ranked list)

| change | evidence | expected gain on the model | cost, risk |
|---|---|---|---|
| `nativ.ts`: accept a non-constant start when the loop has a check, by checking the start once on the entry edge | quicksort's two scan loops (3.36 M base adds), fannkuch's `j` side of the flip loop | quicksort about −7 % of (b)'s cycles, fannkuch a few % | small; the no-wrap argument needs the entry check |
| `sched.ts`: let independent ALU instructions move across a trap-only bounds check into a load's shadow | quicksort: 2.24 M load-use stall cycles more than (a), the scan-loop branch at 3.31 cycles against 2.34 | quicksort up to −4 % | small to medium; trap paths need no live values |
| unroll small call-free loops in the backend (or in ctk-c), as `-mtune=sifive-7-series` does | crc32 (a-tune 36.61 against b 38.39), fannkuch flip loop (a-best unrolls by 4), sieve, jacobi2d | 1-5 % on those kernels; matters more for (c), whose modules are not unrolled by clang | medium; code size |
| a guard region behind the linear memory (a hardware fault, e.g. PMP, instead of explicit checks; feasibility not checked) | quicksort 5.29 M checks of 40.98 M instructions; fannkuch 20.0 M branches against 13.6 M | quicksort about −10 %, fannkuch several % | large: runtime and trap handler design; CTK-007 chose explicit checks |
| keep the recursive self-inlining | fib 0.635, binary_trees 0.87 of (a) | — | — |

## Method

**Kernels and sizes.** The 13 kernels of `apps/wasm/bench/src/*.c`, sources unchanged, at the P4 sizes (the `-D`
defines of `apps/wasm/bench/p4.ts`), called as `bench_run(n)` with n = max(1, round(P4 n / 8)), the n of CTK-008's
model table. One warm-up call `bench_run(1)` when n > 1, then the measured call `bench_run(n)` on the same machine
(caches and predictors warm); counters are the difference of two `CycleModel.counters()` snapshots.

**Engines.**

| engine | compiler | how it runs |
|---|---|---|
| (a) `a` | `clang --target=riscv32 -march=rv32imafc -mabi=ilp32f -O2 -nostdlib -fno-math-errno -Wall -Wextra -Werror` (clang 18.1.3) | linked by rust-lld as ld.lld (`-flavor gnu`, LLD 20.1.5) with a linker script; the ELF's PT_LOAD segments mapped into a `Machine`; `CycleModel.call(bench_run, [n], { sp })` |
| (b) `b` | `clang --target=wasm32 -O2 -nostdlib`, `rust-lld -flavor wasm --no-entry --export=bench_run` (= `p4.ts wasm-build`; byte-identical to the c worktree's modules) → `compileRv32Image` (default options) | `EmuRuntime` with the board map, as CTK-007 `scripts/81-model-bench.ts` |
| (c) `c` | ctk-c (`compile(…, { opt: 1 })`, freestanding, as CTK-008 `scripts/20-bench-images.ts`) → `compileRv32Image` | as (b) |

`-mabi=ilp32f` matches the helper library and our backend (clang's default for rv32imafc is ilp32; doubles are passed
alike in both). `-fno-math-errno` makes `__builtin_sqrt` a plain call of `sqrt`, as wasm's `f64.sqrt` is in our
backend (and as the x86-64 native build, `nativeCflags`).

**Placement: the same classes for every engine** (the board map of CTK-007 script 81, `BOARD_LAYOUT`):

| what | (a) clang riscv32 | (b), (c) our images | memory class in the model |
|---|---|---|---|
| code | `.text` at 0x4b000000 | image code at 0x4b000000 | PSRAM (through L1 I and L2) |
| C data (`.rodata`, `.data`, `.bss`) | at 0x48000400 | the linear memory at 0x48000000; wasm-ld puts the data at offset 1024 = 0x48000400 | PSRAM (through L1 D and L2) |
| stack | native stack, SRAM 0x4ff40000-0x4ff80000, sp = 0x4ff7fff0 at entry | native stack (spills, saves): the same; clang's shadow stack (address-taken locals): the linear memory, PSRAM | SRAM / PSRAM |
| contexts, global cells | none | SRAM 0x4ff00000 | SRAM |
| f64/i64 helpers (libgcc, newlib libm) | the helper library at 0x40800000, its symbols given to the linker with `--defsym` | the same library, same addresses | flash |
| f64 helper costs | `stubF64Helpers` with CTK-007 `various/r4-model/rom-f64-cycles.json` (the P4 ROM's measured cost per call: `__adddf3` 74, `__muldf3` 82.6, `__divdf3` 275.8, `sqrt` 720.3, compares 22.4, `__floatsidf` 64.1 cycles, …) | the same | hook |

The one placement difference (local arrays of (a) in SRAM, of (b) in PSRAM) does not matter: engine `a-psram`, (a)
with its whole stack 64 KiB above `.bss` in PSRAM as wasm-ld places the shadow stack, gives the same cycles to four
digits on all 13 (table below). Both are L1 hits; the model charges an L1 D miss to SRAM 9.0 cycles and to L2 8.2.

**Helpers.** Clang's riscv32 objects need only stubbed helpers: jacobi2d `__adddf3 __divdf3 __floatunsidf __muldf3`,
mandelbrot `__adddf3 __floatunsidf __gtdf2 __muldf3 __subdf3`, matmul `__adddf3 __floatunsidf __muldf3`, nbody
`__adddf3 __divdf3 __muldf3 __subdf3 sqrt`, the rest none. Nothing is missing from the emulator.

**Correctness gate.** Every engine's checksum equals (b)'s, for all 13 kernels and all variants (script 30 exits 1
otherwise).

## Reproduce

```
cd ttmp/2026/12/06/CTK-014--*/scripts
node --conditions=ctk-source --stack-size=4000 30-rv32-gap3.ts --out ../various/rv32-gap3.json \
  --engines a,b,c,a-psram,a-unroll,a-tune,a-nobuiltin,a-best --jobs 3          # ~20 min on the laptop, 3 workers
python3 31-rv32-gap3-table.py ../various/rv32-gap3.json                        # the tables above
python3 31-rv32-gap3-table.py ../various/rv32-gap3.json --ref a-best --only-breakdown
node --conditions=ctk-source --stack-size=4000 30-rv32-gap3.ts --prof quicksort --engine b   # per-pc cycle listing
```

Builds go to `$TMPDIR/ctk014-rv32` (`--build DIR`); `--rebuild` forces them. Needs clang 18 with the riscv32 and
wasm32 targets and rust-lld from rustup (used both as wasm-ld and, with `-flavor gnu`, as ld.lld; there is no
`ld.lld` on the laptop).
