commit 21afe66+
== fallback
before: load 2.09 1.32 1.44; cpu 7 at 3797 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:15:46-05:00
                                           starting again   | no limit: later, cost, first | limit 0.2, 0.3, 0.4: later/first, * gave up
chain of 400, the middle edge       linear    131 ms  182 ns/cost |  3.66  3.34  200 ns/cost   3.34 |  1.56*/1.75*  1.59*/1.78*  1.72*/1.92*
chain of 400, the first edge        linear    224 ms  310 ns/cost |  0.09  0.03  860 ns/cost   0.19 |    0.06/0.19    0.06/0.19    0.06/0.19
chain of 400, the last edge         linear    233 ms  323 ns/cost |  0.04  0.03  491 ns/cost   0.17 |    0.06/0.16    0.07/0.17    0.04/0.17
chain of 400, edge 40               linear    194 ms  268 ns/cost |  0.90  1.23  196 ns/cost   1.06 |  1.21*/1.35*  1.25*/1.49*  1.29*/1.50*
chain of 120, the middle edge       pairs    45.9 ms  133 ns/cost |  6.78  6.88  131 ns/cost   6.70 |  1.68*/1.68*  1.80*/1.78*  1.86*/1.89*
chain of 120, edge 12               pairs     109 ms  315 ns/cost |  0.94  2.64  113 ns/cost   0.82 |  1.28*/1.27*  1.29*/1.31*  1.34*/1.35*
ring of 300, one edge               linear    122 ms  151 ns/cost |  3.48  3.34  157 ns/cost   4.02 |  1.74*/1.80*  1.76*/1.98*  1.83*/2.17*
ring of 80, one edge                pairs    44.8 ms   80 ns/cost |  8.10  4.66  138 ns/cost   7.99 |  1.85*/1.87*  1.99*/2.01*  2.18*/2.19*
chain of 300, the middle edge       both     72.1 ms  177 ns/cost |  2.98  3.34  158 ns/cost   3.12 |  1.40*/1.63*  1.45*/1.72*  1.56*/1.78*
random 300/600, 1 % of the edges    linear    221 ms  322 ns/cost |  0.50  0.48  335 ns/cost   0.67 |  1.45*/1.57*  1.58*/1.60*  1.51*/1.70*
random 300/600, 5 %                 linear    223 ms  324 ns/cost |  1.57  1.74  294 ns/cost   1.66 |  1.23*/1.49*  1.41*/1.52*  1.47*/1.58*
random 300/600, 10 %                linear    184 ms  268 ns/cost |  3.03  3.14  259 ns/cost   3.06 |  1.49*/1.77*  1.63*/1.81*  1.86*/1.84*
random 300/600, half                linear   23.2 ms   34 ns/cost | 36.32  6.11  200 ns/cost  40.66 |  3.99*/4.88*  8.06*/8.57*  8.75*/9.84*
random 300/600, all                 linear   15.7 ms   23 ns/cost | 42.46  5.38  180 ns/cost  44.31 |  5.53*/6.37*  7.20*/9.95* 8.72*/11.13*
dense 120/1200, one edge            linear    114 ms  438 ns/cost |  0.12  0.02 2434 ns/cost   0.14 |    0.11/0.15    0.11/0.14    0.11/0.14
dense 120/1200, 10 %                linear   81.8 ms  314 ns/cost |  1.16  1.02  358 ns/cost   1.20 |  1.56*/1.63*  1.57*/1.67*  1.89*/1.90*
dense 120/1200, half                linear   61.1 ms  235 ns/cost |  3.45  2.72  298 ns/cost   3.40 |  1.39*/1.47*  1.53*/1.56*  1.62*/1.71*
random 120/240, one edge            pairs     291 ms  373 ns/cost |  0.33  0.38  321 ns/cost   0.34 |  1.18*/1.17*  1.29*/1.30*    0.33/0.33
random 120/240, 10 %                pairs     199 ms  255 ns/cost |  1.65  2.41  175 ns/cost   1.66 |  1.25*/1.26*  1.32*/1.43*  1.37*/1.39*
random 120/240, half                pairs    21.4 ms   27 ns/cost | 27.44  7.87   96 ns/cost  27.32 |  3.24*/3.24*  3.75*/3.77*  4.26*/4.34*
after: load 3.71 2.78 2.03; 2026-12-24T08:19:32-05:00; 226 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.2% cpu4 0.4% cpu5 0.1% cpu6 0.0% 
cpu 7 clock: 3797 MHz before, 3794 MHz after
== long-life
before: load 1.43 1.15 1.39; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:15:22-05:00
linear, 200 nodes, 400 edges: means of 300 batches
  after   300: followed 680, out 273, back 98 | in a new database (25 samples): followed 513, out 200, back 85 | mean 5.08 ms, median 2.24
  after   600: followed 771, out 312, back 116 | in a new database (25 samples): followed 440, out 158, back 62 | mean 5.07 ms, median 2.49
  after   900: followed 751, out 317, back 103 | in a new database (25 samples): followed 485, out 186, back 68 | mean 5.06 ms, median 2.56
  after  1200: followed 782, out 325, back 108 | in a new database (25 samples): followed 466, out 187, back 46 | mean 4.98 ms, median 2.32
  after  1500: followed 688, out 283, back 94 | in a new database (25 samples): followed 529, out 220, back 80 | mean 4.51 ms, median 1.79
pairs, 80 nodes, 160 edges: means of 300 batches
  after   300: followed 10459, out 102, back 59 | in a new database (25 samples): followed 3146, out 31, back 7 | mean 12.9 ms, median 4.47
  after   600: followed 12113, out 118, back 70 | in a new database (25 samples): followed 3478, out 35, back 7 | mean 15.2 ms, median 5.13
  after   900: followed 11746, out 119, back 81 | in a new database (25 samples): followed 7112, out 67, back 10 | mean 14.4 ms, median 4.81
  after  1200: followed 10504, out 110, back 68 | in a new database (25 samples): followed 6929, out 70, back 7 | mean 13.6 ms, median 4.72
  after  1500: followed 13287, out 133, back 86 | in a new database (25 samples): followed 4560, out 48, back 8 | mean 17.0 ms, median 5.32
after: load 2.84 1.57 1.53; 2026-12-24T08:16:14-05:00; 52 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% cpu25 0.0% cpu26 0.0% cpu27 0.0% cpu8 0.2% cpu9 0.0% 
cpu 11 clock: 3796 MHz before, 3794 MHz after
== one-edge-less-large
waiting: CPU 7's group is busy (cpu20 0.0% cpu21 0.0% cpu22 4.5% cpu23 0.5% cpu4 0.5% cpu5 0.0% cpu6 0.0% )
before: load 0.41 0.95 1.34; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:14:54-05:00
linear, 1000 nodes, 2000 edges, 12 removals one after another
  repair, 0 given up         first    693 ms, others mean   46.7 median   27.8 max    136 | per removal: matches 4810, searches 5143, searched 24069, out 2113, back 771, attempts 2924, visited 4429
  repair, no limit           first    456 ms, others mean   38.2 median   25.8 max    131 | per removal: matches 4810, searches 5143, searched 24069, out 2113, back 771, attempts 2924, visited 4429
  starting again             first   3220 ms, others mean   3089 median   3063 max   3309 | per removal: matches 0, searches 0, searched 0, out 0, back 0, attempts 1334131, visited 2000758
after: load 2.09 1.32 1.44; 2026-12-24T08:15:42-05:00; 48 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.3% cpu21 0.0% cpu22 0.1% cpu23 0.1% cpu4 0.9% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3791 MHz after
== one-edge-less
before: load 0.41 0.95 1.34; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:14:52-05:00
linear, 400 nodes, 800 edges, 20 removals one after another
  repair, 0 given up         first    115 ms, others mean   14.8 median   6.20 max   65.3 | per removal: matches 1318, searches 1462, searched 6516, out 568, back 277, attempts 945, visited 1416
  repair, no limit           first    102 ms, others mean   12.7 median   5.85 max   54.1 | per removal: matches 1318, searches 1462, searched 6516, out 568, back 277, attempts 945, visited 1416
  starting again             first    344 ms, others mean    350 median    346 max    404 | per removal: matches 0, searches 0, searched 0, out 0, back 0, attempts 207249, visited 311434
pairs, 150 nodes, 300 edges, 20 removals one after another
  repair, 0 given up         first   34.0 ms, others mean   14.8 median   8.05 max   78.1 | per removal: matches 6807, searches 1666, searched 26926, out 39, back 15, attempts 2712, visited 2747
  repair, no limit           first   11.1 ms, others mean   13.8 median   6.09 max   74.9 | per removal: matches 6807, searches 1666, searched 26926, out 39, back 15, attempts 2712, visited 2747
  starting again             first    549 ms, others mean    531 median    540 max    567 | per removal: matches 0, searches 0, searched 0, out 0, back 0, attempts 1212232, visited 1711746
both, 200 nodes, 400 edges, 20 removals one after another
  repair, 0 given up         first   64.4 ms, others mean   7.27 median   2.68 max   38.5 | per removal: matches 1400, searches 1504, searched 6761, out 603, back 245, attempts 1064, visited 1592
  repair, no limit           first   57.2 ms, others mean   8.81 median   4.84 max   34.1 | per removal: matches 1400, searches 1504, searched 6761, out 603, back 245, attempts 1064, visited 1592
  starting again             first    131 ms, others mean    125 median    123 max    145 | per removal: matches 0, searches 0, searched 0, out 0, back 0, attempts 90427, visited 136015
after: load 1.29 1.12 1.38; 2026-12-24T08:15:17-05:00; 25 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% cpu25 0.0% cpu26 0.0% cpu27 0.0% cpu8 0.2% cpu9 0.0% 
cpu 11 clock: 3796 MHz before, 3791 MHz after
== share
before: load 2.85 1.60 1.53; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:16:18-05:00
25 batches; ms in all, and how many repairs gave up
share                                  0           0.1           0.2           0.3           0.4           0.6             1      Infinity
linear 300/450                  2873 (0)     1736 (13)      1113 (8)      1028 (7)       870 (5)       504 (1)       430 (0)       449 (0)
linear 300/600                  6220 (0)      1258 (4)       279 (0)       296 (0)       276 (0)       284 (0)       317 (0)       293 (0)
linear 300/600, 10 edges        5645 (0)     6454 (25)     6636 (25)     6742 (24)     6334 (21)     4100 (10)      3047 (3)      2732 (0)
linear 150/1500                 3663 (0)      59.7 (0)      63.6 (0)      60.4 (0)      63.7 (0)      80.3 (0)      60.7 (0)      61.8 (0)
pairs 120/180                   3371 (0)     2090 (14)      1382 (8)      1433 (8)      1366 (7)       829 (3)       609 (1)       742 (0)
pairs 120/240                   8482 (0)      1913 (5)      1339 (3)       709 (1)       722 (1)       422 (0)       432 (0)       436 (0)
pairs 120/240, 5 edges          7556 (0)     8238 (25)     6891 (20)     5844 (16)     5283 (14)      3668 (7)      3146 (4)      3440 (0)
both 200/400                    3958 (0)     2181 (12)      1323 (6)       808 (3)       513 (1)       385 (0)       371 (0)       359 (0)
distances 100/400               1695 (0)       656 (7)       318 (3)       258 (2)       265 (2)       151 (0)       152 (0)       154 (0)
after: load 4.38 2.77 1.99; 2026-12-24T08:19:00-05:00; 162 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% cpu25 0.0% cpu26 0.0% cpu27 0.0% cpu8 0.1% cpu9 0.0% 
cpu 11 clock: 3796 MHz before, 3793 MHz after
== three-ways
before: load 4.49 2.71 1.96; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:18:42-05:00
a closed node more, 20,000 nodes, 60,000 edges, reach(Y) :- reach(X), edge(X,Y), not closed(Y)
  today 77.4 ms, prototype 0.18 ms (slowest 79.6, the first 21.7); reach repair 30
open them again
  today 79.8 ms, prototype 0.13 ms (slowest 32.4, the first 32.4); reach insert 30
an edge more, 200 nodes, 400 edges, apart(X,Y) :- node(X), node(Y), not path(X,Y)
  today 35.8 ms, prototype 0.32 ms (slowest 16.9, the first 5.22); path insert 30, apart repair 16
an edge less in the same
  today 67.6 ms, prototype 5.15 ms (slowest 30.3, the first 9.55); path repair 30, apart insert 11
a weighted edge more, 20,000 nodes, 100,000 edges: dist, and reach, which reads it
  today 27.9 ms, prototype 0.19 ms (slowest 13.8, the first 8.21); dist insert 30, reach repair 16, near repair 4, near rebuild (gave up) 12
a weighted edge less in the same
  today 344 ms, prototype 0.13 ms (slowest 38.6, the first 4.70); dist repair 30, reach repair 4, near rebuild (gave up) 3, near repair 1
a weighted edge less, all pairs of 150 nodes, 1,500 edges
  today 462 ms, prototype 0.60 ms (slowest 44.7, the first 15.5); dist repair 30
after: load 3.77 2.76 2.01; 2026-12-24T08:19:23-05:00; 41 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3796 MHz before, 3793 MHz after
== without-removals
before: load 0.41 0.95 1.34; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:14:52-05:00
linear      app    median    357 ms, best    336,  177 bytes for each of 106176 rows
linear      new    median    361 ms, best    344,  177 bytes for each of 106176 rows
linear      app    median    369 ms, best    341,  177 bytes for each of 106176 rows
linear      new    median    359 ms, best    344,  177 bytes for each of 106176 rows
linear      app    median    358 ms, best    338,  177 bytes for each of 106176 rows
linear      new    median    348 ms, best    343,  177 bytes for each of 106176 rows
pairs       app    median   1375 ms, best   1336,  242 bytes for each of 23817 rows
pairs       new    median   1384 ms, best   1368,  242 bytes for each of 23817 rows
pairs       app    median   1362 ms, best   1332,  242 bytes for each of 23817 rows
pairs       new    median   1366 ms, best   1333,  242 bytes for each of 23817 rows
pairs       app    median   1371 ms, best   1356,  242 bytes for each of 23817 rows
pairs       new    median   1413 ms, best   1365,  242 bytes for each of 23817 rows
generation  app    median    570 ms, best    556,  174 bytes for each of 105318 rows
generation  new    median    570 ms, best    547,  174 bytes for each of 105318 rows
generation  app    median    569 ms, best    551,  174 bytes for each of 105318 rows
generation  new    median    558 ms, best    547,  174 bytes for each of 105318 rows
generation  app    median    573 ms, best    556,  174 bytes for each of 105318 rows
generation  new    median    565 ms, best    543,  174 bytes for each of 105318 rows
both        app    median    279 ms, best    276,  184 bytes for each of 92083 rows
both        new    median    273 ms, best    261,  192 bytes for each of 92083 rows
both        app    median    298 ms, best    275,  193 bytes for each of 92083 rows
both        new    median    274 ms, best    270,  192 bytes for each of 92083 rows
both        app    median    280 ms, best    272,  193 bytes for each of 92083 rows
both        new    median    289 ms, best    272,  193 bytes for each of 92083 rows
distances   app    median    537 ms, best    507,  289 bytes for each of 24000 rows
distances   new    median    518 ms, best    493,  289 bytes for each of 24000 rows
distances   app    median    525 ms, best    508,  289 bytes for each of 24000 rows
distances   new    median    516 ms, best    486,  289 bytes for each of 24000 rows
distances   app    median    522 ms, best    508,  289 bytes for each of 24000 rows
distances   new    median    518 ms, best    486,  289 bytes for each of 24000 rows
insertions  app    median   0.57 ms, best   0.06,  180 bytes for each of 106176 rows
insertions  new    median   0.71 ms, best   0.06,  180 bytes for each of 106176 rows
insertions  app    median   0.57 ms, best   0.06,  180 bytes for each of 106176 rows
insertions  new    median   0.60 ms, best   0.06,  180 bytes for each of 106176 rows
insertions  app    median   0.56 ms, best   0.06,  180 bytes for each of 106176 rows
insertions  new    median   0.60 ms, best   0.06,  179 bytes for each of 106176 rows
compile     app    median   0.39 ms, best   0.35,  614 bytes for each of 14 rows
compile     new    median   0.39 ms, best   0.37,  609 bytes for each of 14 rows
compile     app    median   0.39 ms, best   0.36,  614 bytes for each of 14 rows
compile     new    median   0.39 ms, best   0.37,  609 bytes for each of 14 rows
compile     app    median   0.39 ms, best   0.36,  614 bytes for each of 14 rows
compile     new    median   0.39 ms, best   0.37,  609 bytes for each of 14 rows
after: load 4.61 2.70 1.95; 2026-12-24T08:18:38-05:00; 226 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3796 MHz before, 3793 MHz after
