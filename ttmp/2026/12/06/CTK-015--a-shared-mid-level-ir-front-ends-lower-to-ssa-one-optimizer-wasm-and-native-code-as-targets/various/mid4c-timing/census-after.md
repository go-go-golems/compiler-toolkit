# Vectorizer census, after phase 4c (06f548b)

Every innermost loop of the 13 kernels, ctk-c's and clang's wasm32 modules, as the x86-64 pipeline gives them to
opt/vectorize.ts (script 24 --md). Before: census-before.md.

| kernel | build | function | loop | verdict | reason |
|---|---|---|---|---|---|
| fib | ctkc | fib | entry | skipped | more than one block |
| fib | ctkc | bench_run | loop1 | refused | op call |
| fib | clang | bench_run | loop4 | skipped | no induction variable with an exact trip count |
| fib | clang | fib | loop3 | refused | counts down (step -2) |
| sieve | ctkc | sieve | loop9 | skipped | no induction variable with an exact trip count |
| sieve | ctkc | sieve | loop12 | vectorized | 4 lanes, 16 iteration(s) per vector iteration (4 interleaved), a run-time count (lt_u), 0 carried, 1 reduced, 1 test(s) before the loop (0 for overlap); 8 values per vector iteration against 24 |
| sieve | ctkc | bench_run | loop1 | refused | op call |
| sieve | clang | memset | loop5 | refused | op i32.store8 |
| sieve | clang | memset | loop8 | skipped | no induction variable with an exact trip count |
| sieve | clang | bench_run | loop9 | skipped | no induction variable with an exact trip count |
| sieve | clang | bench_run | loop12 | refused | loads not consecutive in lane order |
| sieve | clang | bench_run | loop16 | vectorized | 4 lanes, 16 iteration(s) per vector iteration (4 interleaved), a run-time count (ne), 0 carried, 1 reduced, 1 test(s) before the loop (0 for overlap); 8 values per vector iteration against 28 |
| matmul | ctkc | init | loop4 | refused | division (i32.rem_u) |
| matmul | ctkc | matmul | loop4 | vectorized | 2 lanes, 8 iteration(s) per vector iteration (4 interleaved), 32 vector + 0 scalar iterations, 0 carried, 0 reduced, 1 test(s) before the loop (0 for overlap); 5 values per vector iteration against 18 |
| matmul | ctkc | matmul | loop10 | vectorized | 2 lanes, 8 iteration(s) per vector iteration (4 interleaved), 32 vector + 0 scalar iterations, 0 carried, 0 reduced, 2 test(s) before the loop (0 for overlap); 10 values per vector iteration against 26 |
| matmul | ctkc | bench_run | loop1 | refused | op call |
| matmul | ctkc | bench_run | loop7 | refused | a float reduction (f64.add: it would reassociate) |
| matmul | clang | memset | loop5 | refused | op i32.store8 |
| matmul | clang | memset | loop8 | skipped | no induction variable with an exact trip count |
| matmul | clang | bench_run | loop2 | refused | division (i32.div_u) |
| matmul | clang | bench_run | loop10 | vectorized | 2 lanes, 4 iteration(s) per vector iteration (4 interleaved), 32 vector + 0 scalar iterations, 0 carried, 0 reduced, 2 test(s) before the loop (0 for overlap); 10 values per vector iteration against 20 |
| matmul | clang | bench_run | loop16 | refused | a float reduction (f64.add: it would reassociate) |
| nbody | ctkc | offset_momentum | loop1 | refused | a float reduction (f64.add: it would reassociate) |
| nbody | ctkc | energy | loop4 | refused | a float reduction (f64.sub: it would reassociate) |
| nbody | ctkc | advance | loop4 | refused | division (f64.div) |
| nbody | ctkc | advance | loop7 | refused | 7 copies per iteration do not fill vectors of 2 |
| nbody | ctkc | bench_run | loop1 | refused | op memory.copy |
| nbody | ctkc | bench_run | loop4 | refused | op call |
| nbody | clang | memcpy | loop5 | refused | op i32.store8 |
| nbody | clang | memcpy | loop8 | skipped | no induction variable with an exact trip count |
| nbody | clang | bench_run | loop4 | skipped | no induction variable with an exact trip count |
| nbody | clang | bench_run | loop14 | skipped | no induction variable with an exact trip count |
| nbody | clang | bench_run | loop21 | skipped | no induction variable with an exact trip count |
| mandelbrot | ctkc | image | loop7 | skipped | more than one block |
| mandelbrot | ctkc | bench_run | loop1 | refused | op call |
| mandelbrot | clang | bench_run | loop7 | skipped | more than one block |
| fannkuch | ctkc | fannkuch | loop1 | refused | the counter used as data |
| fannkuch | ctkc | fannkuch | loop7.v | refused | counts down (step -1) |
| fannkuch | ctkc | fannkuch | loop16.v | refused | a run-time count against a bound that changes in the loop |
| fannkuch | ctkc | fannkuch | loop29.v | vectorized | 4 lanes, 16 iteration(s) per vector iteration (4 interleaved), a run-time count (lt_s), 0 carried, 0 reduced, 1 test(s) before the loop (0 for overlap); 6 values per vector iteration against 40 |
| fannkuch | ctkc | fannkuch | loop7 | refused | counts down (step -1) |
| fannkuch | ctkc | fannkuch | loop10 | vectorized | 4 lanes, 16 iteration(s) per vector iteration (4 interleaved), a run-time count (lt_s), 0 carried, 0 reduced, 1 test(s) before the loop (0 for overlap); 6 values per vector iteration against 36 |
| fannkuch | ctkc | fannkuch | loop16 | refused | a run-time count against a bound that changes in the loop |
| fannkuch | ctkc | fannkuch | loop29 | vectorized | 4 lanes, 16 iteration(s) per vector iteration (4 interleaved), a run-time count (lt_s), 0 carried, 0 reduced, 1 test(s) before the loop (0 for overlap); 6 values per vector iteration against 40 |
| fannkuch | ctkc | bench_run | loop1 | refused | op call |
| fannkuch | clang | bench_run | loop20 | refused | counts down (step -1) |
| sha256 | ctkc | compress | loop1 | refused | accesses with different strides |
| sha256 | ctkc | compress | loop4 | refused | op i32.rotl |
| sha256 | ctkc | compress | loop7 | refused | a carried value passed through (%142) |
| sha256 | ctkc | sha256 | loop1 | skipped | no induction variable with an exact trip count |
| sha256 | ctkc | sha256 | loop13 | refused | op i64.extend_i32_u |
| sha256 | ctkc | sha256 | loop16 | refused | op call |
| sha256 | ctkc | sha256 | loop19 | refused | too few iterations (8) |
| sha256 | ctkc | sha256 | loop7 | skipped | more than one block |
| sha256 | ctkc | bench_run | loop1 | refused | op i32.store8 |
| sha256 | ctkc | bench_run | loop7 | refused | op i32.store8 |
| sha256 | clang | bench_run | loop1 | refused | op i32.store8 |
| sha256 | clang | bench_run | loop7 | refused | op call |
| sha256 | clang | compress | loop1 | vectorized | 4 lanes, 4 iteration(s) per vector iteration (1 interleaved), 4 vector + 0 scalar iterations, 0 carried, 0 reduced, 3 test(s) before the loop (1 for overlap); 16 values per vector iteration against 92 |
| sha256 | clang | compress | loop3 | refused | op i32.rotl |
| sha256 | clang | compress | loop5 | refused | a carried value passed through (%82) |
| chacha20 | ctkc | block | loop1 | refused | op i32.rotl |
| chacha20 | ctkc | chacha20_xor | loop1 | refused | too few iterations (8) |
| chacha20 | ctkc | chacha20_xor | loop4 | refused | too few iterations (3) |
| chacha20 | ctkc | chacha20_xor | loop10 | vectorized | 4 lanes, 4 iteration(s) per vector iteration (1 interleaved), 4 vector + 0 scalar iterations, 0 carried, 0 reduced, 3 test(s) before the loop (1 for overlap); 9 values per vector iteration against 56 |
| chacha20 | ctkc | bench_run | loop1 | refused | op i32.store8 |
| chacha20 | ctkc | bench_run | loop4 | refused | op select |
| chacha20 | ctkc | bench_run | loop13 | refused | op i32.store8 |
| chacha20 | ctkc | bench_run | loop16 | refused | op call |
| chacha20 | ctkc | bench_run | loop19 | refused | no stores and no reduction (a search) |
| chacha20 | clang | bench_run | loop1 | refused | op i32.store8 |
| chacha20 | clang | bench_run | loop8 | refused | counts down (step -1) |
| chacha20 | clang | bench_run | loop10 | vectorized | 4 lanes, 2 iteration(s) per vector iteration (1 interleaved), 4 vector + 0 scalar iterations, 0 carried, 0 reduced, 3 test(s) before the loop (1 for overlap); 9 values per vector iteration against 40 |
| chacha20 | clang | bench_run | loop14 | refused | no stores and no reduction (a search) |
| crc32 | ctkc | bench_run | loop1 | refused | op i32.store8 |
| crc32 | ctkc | bench_run | crc32_update.loop1.i11 | refused | no stores and no reduction (a search) |
| crc32 | ctkc | bench_run | make_table.loop4.i3 | skipped | more than one block |
| crc32 | clang | bench_run | loop1 | refused | op select |
| crc32 | clang | bench_run | loop3 | refused | op i32.store8 |
| crc32 | clang | bench_run | loop8 | refused | no stores and no reduction (a search) |
| quicksort | ctkc | insertion_sort | loop4 | skipped | more than one block |
| quicksort | ctkc | quicksort | loop22 | skipped | no induction variable with an exact trip count |
| quicksort | ctkc | quicksort | loop25 | skipped | no induction variable with an exact trip count |
| quicksort | ctkc | bench_run | loop6 | refused | address not invariant + counter + constant (%101) |
| quicksort | ctkc | bench_run | loop9 | refused | op i32.gt_u as data |
| quicksort | ctkc | bench_run | loop12 | refused | no stores and no reduction (a search) |
| quicksort | clang | bench_run | loop5 | refused | a shift by a varying count |
| quicksort | clang | bench_run | loop7 | refused | 3 copies per iteration do not divide 4 lanes |
| quicksort | clang | bench_run | loop9 | refused | a run-time count with a step of 16396 |
| quicksort | clang | quicksort | loop5 | skipped | no induction variable with an exact trip count |
| quicksort | clang | quicksort | loop7 | skipped | no induction variable with an exact trip count |
| quicksort | clang | quicksort | loop21 | skipped | more than one block |
| xorshift64 | ctkc | bench_run | loop1 | refused | op i64.mul |
| xorshift64 | clang | bench_run | loop6 | skipped | no induction variable with an exact trip count |
| jacobi2d | ctkc | bench_run | loop4 | refused | op f64.convert_i32_u |
| jacobi2d | ctkc | bench_run | loop13 | vectorized | 2 lanes, 8 iteration(s) per vector iteration (4 interleaved), 63 vector + 6 scalar iterations, 0 carried, 0 reduced, 4 test(s) before the loop (0 for overlap); 18 values per vector iteration against 48 |
| jacobi2d | ctkc | bench_run | loop19 | vectorized | 2 lanes, 8 iteration(s) per vector iteration (4 interleaved), 63 vector + 6 scalar iterations, 0 carried, 0 reduced, 4 test(s) before the loop (0 for overlap); 18 values per vector iteration against 48 |
| jacobi2d | ctkc | bench_run | loop25 | refused | a float reduction (f64.add: it would reassociate) |
| jacobi2d | ctkc | bench_run | loop28 | refused | op global.get |
| jacobi2d | clang | bench_run | loop2 | refused | op f64.convert_i32_u |
| jacobi2d | clang | bench_run | loop9 | vectorized | 2 lanes, 8 iteration(s) per vector iteration (4 interleaved), 63 vector + 6 scalar iterations, 1 carried, 0 reduced, 1 test(s) before the loop (0 for overlap); 15 values per vector iteration against 52 |
| jacobi2d | clang | bench_run | loop13 | vectorized | 2 lanes, 8 iteration(s) per vector iteration (4 interleaved), 63 vector + 6 scalar iterations, 1 carried, 0 reduced, 1 test(s) before the loop (0 for overlap); 15 values per vector iteration against 52 |
| jacobi2d | clang | bench_run | loop18 | refused | a float reduction (f64.add: it would reassociate) |
| jacobi2d | clang | bench_run | loop21 | refused | a run-time count with a step of 74 |
| binary_trees | ctkc | check | entry | skipped | more than one block |
| binary_trees | ctkc | round_trees | loop4 | refused | op call |
| binary_trees | ctkc | bench_run | loop1 | refused | op call |
| binary_trees | clang | bench_run | loop5 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop7 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop9 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop11 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop13 | refused | counts down (step -1) |
| binary_trees | clang | bench_run | loop15 | refused | counts down (step -1) |
| binary_trees | clang | check | loop3 | skipped | no induction variable with an exact trip count |

114 loops
  12  clang skipped: no induction variable with an exact trip count
  10  ctkc refused: op call
   9  clang refused: counts down (…)
   9  ctkc vectorized
   6  ctkc skipped: more than one block
   6  clang refused: op i32.store8
   6  clang vectorized
   5  ctkc refused: op i32.store8
   4  ctkc skipped: no induction variable with an exact trip count
   4  ctkc refused: a float reduction (…)
   3  ctkc refused: too few iterations (…)
   3  ctkc refused: no stores and no reduction (…)
   2  ctkc refused: division (…)
   2  clang refused: a float reduction (…)
   2  clang skipped: more than one block
   2  ctkc refused: counts down (…)
   2  ctkc refused: a run-time count against a bound that changes in the loop
   2  ctkc refused: op i32.rotl
   2  clang refused: no stores and no reduction (…)
   1  clang refused: loads not consecutive in lane order
   1  clang refused: division (…)
   1  ctkc refused: 7 copies per iteration do not fill vectors of 2
   1  ctkc refused: op memory.copy
   1  ctkc refused: the counter used as data
   1  ctkc refused: accesses with different strides
   1  ctkc refused: a carried value passed through (…)
   1  ctkc refused: op i64.extend_i32_u
   1  clang refused: op call
   1  clang refused: op i32.rotl
   1  clang refused: a carried value passed through (…)
   1  ctkc refused: op select
   1  clang refused: op select
   1  ctkc refused: address not invariant + counter + constant (…)
   1  ctkc refused: op i32.gt_u as data
   1  clang refused: a shift by a varying count
   1  clang refused: 3 copies per iteration do not divide 4 lanes
   1  clang refused: a run-time count with a step of 16396
   1  ctkc refused: op i64.mul
   1  ctkc refused: op f64.convert_i32_u
   1  ctkc refused: op global.get
   1  clang refused: op f64.convert_i32_u
   1  clang refused: a run-time count with a step of 74
