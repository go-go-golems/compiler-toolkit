commit 8b3389e+
== fallback
before: load 2.88 2.44 1.46; cpu 7 at 3797 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:52:46-05:00
                                           starting again   | no limit: later, cost, first | limit 0.15, 0.3, 0.5: later/first, * gave up
chain of 400, the middle edge       linear    150 ms  207 ns/cost |  3.06  1.67  379 ns/cost   3.21 |  1.30*/1.46*  1.57*/1.77*  1.79*/2.02*
chain of 400, the first edge        linear    235 ms  326 ns/cost |  0.05  0.02  886 ns/cost   0.16 |    0.03/0.15    0.05/0.16    0.05/0.16
chain of 400, the last edge         linear    215 ms  297 ns/cost |  0.05  0.01  987 ns/cost   0.18 |    0.05/0.17    0.05/0.17    0.05/0.18
chain of 400, edge 40               linear    193 ms  268 ns/cost |  0.92  0.61  401 ns/cost   1.10 |  1.18*/1.37*  1.42*/1.63*  1.63*/1.75*
chain of 120, the middle edge       pairs    50.2 ms  145 ns/cost |  6.15  3.44  259 ns/cost   6.20 |  1.44*/1.56*  1.87*/1.86*  2.22*/2.25*
chain of 120, edge 12               pairs     125 ms  360 ns/cost |  0.70  1.32  190 ns/cost   0.85 |  1.10*/1.12*  1.22*/1.26*  1.36*/1.35*
ring of 300, one edge               linear    139 ms  171 ns/cost |  3.31  1.67  339 ns/cost   3.59 |  1.52*/1.67*  1.81*/2.04*  2.06*/2.28*
ring of 80, one edge                pairs    50.1 ms   89 ns/cost |  7.22  2.33  276 ns/cost   7.26 |  1.79*/1.77*  2.30*/2.33*  3.00*/3.06*
chain of 300, the middle edge       both     82.1 ms  202 ns/cost |  2.70  1.67  327 ns/cost   2.86 |  1.22*/1.36*  1.40*/1.66*  1.68*/1.83*
random 300/600, 1 % of the edges    linear    226 ms  328 ns/cost |  0.53  0.24  724 ns/cost   0.65 |  1.36*/1.52*    0.53/0.65    0.61/0.65
random 300/600, 5 %                 linear    222 ms  322 ns/cost |  1.48  0.87  548 ns/cost   1.62 |  1.40*/1.54*  1.56*/1.75*  1.69*/1.84*
random 300/600, 10 %                linear    206 ms  299 ns/cost |  2.68  1.57  510 ns/cost   3.02 |  1.50*/1.58*  1.63*/1.79*  1.75*/1.99*
random 300/600, half                linear   26.3 ms   38 ns/cost | 32.85  3.06  411 ns/cost  34.35 |  6.27*/7.52* 7.93*/10.17* 9.82*/10.74*
random 300/600, all                 linear   14.6 ms   21 ns/cost | 51.11  2.69  403 ns/cost  48.61 |  7.36*/8.33* 16.91*/16.14* 19.78*/20.02*
dense 120/1200, one edge            linear   99.1 ms  380 ns/cost |  0.09  0.01 3324 ns/cost   0.13 |    0.09/0.14    0.09/0.13    0.09/0.15
dense 120/1200, 10 %                linear    106 ms  407 ns/cost |  0.88  0.51  701 ns/cost   0.95 |  1.29*/1.22*  1.26*/1.48*  1.60*/1.65*
dense 120/1200, half                linear   63.8 ms  245 ns/cost |  3.13  1.36  563 ns/cost   3.31 |  1.40*/1.42*  1.87*/1.93*  2.15*/2.58*
random 120/240, one edge            pairs     310 ms  396 ns/cost |  0.30  0.19  627 ns/cost   0.30 |  1.24*/1.26*    0.30/0.30    0.30/0.30
random 120/240, 10 %                pairs     220 ms  282 ns/cost |  1.51  1.21  354 ns/cost   1.51 |  1.30*/1.41*  1.48*/1.50*  1.70*/1.71*
random 120/240, half                pairs    23.2 ms   30 ns/cost | 25.66  3.94  193 ns/cost  25.36 |  3.13*/3.16*  4.76*/4.82*  6.54*/7.31*
after: load 3.67 3.22 2.04; 2026-12-24T07:57:03-05:00; 257 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.1% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3797 MHz before, 3789 MHz after
== one-edge-less-large
before: load 3.56 2.89 1.74; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:54:30-05:00
linear, 1000 nodes, 2000 edges, 12 removals one after another
  match, first by position   first    713 ms, others mean   45.6 median   30.1 max    151 | per removal: followed 4798, searches 5129, searched 24004, out 2106, back 767, attempts 2911, visited 4409
  match, first by rounds     first    556 ms, others mean   48.9 median   28.0 max    186 | per removal: followed 5788, searches 5862, searched 28008, out 2600, back 1046, attempts 3901, visited 5893
  clock, first by position   first    540 ms, others mean   46.4 median   37.6 max    146 | per removal: followed 4810, searches 5143, searched 24069, out 2113, back 771, attempts 2924, visited 4429
  clock, first by rounds     first    509 ms, others mean   41.8 median   25.8 max    146 | per removal: followed 5807, searches 5881, searched 28099, out 2610, back 1050, attempts 3920, visited 5922
  no heights: take all out   first  12829 ms, others mean   8349 median  11412 max  11682 | per removal: followed 1001590, searches 500793, searched 3657738, out 500793, back 1491, attempts 999703, visited 1499888
  starting again             first   3167 ms, others mean   3204 median   3194 max   3436 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 1334131, visited 2000758
after: load 3.45 3.20 2.05; 2026-12-24T07:57:15-05:00; 165 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.1% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.1% 
cpu 15 clock: 3797 MHz before, 3795 MHz after
== one-edge-less
before: load 3.80 2.69 1.57; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:53:13-05:00
linear, 400 nodes, 800 edges, 20 removals one after another
  match, first by position   first    119 ms, others mean   17.4 median   6.10 max   84.1 | per removal: followed 1290, searches 1443, searched 6396, out 552, back 267, attempts 917, visited 1373
  match, first by rounds     first   96.2 ms, others mean   12.7 median   5.31 max   62.3 | per removal: followed 1541, searches 1607, searched 7361, out 679, back 339, attempts 1168, visited 1751
  clock, first by position   first   79.3 ms, others mean   11.8 median   4.81 max   54.4 | per removal: followed 1318, searches 1462, searched 6516, out 568, back 277, attempts 945, visited 1416
  clock, first by rounds     first   67.7 ms, others mean   11.0 median   4.02 max   49.5 | per removal: followed 1558, searches 1621, searched 7443, out 689, back 346, attempts 1185, visited 1778
  no heights: take all out   first   1746 ms, others mean    811 median   1305 max   1526 | per removal: followed 124100, searches 62578, searched 457106, out 62578, back 530, attempts 123727, visited 186209
  starting again             first    379 ms, others mean    374 median    365 max    428 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 207249, visited 311434
pairs, 150 nodes, 300 edges, 20 removals one after another
  match, first by position   first   22.5 ms, others mean   15.8 median   6.90 max   81.1 | per removal: followed 6806, searches 1659, searched 26860, out 39, back 15, attempts 2712, visited 2747
  match, first by rounds     first   41.4 ms, others mean   30.9 median   19.0 max    136 | per removal: followed 18916, searches 1984, searched 60107, out 111, back 88, attempts 14821, visited 15051
  clock, first by position   first   21.6 ms, others mean   15.6 median   6.90 max   79.7 | per removal: followed 6807, searches 1666, searched 26926, out 39, back 15, attempts 2712, visited 2747
  clock, first by rounds     first   42.5 ms, others mean   31.1 median   19.1 max    136 | per removal: followed 18905, searches 1996, searched 60102, out 111, back 88, attempts 14810, visited 15039
  no heights: take all out   first   1424 ms, others mean    857 median   1288 max   1393 | per removal: followed 797724, searches 8987, searched 2667117, out 8987, back 190, attempts 793629, visited 1115148
  starting again             first    592 ms, others mean    575 median    586 max    604 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 1212232, visited 1711746
both, 200 nodes, 400 edges, 20 removals one after another
  match, first by position   first   69.7 ms, others mean   7.94 median   2.97 max   33.1 | per removal: followed 1379, searches 1491, searched 6670, out 592, back 242, attempts 1043, visited 1560
  match, first by rounds     first   53.2 ms, others mean   7.14 median   5.28 max   25.2 | per removal: followed 1379, searches 1491, searched 6670, out 592, back 242, attempts 1043, visited 1560
  clock, first by position   first   41.0 ms, others mean   8.63 median   5.57 max   39.3 | per removal: followed 1400, searches 1504, searched 6761, out 603, back 245, attempts 1064, visited 1592
  clock, first by rounds     first   43.0 ms, others mean   7.83 median   2.98 max   36.5 | per removal: followed 1400, searches 1504, searched 6761, out 603, back 245, attempts 1064, visited 1592
  no heights: take all out   first    577 ms, others mean    291 median    470 max    563 | per removal: followed 54597, searches 27576, searched 199518, out 27576, back 331, attempts 54261, visited 81763
  starting again             first    136 ms, others mean    132 median    129 max    174 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 90427, visited 136015
after: load 3.61 2.89 1.73; 2026-12-24T07:54:27-05:00; 74 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.1% cpu30 0.1% cpu31 0.3% 
cpu 15 clock: 3797 MHz before, 3795 MHz after
