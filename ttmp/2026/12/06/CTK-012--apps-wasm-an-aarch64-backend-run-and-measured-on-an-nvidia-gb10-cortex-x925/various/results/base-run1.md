# Benchmark results: 2026-12-06, bling

- **Machine:** unknown, 20 threads, 122 GiB; Ubuntu 24.04.5 LTS, kernel 7.0.0-1019-nvidia.
- **CPU frequency:** driver cppc_cpufreq, governor performance, EPP ?, turbo ?. Load average at start 0.95 1.42 0.93, at end 1.31 1.31 1.03.
- **Tools:** Ubuntu clang version 18.1.3 (1ubuntu1); LLD 23.1.5; go version go1.26.6 linux/arm64; wazero v1.9.0; node v26.8.1.
- **Method:** each time is the median of 9 timed calls of `bench_run(n)` after 1 untimed warm-up call(s), in a fresh process per engine and benchmark; wazero's interpreter makes 3 timed calls at the smaller n_interp. Compilation and instantiation are not timed in the call times. Every engine's checksum agrees with native's: yes.

## Times (median, ms)

| benchmark | n | native | native-novec | wazero-compiler | gcc | ours | ours-checked | wazero compile |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 1000 | 350 | 362 | 731 | 248 | 318 | 327 | 0.2 |
| sieve | 32 | 328 | 456 | 635 | 458 | 422 | 425 | 0.4 |
| matmul | 140 | 218 | 658 | 1581 | 309 | 599 | 603 | 0.5 |
| nbody | 11000000 | 322 | 380 | 615 | 337 | 415 | 418 | 0.8 |
| mandelbrot | 96 | 327 | 326 | 406 | 319 | 336 | 336 | 0.2 |
| fannkuch | 30 | 289 | 291 | 415 | 282 | 289 | 295 | 0.7 |
| sha256 | 7500 | 349 | 350 | 573 | 607 | 446 | 447 | 0.6 |
| chacha20 | 22000 | 383 | 382 | 547 | 427 | 399 | 400 | 0.4 |
| crc32 | 17000 | 501 | 501 | 732 | 502 | 644 | 644 | 0.2 |
| quicksort | 34 | 304 | 308 | 519 | 313 | 316 | 326 | 0.4 |
| xorshift64 | 200000000 | 154 | 154 | 334 | 154 | 154 | 154 | 0.2 |
| jacobi2d | 2250 | 250 | 522 | 2125 | 245 | 824 | 829 | 0.4 |
| binary_trees | 10 | 416 | 407 | 587 | 157 | 349 | 374 | 0.5 |

## Time relative to native (lower is faster; 1.00 = native clang -O2)

| benchmark | native-novec | wazero-compiler | gcc | ours | ours-checked |
|---|---:|---:|---:|---:|---:|
| fib | 1.03 | 2.09 | 0.71 | 0.91 | 0.93 |
| sieve | 1.39 | 1.93 | 1.40 | 1.29 | 1.29 |
| matmul | 3.02 | 7.25 | 1.42 | 2.75 | 2.77 |
| nbody | 1.18 | 1.91 | 1.05 | 1.29 | 1.30 |
| mandelbrot | 1.00 | 1.24 | 0.98 | 1.03 | 1.03 |
| fannkuch | 1.01 | 1.44 | 0.98 | 1.00 | 1.02 |
| sha256 | 1.00 | 1.64 | 1.74 | 1.28 | 1.28 |
| chacha20 | 1.00 | 1.43 | 1.11 | 1.04 | 1.04 |
| crc32 | 1.00 | 1.46 | 1.00 | 1.29 | 1.29 |
| quicksort | 1.01 | 1.71 | 1.03 | 1.04 | 1.07 |
| xorshift64 | 1.00 | 2.17 | 1.00 | 1.00 | 1.00 |
| jacobi2d | 2.09 | 8.49 | 0.98 | 3.29 | 3.31 |
| binary_trees | 0.98 | 1.41 | 0.38 | 0.84 | 0.90 |
| **geometric mean** | **1.20** | **2.10** | **1.00** | **1.26** | **1.28** |

## Time relative to wazero's compiler (lower is faster; 1.00 = wazero)

| benchmark | native | native-novec | gcc | ours | ours-checked |
|---|---:|---:|---:|---:|---:|
| fib | 0.48 | 0.49 | 0.34 | 0.43 | 0.45 |
| sieve | 0.52 | 0.72 | 0.72 | 0.67 | 0.67 |
| matmul | 0.14 | 0.42 | 0.20 | 0.38 | 0.38 |
| nbody | 0.52 | 0.62 | 0.55 | 0.68 | 0.68 |
| mandelbrot | 0.80 | 0.80 | 0.78 | 0.83 | 0.83 |
| fannkuch | 0.70 | 0.70 | 0.68 | 0.70 | 0.71 |
| sha256 | 0.61 | 0.61 | 1.06 | 0.78 | 0.78 |
| chacha20 | 0.70 | 0.70 | 0.78 | 0.73 | 0.73 |
| crc32 | 0.68 | 0.68 | 0.69 | 0.88 | 0.88 |
| quicksort | 0.59 | 0.59 | 0.60 | 0.61 | 0.63 |
| xorshift64 | 0.46 | 0.46 | 0.46 | 0.46 | 0.46 |
| jacobi2d | 0.12 | 0.25 | 0.12 | 0.39 | 0.39 |
| binary_trees | 0.71 | 0.69 | 0.27 | 0.59 | 0.64 |
| **geometric mean** | **0.48** | **0.57** | **0.48** | **0.60** | **0.61** |
