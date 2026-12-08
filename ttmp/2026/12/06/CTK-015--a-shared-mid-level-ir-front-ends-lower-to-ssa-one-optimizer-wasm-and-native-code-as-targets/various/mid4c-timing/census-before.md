# Vectorizer census, before phase 4c (cd43b1d's vectorizer)

Every innermost loop of the 13 kernels: ctk-c's program (C → mid, optimized) and clang's wasm32 module, as the
x86-64 pipeline gives them to opt/vectorize.ts (script 24, `compileMid`'s `vectorizeLog`). The run used cd43b1d's
vectorizer with one change that only renames a reason: "not innermost" is tested before "more than one block", so
outer loops are left out here instead of being listed as "more than one block".

| kernel | build | function | loop | verdict | reason |
|---|---|---|---|---|---|
| fib | ctkc | fib | entry | skipped | more than one block |
| fib | ctkc | bench_run | loop1 | skipped | no induction variable with an exact trip count |
| fib | clang | bench_run | loop4 | skipped | no induction variable with an exact trip count |
| fib | clang | fib | loop3 | skipped | no induction variable with an exact trip count |
| sieve | ctkc | sieve | loop9 | skipped | no induction variable with an exact trip count |
| sieve | ctkc | sieve | loop12 | skipped | no induction variable with an exact trip count |
| sieve | ctkc | bench_run | loop1 | skipped | no induction variable with an exact trip count |
| sieve | clang | memset | loop5 | skipped | no induction variable with an exact trip count |
| sieve | clang | memset | loop8 | skipped | no induction variable with an exact trip count |
| sieve | clang | bench_run | loop9 | skipped | no induction variable with an exact trip count |
| sieve | clang | bench_run | loop12 | skipped | no induction variable with an exact trip count |
| sieve | clang | bench_run | loop16 | skipped | no induction variable with an exact trip count |
| matmul | ctkc | init | loop4 | refused | division (i32.rem_u) |
| matmul | ctkc | matmul | loop4 | vectorized | 2 lanes, 2 iteration(s) per vector iteration, 128 vector + 0 scalar iterations, 0 carried, 1 test(s) before the loop (0 for overlap); 7 values per vector iteration against 18 |
| matmul | ctkc | matmul | loop10 | vectorized | 2 lanes, 2 iteration(s) per vector iteration, 128 vector + 0 scalar iterations, 0 carried, 2 test(s) before the loop (0 for overlap); 12 values per vector iteration against 26 |
| matmul | ctkc | bench_run | loop1 | skipped | no induction variable with an exact trip count |
| matmul | ctkc | bench_run | loop7 | refused | a value used after the loop (%63) |
| matmul | clang | memset | loop5 | skipped | no induction variable with an exact trip count |
| matmul | clang | memset | loop8 | skipped | no induction variable with an exact trip count |
| matmul | clang | bench_run | loop2 | refused | division (i32.div_u) |
| matmul | clang | bench_run | loop10 | vectorized | 2 lanes, 1 iteration(s) per vector iteration, 128 vector + 0 scalar iterations, 0 carried, 2 test(s) before the loop (0 for overlap); 10 values per vector iteration against 20 |
| matmul | clang | bench_run | loop16 | refused | a value used after the loop (%195) |
| nbody | ctkc | offset_momentum | loop1 | refused | a value used after the loop (%22) |
| nbody | ctkc | energy | loop4 | skipped | no induction variable with an exact trip count |
| nbody | ctkc | advance | loop4 | skipped | no induction variable with an exact trip count |
| nbody | ctkc | advance | loop7 | refused | 7 copies per iteration do not fill vectors of 2 |
| nbody | ctkc | bench_run | loop1 | refused | op memory.copy |
| nbody | ctkc | bench_run | loop4 | skipped | no induction variable with an exact trip count |
| nbody | clang | memcpy | loop5 | skipped | no induction variable with an exact trip count |
| nbody | clang | memcpy | loop8 | skipped | no induction variable with an exact trip count |
| nbody | clang | bench_run | loop4 | skipped | no induction variable with an exact trip count |
| nbody | clang | bench_run | loop14 | skipped | no induction variable with an exact trip count |
| nbody | clang | bench_run | loop21 | skipped | no induction variable with an exact trip count |
| mandelbrot | ctkc | image | loop7 | skipped | more than one block |
| mandelbrot | ctkc | bench_run | loop1 | skipped | no induction variable with an exact trip count |
| mandelbrot | clang | bench_run | loop7 | skipped | more than one block |
| fannkuch | ctkc | fannkuch | loop1 | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | fannkuch | loop7.v | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | fannkuch | loop16.v | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | fannkuch | loop29.v | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | fannkuch | loop7 | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | fannkuch | loop10 | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | fannkuch | loop16 | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | fannkuch | loop29 | skipped | no induction variable with an exact trip count |
| fannkuch | ctkc | bench_run | loop1 | skipped | no induction variable with an exact trip count |
| fannkuch | clang | bench_run | loop20 | skipped | no induction variable with an exact trip count |
| sha256 | ctkc | compress | loop1 | refused | op i32.load8_u |
| sha256 | ctkc | compress | loop4 | refused | op i32.rotl |
| sha256 | ctkc | compress | loop7 | refused | a carried value passed through (%142) |
| sha256 | ctkc | sha256 | loop1 | skipped | no induction variable with an exact trip count |
| sha256 | ctkc | sha256 | loop13 | refused | op i64.extend_i32_u |
| sha256 | ctkc | sha256 | loop16 | skipped | no induction variable with an exact trip count |
| sha256 | ctkc | sha256 | loop19 | refused | too few iterations (8) |
| sha256 | ctkc | sha256 | loop7 | skipped | more than one block |
| sha256 | ctkc | bench_run | loop1 | refused | op i32.store8 |
| sha256 | ctkc | bench_run | loop7 | refused | op i32.store8 |
| sha256 | clang | bench_run | loop1 | refused | op i32.store8 |
| sha256 | clang | bench_run | loop7 | refused | op call |
| sha256 | clang | compress | loop1 | vectorized | 4 lanes, 4 iteration(s) per vector iteration, 4 vector + 0 scalar iterations, 0 carried, 3 test(s) before the loop (1 for overlap); 16 values per vector iteration against 92 |
| sha256 | clang | compress | loop3 | refused | op i32.rotl |
| sha256 | clang | compress | loop5 | refused | a carried value passed through (%82) |
| chacha20 | ctkc | block | loop1 | refused | op i32.rotl |
| chacha20 | ctkc | chacha20_xor | loop1 | refused | too few iterations (8) |
| chacha20 | ctkc | chacha20_xor | loop4 | refused | too few iterations (3) |
| chacha20 | ctkc | chacha20_xor | loop10 | vectorized | 4 lanes, 4 iteration(s) per vector iteration, 4 vector + 0 scalar iterations, 0 carried, 3 test(s) before the loop (1 for overlap); 13 values per vector iteration against 56 |
| chacha20 | ctkc | bench_run | loop1 | refused | op i32.store8 |
| chacha20 | ctkc | bench_run | loop4 | refused | op select |
| chacha20 | ctkc | bench_run | loop13 | refused | op i32.store8 |
| chacha20 | ctkc | bench_run | loop16 | skipped | no induction variable with an exact trip count |
| chacha20 | ctkc | bench_run | loop19 | refused | a value used after the loop (%128) |
| chacha20 | clang | bench_run | loop1 | refused | op i32.store8 |
| chacha20 | clang | bench_run | loop8 | refused | counts down (step -1) |
| chacha20 | clang | bench_run | loop10 | vectorized | 4 lanes, 2 iteration(s) per vector iteration, 4 vector + 0 scalar iterations, 0 carried, 3 test(s) before the loop (1 for overlap); 13 values per vector iteration against 40 |
| chacha20 | clang | bench_run | loop14 | skipped | no induction variable with an exact trip count |
| crc32 | ctkc | bench_run | loop1 | refused | op i32.store8 |
| crc32 | ctkc | bench_run | crc32_update.loop1.i11 | refused | op i32.load8_u |
| crc32 | ctkc | bench_run | make_table.loop4.i3 | skipped | more than one block |
| crc32 | clang | bench_run | loop1 | refused | op select |
| crc32 | clang | bench_run | loop3 | refused | op i32.store8 |
| crc32 | clang | bench_run | loop8 | refused | op i32.load8_u |
| quicksort | ctkc | insertion_sort | loop4 | skipped | more than one block |
| quicksort | ctkc | quicksort | loop22 | skipped | no induction variable with an exact trip count |
| quicksort | ctkc | quicksort | loop25 | skipped | no induction variable with an exact trip count |
| quicksort | ctkc | bench_run | loop6 | refused | address not invariant + counter + constant (%101) |
| quicksort | ctkc | bench_run | loop9 | refused | a value used after the loop (%52) |
| quicksort | ctkc | bench_run | loop12 | refused | a value used after the loop (%124) |
| quicksort | clang | bench_run | loop5 | refused | a shift by a varying count |
| quicksort | clang | bench_run | loop7 | refused | a value used after the loop (%63) |
| quicksort | clang | bench_run | loop9 | skipped | no induction variable with an exact trip count |
| quicksort | clang | quicksort | loop5 | skipped | no induction variable with an exact trip count |
| quicksort | clang | quicksort | loop7 | skipped | no induction variable with an exact trip count |
| quicksort | clang | quicksort | loop21 | skipped | more than one block |
| xorshift64 | ctkc | bench_run | loop1 | skipped | no induction variable with an exact trip count |
| xorshift64 | clang | bench_run | loop6 | skipped | no induction variable with an exact trip count |
| jacobi2d | ctkc | bench_run | loop4 | refused | op f64.convert_i32_u |
| jacobi2d | ctkc | bench_run | loop13 | vectorized | 2 lanes, 2 iteration(s) per vector iteration, 255 vector + 0 scalar iterations, 0 carried, 4 test(s) before the loop (0 for overlap); 22 values per vector iteration against 48 |
| jacobi2d | ctkc | bench_run | loop19 | vectorized | 2 lanes, 2 iteration(s) per vector iteration, 255 vector + 0 scalar iterations, 0 carried, 4 test(s) before the loop (0 for overlap); 22 values per vector iteration against 48 |
| jacobi2d | ctkc | bench_run | loop25 | refused | a value used after the loop (%255) |
| jacobi2d | ctkc | bench_run | loop28 | refused | op global.get |
| jacobi2d | clang | bench_run | loop2 | refused | op f64.convert_i32_u |
| jacobi2d | clang | bench_run | loop9 | vectorized | 2 lanes, 2 iteration(s) per vector iteration, 255 vector + 0 scalar iterations, 1 carried, 1 test(s) before the loop (0 for overlap); 25 values per vector iteration against 52 |
| jacobi2d | clang | bench_run | loop13 | vectorized | 2 lanes, 2 iteration(s) per vector iteration, 255 vector + 0 scalar iterations, 1 carried, 1 test(s) before the loop (0 for overlap); 25 values per vector iteration against 52 |
| jacobi2d | clang | bench_run | loop18 | refused | a value used after the loop (%176) |
| jacobi2d | clang | bench_run | loop21 | skipped | no induction variable with an exact trip count |
| binary_trees | ctkc | check | entry | skipped | more than one block |
| binary_trees | ctkc | round_trees | loop4 | skipped | no induction variable with an exact trip count |
| binary_trees | ctkc | bench_run | loop1 | skipped | no induction variable with an exact trip count |
| binary_trees | clang | bench_run | loop5 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop7 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop9 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop11 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop13 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop15 | refused | counts down (step -1) |
| binary_trees | clang | check | loop3 | skipped | no induction variable with an exact trip count |

```
114 loops
  26  ctkc skipped: no induction variable with an exact trip count
  22  clang skipped: no induction variable with an exact trip count
   7  clang refused: counts down (…)
   6  ctkc skipped: more than one block
   6  ctkc refused: a value used after the loop (…)
   5  ctkc vectorized
   5  clang vectorized
   5  ctkc refused: op i32.store8
   3  clang refused: a value used after the loop (…)
   3  ctkc refused: too few iterations (…)
   3  clang refused: op i32.store8
   2  clang skipped: more than one block
   2  ctkc refused: op i32.load8_u
   2  ctkc refused: op i32.rotl
   1  ctkc refused: division (…)
   1  clang refused: division (…)
   1  ctkc refused: 7 copies per iteration do not fill vectors of 2
   1  ctkc refused: op memory.copy
   1  ctkc refused: a carried value passed through (…)
   1  ctkc refused: op i64.extend_i32_u
   1  clang refused: op call
   1  clang refused: op i32.rotl
   1  clang refused: a carried value passed through (…)
   1  ctkc refused: op select
   1  clang refused: op select
   1  clang refused: op i32.load8_u
   1  ctkc refused: address not invariant + counter + constant (…)
   1  clang refused: a shift by a varying count
   1  ctkc refused: op f64.convert_i32_u
   1  ctkc refused: op global.get
   1  clang refused: op f64.convert_i32_u
```
