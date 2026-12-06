# Benchmark results: 2026-12-06, bling

- **Machine:** unknown, 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia.
- **CPU frequency:** driver cppc_cpufreq, governor performance, EPP ?, turbo ?. Load average at start 1.08 1.12 1.15, at end 1.04 1.06 1.09.
- **Tools:** Ubuntu clang version 18.1.3 (1ubuntu1); LLD 23.1.5; go version go1.26.6 linux/arm64; wazero v1.9.0; node v26.8.1.
- **Method:** each time is the median of 9 timed calls of `bench_run(n)` after 1 untimed warm-up call(s), in a fresh process per engine and benchmark; wazero's interpreter makes 3 timed calls at the smaller n_interp. Compilation and instantiation are not timed in the call times. Every engine's checksum agrees with native's: yes.

## Times (median, ms)

| benchmark | n | native | native-novec | wazero-compiler | wazero-compiler+simd | gcc | ours | ours+simd | ours-checked | ours-checked+simd | wazero compile |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 1000 | 350 | 362 | 731 | 731 | 248 | 318 | 322 | 326 | 326 | 0.2 |
| sieve | 32 | 328 | 456 | 633 | 511 | 456 | 420 | 351 | 424 | 351 | 0.4 |
| matmul | 140 | 218 | 658 | 1580 | 883 | 310 | 475 | 238 | 478 | 239 | 0.4 |
| nbody | 11000000 | 322 | 380 | 614 | 474 | 337 | 415 | 358 | 418 | 371 | 0.7 |
| mandelbrot | 96 | 327 | 326 | 406 | 406 | 319 | 322 | 322 | 322 | 322 | 0.3 |
| fannkuch | 30 | 289 | 290 | 415 | 419 | 282 | 281 | 297 | 290 | 303 | 0.7 |
| sha256 | 7500 | 349 | 350 | 573 | 616 | 607 | 425 | 448 | 426 | 455 | 0.6 |
| chacha20 | 22000 | 383 | 382 | 547 | 1409 | 427 | 400 | 1161 | 400 | 1156 | 0.4 |
| crc32 | 17000 | 501 | 501 | 733 | 732 | 502 | 501 | 501 | 501 | 501 | 0.3 |
| quicksort | 34 | 304 | 308 | 519 | 526 | 313 | 312 | 315 | 323 | 321 | 0.5 |
| xorshift64 | 200000000 | 154 | 154 | 334 | 334 | 154 | 154 | 154 | 154 | 154 | 0.2 |
| jacobi2d | 2250 | 250 | 522 | 2125 | 1074 | 246 | 437 | 351 | 440 | 481 | 0.4 |
| binary_trees | 10 | 407 | 416 | 587 | 587 | 156 | 348 | 348 | 371 | 370 | 0.5 |

## Time relative to native (lower is faster; 1.00 = native clang -O2)

| benchmark | native-novec | wazero-compiler | wazero-compiler+simd | gcc | ours | ours+simd | ours-checked | ours-checked+simd |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 1.04 | 2.09 | 2.09 | 0.71 | 0.91 | 0.92 | 0.93 | 0.93 |
| sieve | 1.39 | 1.93 | 1.56 | 1.39 | 1.28 | 1.07 | 1.29 | 1.07 |
| matmul | 3.02 | 7.25 | 4.05 | 1.42 | 2.18 | 1.09 | 2.19 | 1.10 |
| nbody | 1.18 | 1.91 | 1.47 | 1.05 | 1.29 | 1.11 | 1.30 | 1.15 |
| mandelbrot | 1.00 | 1.24 | 1.24 | 0.98 | 0.99 | 0.99 | 0.99 | 0.99 |
| fannkuch | 1.01 | 1.44 | 1.45 | 0.98 | 0.97 | 1.03 | 1.00 | 1.05 |
| sha256 | 1.00 | 1.64 | 1.76 | 1.74 | 1.22 | 1.28 | 1.22 | 1.30 |
| chacha20 | 1.00 | 1.43 | 3.68 | 1.12 | 1.04 | 3.03 | 1.05 | 3.02 |
| crc32 | 1.00 | 1.46 | 1.46 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| quicksort | 1.01 | 1.71 | 1.73 | 1.03 | 1.03 | 1.04 | 1.06 | 1.06 |
| xorshift64 | 1.00 | 2.17 | 2.17 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| jacobi2d | 2.09 | 8.50 | 4.30 | 0.98 | 1.75 | 1.40 | 1.76 | 1.92 |
| binary_trees | 1.02 | 1.44 | 1.44 | 0.38 | 0.86 | 0.85 | 0.91 | 0.91 |
| **geometric mean** | **1.20** | **2.10** | **1.99** | **1.00** | **1.15** | **1.15** | **1.17** | **1.19** |

## Time relative to wazero's compiler (lower is faster; 1.00 = wazero)

| benchmark | native | native-novec | wazero-compiler+simd | gcc | ours | ours+simd | ours-checked | ours-checked+simd |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 0.48 | 0.50 | 1.00 | 0.34 | 0.43 | 0.44 | 0.45 | 0.45 |
| sieve | 0.52 | 0.72 | 0.81 | 0.72 | 0.66 | 0.69 | 0.67 | 0.69 |
| matmul | 0.14 | 0.42 | 0.56 | 0.20 | 0.30 | 0.27 | 0.30 | 0.27 |
| nbody | 0.52 | 0.62 | 0.77 | 0.55 | 0.67 | 0.76 | 0.68 | 0.78 |
| mandelbrot | 0.80 | 0.80 | 1.00 | 0.79 | 0.79 | 0.79 | 0.79 | 0.79 |
| fannkuch | 0.70 | 0.70 | 1.01 | 0.68 | 0.68 | 0.71 | 0.70 | 0.72 |
| sha256 | 0.61 | 0.61 | 1.08 | 1.06 | 0.74 | 0.73 | 0.74 | 0.74 |
| chacha20 | 0.70 | 0.70 | 2.57 | 0.78 | 0.73 | 0.82 | 0.73 | 0.82 |
| crc32 | 0.68 | 0.68 | 1.00 | 0.69 | 0.68 | 0.68 | 0.68 | 0.68 |
| quicksort | 0.59 | 0.59 | 1.01 | 0.60 | 0.60 | 0.60 | 0.62 | 0.61 |
| xorshift64 | 0.46 | 0.46 | 1.00 | 0.46 | 0.46 | 0.46 | 0.46 | 0.46 |
| jacobi2d | 0.12 | 0.25 | 0.51 | 0.12 | 0.21 | 0.33 | 0.21 | 0.45 |
| binary_trees | 0.69 | 0.71 | 1.00 | 0.27 | 0.59 | 0.59 | 0.63 | 0.63 |
| **geometric mean** | **0.48** | **0.57** | **0.95** | **0.48** | **0.55** | **0.58** | **0.56** | **0.60** |

An engine named `+simd` runs the modules built with `-msimd128` and is compared with wazero-compiler+simd, wazero on the same modules; wazero-compiler+simd is compared with wazero on the scalar modules.
