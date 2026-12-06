# Benchmark results: 2026-12-06, bling

- **Machine:** unknown, 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia.
- **CPU frequency:** driver cppc_cpufreq, governor performance, EPP ?, turbo ?. Load average at start 1.04 1.55 1.26, at end 1 1.1 1.15.
- **Tools:** Ubuntu clang version 18.1.3 (1ubuntu1); LLD 23.1.5; go version go1.26.6 linux/arm64; wazero v1.9.0; node v26.8.1.
- **Method:** each time is the median of 9 timed calls of `bench_run(n)` after 1 untimed warm-up call(s), in a fresh process per engine and benchmark; wazero's interpreter makes 3 timed calls at the smaller n_interp. Compilation and instantiation are not timed in the call times. Every engine's checksum agrees with native's: yes.

## Times (median, ms)

| benchmark | n | native | native-novec | wazero-compiler | wazero-compiler+simd | gcc | ours | ours+simd | ours-checked | ours-checked+simd | wazero compile |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 1000 | 350 | 362 | 731 | 731 | 248 | 318 | 320 | 326 | 328 | 0.2 |
| sieve | 32 | 324 | 458 | 632 | 518 | 457 | 421 | 351 | 425 | 352 | 0.4 |
| matmul | 140 | 219 | 658 | 1580 | 883 | 309 | 475 | 237 | 478 | 239 | 0.4 |
| nbody | 11000000 | 322 | 380 | 615 | 473 | 337 | 415 | 358 | 418 | 371 | 0.7 |
| mandelbrot | 96 | 327 | 326 | 406 | 406 | 319 | 322 | 322 | 322 | 322 | 0.2 |
| fannkuch | 30 | 289 | 291 | 415 | 418 | 282 | 281 | 297 | 290 | 303 | 0.7 |
| sha256 | 7500 | 349 | 350 | 573 | 616 | 608 | 425 | 448 | 426 | 455 | 0.6 |
| chacha20 | 22000 | 383 | 382 | 547 | 1409 | 427 | 400 | 1161 | 400 | 1156 | 0.4 |
| crc32 | 17000 | 501 | 501 | 733 | 733 | 502 | 501 | 501 | 501 | 501 | 0.3 |
| quicksort | 34 | 304 | 308 | 519 | 525 | 313 | 312 | 315 | 323 | 321 | 0.4 |
| xorshift64 | 200000000 | 154 | 154 | 334 | 334 | 154 | 154 | 154 | 154 | 154 | 0.2 |
| jacobi2d | 2250 | 251 | 522 | 2123 | 1074 | 246 | 438 | 352 | 439 | 446 | 0.4 |
| binary_trees | 10 | 417 | 407 | 602 | 589 | 155 | 348 | 348 | 371 | 370 | 0.5 |

## Time relative to native (lower is faster; 1.00 = native clang -O2)

| benchmark | native-novec | wazero-compiler | wazero-compiler+simd | gcc | ours | ours+simd | ours-checked | ours-checked+simd |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 1.03 | 2.09 | 2.09 | 0.71 | 0.91 | 0.91 | 0.93 | 0.94 |
| sieve | 1.41 | 1.95 | 1.60 | 1.41 | 1.30 | 1.08 | 1.31 | 1.09 |
| matmul | 3.01 | 7.22 | 4.04 | 1.41 | 2.17 | 1.09 | 2.18 | 1.09 |
| nbody | 1.18 | 1.91 | 1.47 | 1.05 | 1.29 | 1.11 | 1.30 | 1.15 |
| mandelbrot | 1.00 | 1.24 | 1.24 | 0.98 | 0.99 | 0.99 | 0.99 | 0.99 |
| fannkuch | 1.01 | 1.44 | 1.45 | 0.98 | 0.97 | 1.03 | 1.00 | 1.05 |
| sha256 | 1.00 | 1.64 | 1.76 | 1.74 | 1.22 | 1.28 | 1.22 | 1.30 |
| chacha20 | 1.00 | 1.43 | 3.68 | 1.12 | 1.04 | 3.03 | 1.05 | 3.02 |
| crc32 | 1.00 | 1.46 | 1.46 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| quicksort | 1.01 | 1.71 | 1.73 | 1.03 | 1.03 | 1.04 | 1.06 | 1.06 |
| xorshift64 | 1.00 | 2.16 | 2.17 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| jacobi2d | 2.08 | 8.48 | 4.29 | 0.98 | 1.75 | 1.40 | 1.75 | 1.78 |
| binary_trees | 0.98 | 1.44 | 1.41 | 0.37 | 0.83 | 0.83 | 0.89 | 0.89 |
| **geometric mean** | **1.20** | **2.10** | **1.99** | **1.00** | **1.15** | **1.14** | **1.16** | **1.18** |

## Time relative to wazero's compiler (lower is faster; 1.00 = wazero)

| benchmark | native | native-novec | wazero-compiler+simd | gcc | ours | ours+simd | ours-checked | ours-checked+simd |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 0.48 | 0.49 | 1.00 | 0.34 | 0.43 | 0.44 | 0.45 | 0.45 |
| sieve | 0.51 | 0.73 | 0.82 | 0.72 | 0.67 | 0.68 | 0.67 | 0.68 |
| matmul | 0.14 | 0.42 | 0.56 | 0.20 | 0.30 | 0.27 | 0.30 | 0.27 |
| nbody | 0.52 | 0.62 | 0.77 | 0.55 | 0.67 | 0.76 | 0.68 | 0.78 |
| mandelbrot | 0.80 | 0.80 | 1.00 | 0.79 | 0.79 | 0.79 | 0.79 | 0.79 |
| fannkuch | 0.70 | 0.70 | 1.01 | 0.68 | 0.68 | 0.71 | 0.70 | 0.73 |
| sha256 | 0.61 | 0.61 | 1.08 | 1.06 | 0.74 | 0.73 | 0.74 | 0.74 |
| chacha20 | 0.70 | 0.70 | 2.57 | 0.78 | 0.73 | 0.82 | 0.73 | 0.82 |
| crc32 | 0.68 | 0.68 | 1.00 | 0.69 | 0.68 | 0.68 | 0.68 | 0.68 |
| quicksort | 0.59 | 0.59 | 1.01 | 0.60 | 0.60 | 0.60 | 0.62 | 0.61 |
| xorshift64 | 0.46 | 0.46 | 1.00 | 0.46 | 0.46 | 0.46 | 0.46 | 0.46 |
| jacobi2d | 0.12 | 0.25 | 0.51 | 0.12 | 0.21 | 0.33 | 0.21 | 0.42 |
| binary_trees | 0.69 | 0.68 | 0.98 | 0.26 | 0.58 | 0.59 | 0.62 | 0.63 |
| **geometric mean** | **0.48** | **0.57** | **0.95** | **0.48** | **0.55** | **0.57** | **0.55** | **0.59** |

An engine named `+simd` runs the modules built with `-msimd128` and is compared with wazero-compiler+simd, wazero on the same modules; wazero-compiler+simd is compared with wazero on the scalar modules.
