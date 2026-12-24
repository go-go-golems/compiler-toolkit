commit 0759b4d+
== edges
before: load 0.64 0.70 0.65; cpu 11 at 3797 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T09:53:50-05:00
one goal, 1000/2000
  database                   first evaluation      - | first removal    377 ms, ten others mean   69.2 median   11.8 max    390, gave up 0
  database, starting again   first evaluation      - | first removal   3108 ms, ten others mean   3074 median   3061 max   3373, gave up 0
  memory, first with switch  first evaluation   66.1 | first removal    358 ms, ten others mean   2.74 median   0.75 max   16.0, in generated code 0.62, gave up 0
  memory, repairs            first evaluation   85.8 | first removal   0.32 ms, ten others mean   2.28 median   0.68 max   11.3, in generated code 0.66, gave up 0
  memory, starting again     first evaluation   97.7 | first removal   99.6 ms, ten others mean    170 median    194 max    219, in generated code 99.5, gave up 0
two goals, 200/400
  database                   first evaluation      - | first removal   18.0 ms, ten others mean   11.3 median   10.0 max   34.3, gave up 0
  database, starting again   first evaluation      - | first removal   1344 ms, ten others mean   1351 median   1341 max   1405, gave up 0
  memory, first with switch  first evaluation   33.1 | first removal    152 ms, ten others mean   0.52 median   0.46 max   2.09, in generated code 0.45, gave up 0
  memory, repairs            first evaluation   36.1 | first removal   1.37 ms, ten others mean   0.52 median   0.47 max   1.99, in generated code 0.45, gave up 0
  memory, starting again     first evaluation   36.6 | first removal   23.5 ms, ten others mean   42.4 median   23.7 max   89.6, in generated code 23.4, gave up 0
odd and even, 400/800
  database                   first evaluation      - | first removal    134 ms, ten others mean   23.1 median   21.8 max   66.5, gave up 0
  database, starting again   first evaluation      - | first removal    722 ms, ten others mean    714 median    699 max    832, gave up 0
  memory, first with switch  first evaluation   49.0 | first removal    260 ms, ten others mean   1.37 median   1.00 max   4.88, in generated code 0.99, gave up 0
  memory, repairs            first evaluation   49.4 | first removal   3.02 ms, ten others mean   1.28 median   0.87 max   4.14, in generated code 0.86, gave up 0
  memory, starting again     first evaluation   49.2 | first removal   33.4 ms, ten others mean   70.6 median    111 max    117, in generated code 28.2, gave up 0
open nodes, 20000/40000
  database                   first evaluation      - | first removal   0.21 ms, ten others mean   0.02 median   0.02 max   0.03, gave up 0
  database, starting again   first evaluation      - | first removal   0.05 ms, ten others mean   0.02 median   0.02 max   0.03, gave up 0
  memory, first with switch  first evaluation   11.8 | first removal    259 ms, ten others mean   0.01 median   0.01 max   0.04, in generated code 0.00, gave up 0
  memory, repairs            first evaluation   19.9 | first removal   0.07 ms, ten others mean   0.01 median   0.01 max   0.01, in generated code 0.00, gave up 0
  memory, starting again     first evaluation   18.1 | first removal   0.30 ms, ten others mean   0.28 median   0.25 max   0.54, in generated code 0.23, gave up 0
distances, 20000/100000
  database                   first evaluation      - | first removal   7.22 ms, ten others mean   4.49 median   0.04 max   43.9, gave up 0
  database, starting again   first evaluation      - | first removal    320 ms, ten others mean    305 median    303 max    329, gave up 0
  memory, first with switch  first evaluation   36.8 | first removal    358 ms, ten others mean   0.02 median   0.01 max   0.11, in generated code 0.00, gave up 0
  memory, repairs            first evaluation   40.7 | first removal   0.06 ms, ten others mean   0.01 median   0.01 max   0.03, in generated code 0.00, gave up 0
  memory, starting again     first evaluation   41.1 | first removal   10.0 ms, ten others mean   86.6 median    157 max    174, in generated code 9.88, gave up 0
after: load 3.89 1.78 1.04; 2026-12-24T09:55:14-05:00; 84 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% cpu25 0.0% cpu26 0.0% cpu27 0.0% cpu8 0.1% cpu9 0.0% 
cpu 11 clock: 3797 MHz before, 3792 MHz after
== modules
before: load 0.64 0.70 0.65; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T09:53:49-05:00
paths 1000/2000          before   21 functions, 2702 bytes, 72 MB of memory, made in 20.2 ms | first 48.9 ms | 200 edges 12.8 ms, 15.6 with the host
paths 1000/2000          plain    21 functions, 2742 bytes, 72 MB of memory, made in 18.9 ms | first 46.0 ms | 200 edges 12.5 ms, 15.3 with the host
paths 1000/2000          repairs  48 functions, 8369 bytes, 124 MB of memory, made in 72.8 ms | first 61.6 ms | 200 edges 15.5 ms, 18.2 with the host
pairs 200/400            before   21 functions, 2693 bytes, 72 MB of memory, made in 20.8 ms | first 24.0 ms | 200 edges 12.0 ms, 13.6 with the host
pairs 200/400            plain    21 functions, 2736 bytes, 72 MB of memory, made in 18.0 ms | first 24.0 ms | 200 edges 12.0 ms, 13.8 with the host
pairs 200/400            repairs  48 functions, 8223 bytes, 116 MB of memory, made in 68.3 ms | first 28.8 ms | 200 edges 15.6 ms, 18.8 with the host
odd and even 700/1400    before   27 functions, 3736 bytes, 96 MB of memory, made in 26.5 ms | first 59.8 ms | 200 edges 20.7 ms, 23.1 with the host
odd and even 700/1400    plain    27 functions, 3781 bytes, 96 MB of memory, made in 25.0 ms | first 59.4 ms | 200 edges 20.9 ms, 23.0 with the host
odd and even 700/1400    repairs  64 functions, 12450 bytes, 176 MB of memory, made in 114 ms | first 76.5 ms | 200 edges 26.8 ms, 29.9 with the host
open nodes 20000/40000   before   25 functions, 3046 bytes, 72 MB of memory, made in 34.7 ms | first 5.59 ms | 200 edges 0.04 ms, 1.13 with the host
open nodes 20000/40000   plain    26 functions, 3240 bytes, 76 MB of memory, made in 36.5 ms | first 5.57 ms | 200 edges 0.03 ms, 1.20 with the host
open nodes 20000/40000   repairs  51 functions, 9301 bytes, 112 MB of memory, made in 83.3 ms | first 9.41 ms | 200 edges 0.03 ms, 1.66 with the host
distances 20000/100000   before   25 functions, 3181 bytes, 84 MB of memory, made in 43.5 ms | first 18.8 ms | 200 edges 0.12 ms, 1.31 with the host
distances 20000/100000   plain    25 functions, 3237 bytes, 84 MB of memory, made in 43.4 ms | first 19.6 ms | 200 edges 0.12 ms, 1.37 with the host
distances 20000/100000   repairs  50 functions, 8844 bytes, 132 MB of memory, made in 89.8 ms | first 25.3 ms | 200 edges 0.17 ms, 2.21 with the host
after: load 2.32 1.08 0.78; 2026-12-24T09:54:11-05:00; 22 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.2% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3796 MHz before, 3795 MHz after
== table
waiting: CPU 7's group is busy (cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 3.5% cpu5 0.0% cpu6 0.5% )
before: load 0.91 0.76 0.67; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T09:53:52-05:00
                                      | database: again, × first removal, later | memory: again, × later, no limit      (* gave up)
chain of 400, the middle edge  linear |    150 ms   1.68*   1.43* |   3.12 ms   3.22*   3.58 
chain of 400, edge 40          linear |    188 ms   1.58*   1.52* |   4.02 ms   2.83*   1.73 
chain of 120, the middle edge  pairs  |   52.3 ms   1.81*   1.80* |   1.00 ms   2.61*   8.39 
ring of 300, one edge          linear |    140 ms   1.88*   1.65* |   3.70 ms   3.21*   3.53 
ring of 80, one edge           pairs  |   49.2 ms   2.38*   2.30* |   0.94 ms   2.65*  10.84 
chain of 300, the middle edge  both   |   81.0 ms   1.61*   1.41* |   3.04 ms   1.74*   3.09 
random 300/600, 1 %            linear |    238 ms   0.69    0.56  |   5.34 ms   1.13    0.94 
random 300/600, 5 %            linear |    229 ms   1.51*   1.40* |   4.96 ms   2.68*   2.43 
random 300/600, 10 %           linear |    209 ms   1.52*   1.43* |   4.71 ms   2.74*   3.68 
random 300/600, half           linear |   32.9 ms   2.55*   2.01* |   1.38 ms   4.62*  21.37 
random 300/600, all            linear |   30.5 ms   2.41*   2.06* |   1.30 ms   5.14*  17.59 
random 1000/2000, 1 %          linear |   3002 ms   0.41    0.27  |   91.1 ms   0.35    0.33 
random 1000/2000, 10 %         linear |   2601 ms   1.39*   1.26* |   87.7 ms   1.40*   2.64 
random 1000/2000, half         linear |    418 ms   2.62*   1.97* |   21.6 ms   2.66*  18.47 
dense 120/1200, 10 %           linear |   89.1 ms   1.19*   1.14* |   3.25 ms   1.17*   1.59 
dense 120/1200, half           linear |   68.2 ms   1.16*   1.14* |   3.32 ms   1.08*   3.13 
random 120/240, one edge       pairs  |    299 ms   0.32    0.31  |   5.83 ms   1.75*   0.80 
random 120/240, 10 %           pairs  |    202 ms   1.56*   1.54* |   4.01 ms   1.90*   3.07 
random 120/240, half           pairs  |   22.0 ms   4.40*   4.37* |   0.67 ms   4.52*  36.33 
after: load 2.48 1.98 1.21; 2026-12-24T09:57:24-05:00; 212 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.1% cpu5 0.1% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3795 MHz after
== weights
before: load 2.32 1.08 0.78; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T09:54:15-05:00
case                                     again ms ns per unit | repair ms read searches out back ns per unit | ratio, for ROW = 4, 8, 16
chain of 400, the middle edge linear         5.23        7.24 |      11.4 240801 80400 40200 0 9.44 | 1.21  1.30  1.37
chain of 200, the middle edge pairs          4.20        2.81 |      34.4 5059045 20200 10100 0 6.49 | 2.24  2.31  2.45
chain of 400, the middle edge both           5.66        7.84 |      13.4 240802 80400 40200 0 11.14 | 1.32  1.42  1.49
ring of 400 linear                           9.93        6.89 |      21.3 480804 160400 80200 0 8.87 | 1.19  1.29  1.35
ring of 150 pairs                            6.61        1.86 |      59.6 8200012 25896 11325 0 7.02 | 3.74  3.77  3.83
random 1000/2000, 1 edge linear              97.2       14.46 |      3.97 17792 3713 1369 393 67.98 | 4.33  4.70  4.99
random 1000/2000, 1 % linear                 98.0       14.58 |      35.9 387805 84884 32975 14495 26.94 | 1.72  1.85  1.95
random 1000/2000, 1 % both                    222       16.53 |      95.5 880044 190079 74745 34241 31.86 | 1.79  1.93  2.03
random 1000/2000, 10 % linear                94.1       14.00 |       246 3399254 682992 300958 71796 21.82 | 1.44  1.56  1.65
dense 120/1200, 5 % linear                   3.05       11.65 |      3.83 36256 6210 143 143 44.01 | 4.16  3.78  3.44
random 150/300, 1 edge pairs                 14.0       10.27 |      1.59 77166 1141 11 11 18.46 | 1.82  1.80  1.76
random 150/300, 5 % pairs                    12.3        9.06 |      14.7 1266637 13798 1230 209 10.61 | 1.17  1.17  1.17
after: load 3.80 1.62 0.97; 2026-12-24T09:54:52-05:00; 37 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.1% cpu28 0.4% cpu29 0.0% cpu30 0.1% cpu31 0.1% 
cpu 15 clock: 3797 MHz before, 3792 MHz after
