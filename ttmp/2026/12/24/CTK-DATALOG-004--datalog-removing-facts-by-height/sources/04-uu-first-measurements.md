commit 8b3389e+
== fallback
before: load 2.34 0.72 0.37; cpu 7 at 3797 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:44:41-05:00
                                    rules  | again ms | no limit: times again, followed and searched rows for each match of the old result | limit 0.1, 0.25, 0.5, 1: times again, * gave up
chain of 400, the middle edge       linear |    149 |  3.33  0.50 3.00  out 40200, back 0 | 1.44*  1.79*  2.12*  2.70*
chain of 400, the first edge        linear |    258 |  0.23  0.00 0.03  out 400, back 0 | 0.15   0.15   0.22   0.15 
chain of 400, the last edge         linear |    215 |  0.17  0.00 0.01  out 400, back 0 | 0.18   0.17   0.17   0.32 
chain of 400, edge 40               linear |    190 |  1.09  0.18 1.10  out 14760, back 0 | 1.25*  1.53*  1.01   1.13 
chain of 120, the middle edge       pairs  |   51.4 |  6.35  0.76 3.83  out 3660, back 0 | 1.88*  2.57*  3.56*  6.19 
chain of 120, edge 12               pairs  |    118 |  0.82  0.29 1.47  out 1404, back 0 | 1.20*  1.54*  0.80   0.84 
ring of 300, one edge               linear |    130 |  4.00  0.50 2.99  out 45150, back 0 | 1.77*  2.05*  2.40*  3.45*
ring of 80, one edge                pairs  |   72.2 |  5.02  0.84 2.40  out 3240, back 0 | 1.46*  2.26*  3.03*  5.21 
chain of 300, the middle edge       both   |   84.0 |  2.72  0.50 3.00  out 22650, back 0 | 1.34*  1.66*  2.01*  2.61*
random 300/600, 1 % of the edges    linear |    245 |  0.65  0.07 0.34  out 4168, back 1389 | 1.37*  0.59   0.66   0.67 
random 300/600, 5 %                 linear |    241 |  1.53  0.27 1.23  out 15571, back 4872 | 1.45*  1.63*  1.57   1.59 
random 300/600, 10 %                linear |    216 |  2.79  0.49 2.23  out 28911, back 6089 | 1.29*  1.68*  2.08*  2.74 
random 300/600, half                linear |   23.5 | 41.07  0.99 3.51  out 66639, back 126 | 6.47*  6.79*  6.69*  18.36*
random 300/600, all                 linear |   19.6 | 39.42  1.00 1.49  out 68384, back 0 | 11.35*  13.67*  12.13*  12.23*
dense 120/1200, one edge            linear |   96.1 |  0.25  0.00 0.01  out 8, back 8 | 0.16   0.22   0.17   0.15 
dense 120/1200, 10 %                linear |   93.8 |  1.00  0.12 0.39  out 263, back 263 | 1.20*  0.99   0.99   0.98 
dense 120/1200, half                linear |   66.6 |  3.21  0.63 1.25  out 3602, back 3146 | 1.84*  1.74*  1.75*  2.96 
random 120/240, one edge            pairs  |    322 |  0.28  0.04 0.16  out 207, back 18 | 0.28   0.29   0.28   0.28 
random 120/240, 10 %                pairs  |    216 |  1.49  0.39 1.19  out 1922, back 126 | 1.39*  1.68*  1.50   1.50 
random 120/240, half                pairs  |   23.6 | 24.79  0.98 4.06  out 7933, back 225 | 3.29*  5.95*  10.91*  24.91 
after: load 3.69 2.16 1.00; 2026-12-24T07:47:38-05:00; 177 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.0% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3797 MHz before, 3792 MHz after
== long-life
before: load 1.68 0.46 0.28; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:44:15-05:00
linear, 200 nodes, 400 edges, heights by match: means of 300 batches
  after   300: followed 566, out 218, back 70 | in a new database (25 samples): followed 373, out 135, back 60 | mean 4.68 ms, median 2.17
  after   600: followed 637, out 255, back 72 | in a new database (25 samples): followed 580, out 222, back 65 | mean 4.68 ms, median 1.74
  after   900: followed 659, out 264, back 87 | in a new database (25 samples): followed 588, out 245, back 62 | mean 4.50 ms, median 2.06
  after  1200: followed 765, out 311, back 109 | in a new database (25 samples): followed 770, out 309, back 121 | mean 5.78 ms, median 2.32
  after  1500: followed 830, out 340, back 111 | in a new database (25 samples): followed 666, out 266, back 102 | mean 6.04 ms, median 3.29
linear, 200 nodes, 400 edges, heights by clock: means of 300 batches
  after   300: followed 673, out 271, back 97 | in a new database (25 samples): followed 373, out 135, back 60 | mean 4.77 ms, median 2.13
  after   600: followed 754, out 313, back 98 | in a new database (25 samples): followed 580, out 222, back 65 | mean 5.34 ms, median 1.87
  after   900: followed 795, out 331, back 117 | in a new database (25 samples): followed 588, out 245, back 62 | mean 5.53 ms, median 2.50
  after  1200: followed 906, out 380, back 140 | in a new database (25 samples): followed 770, out 309, back 121 | mean 6.60 ms, median 2.50
  after  1500: followed 985, out 417, back 145 | in a new database (25 samples): followed 666, out 266, back 102 | mean 6.86 ms, median 3.59
== one-edge-less-large
before: load 0.09 0.06 0.15; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:43:40-05:00
linear, 1000 nodes, 2000 edges, 12 removals one after another
  match, first by position   first    653 ms, others mean   43.2 median   33.4 max    143 | per removal: followed 4798, searches 5129, searched 24004, out 2106, back 767, attempts 2911, visited 4409
  match, first by rounds     first    480 ms, others mean   50.1 median   32.1 max    180 | per removal: followed 5788, searches 5862, searched 28008, out 2600, back 1046, attempts 3901, visited 5893
  clock, first by position   first    708 ms, others mean   40.9 median   28.7 max    148 | per removal: followed 4810, searches 5143, searched 24069, out 2113, back 771, attempts 2924, visited 4429
  clock, first by rounds     first    521 ms, others mean   42.1 median   29.2 max    144 | per removal: followed 5807, searches 5881, searched 28099, out 2610, back 1050, attempts 3920, visited 5922
  starting again             first   3186 ms, others mean   3211 median   3121 max   3446 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 1334131, visited 2000758
after: load 2.19 0.66 0.35; 2026-12-24T07:44:37-05:00; 57 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.1% cpu4 0.6% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3795 MHz after
== one-edge-less
before: load 0.09 0.06 0.15; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:43:40-05:00
linear, 400 nodes, 800 edges, 20 removals one after another
  match, first by position   first    124 ms, others mean   15.5 median   5.04 max   67.3 | per removal: followed 1290, searches 1443, searched 6396, out 552, back 267, attempts 917, visited 1373
  match, first by rounds     first    100 ms, others mean   12.4 median   5.32 max   53.7 | per removal: followed 1541, searches 1607, searched 7361, out 679, back 339, attempts 1168, visited 1751
  clock, first by position   first   85.3 ms, others mean   12.7 median   10.0 max   34.5 | per removal: followed 1318, searches 1462, searched 6516, out 568, back 277, attempts 945, visited 1416
  clock, first by rounds     first   69.9 ms, others mean   11.9 median   4.74 max   46.1 | per removal: followed 1558, searches 1621, searched 7443, out 689, back 346, attempts 1185, visited 1778
  starting again             first    455 ms, others mean    373 median    367 max    432 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 207249, visited 311434
pairs, 150 nodes, 300 edges, 20 removals one after another
  match, first by position   first   25.6 ms, others mean   15.6 median   6.92 max   83.2 | per removal: followed 6806, searches 1659, searched 26860, out 39, back 15, attempts 2712, visited 2747
  match, first by rounds     first   42.4 ms, others mean   30.8 median   19.4 max    134 | per removal: followed 18916, searches 1984, searched 60107, out 111, back 88, attempts 14821, visited 15051
  clock, first by position   first   12.1 ms, others mean   14.7 median   7.31 max   79.7 | per removal: followed 6807, searches 1666, searched 26926, out 39, back 15, attempts 2712, visited 2747
  clock, first by rounds     first   39.2 ms, others mean   30.9 median   19.1 max    135 | per removal: followed 18905, searches 1996, searched 60102, out 111, back 88, attempts 14810, visited 15039
  starting again             first    585 ms, others mean    567 median    577 max    590 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 1212232, visited 1711746
both, 200 nodes, 400 edges, 20 removals one after another
  match, first by position   first   60.3 ms, others mean   7.96 median   2.98 max   41.1 | per removal: followed 1379, searches 1491, searched 6670, out 592, back 242, attempts 1043, visited 1560
  match, first by rounds     first   78.3 ms, others mean   8.22 median   3.26 max   45.5 | per removal: followed 1379, searches 1491, searched 6670, out 592, back 242, attempts 1043, visited 1560
  clock, first by position   first   59.8 ms, others mean   7.89 median   2.92 max   27.9 | per removal: followed 1400, searches 1504, searched 6761, out 603, back 245, attempts 1064, visited 1592
  clock, first by rounds     first   61.6 ms, others mean   7.63 median   2.93 max   25.6 | per removal: followed 1400, searches 1504, searched 6761, out 603, back 245, attempts 1064, visited 1592
  starting again             first    179 ms, others mean    131 median    127 max    174 | per removal: followed 0, searches 0, searched 0, out 0, back 0, attempts 90427, visited 136015
after: load 1.47 0.40 0.26; 2026-12-24T07:44:11-05:00; 31 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.1% cpu25 0.3% cpu26 0.0% cpu27 0.2% cpu8 0.0% cpu9 0.0% 
cpu 11 clock: 3796 MHz before, 3787 MHz after
== three-ways
before: load 3.56 2.16 1.00; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:47:41-05:00
a closed node more, 20,000 nodes, 60,000 edges, reach(Y) :- reach(X), edge(X,Y), not closed(Y)
  today 77.8 ms, prototype 0.20 ms (slowest 75.2, the first 22.0); reach repair 30
open them again
  today 78.3 ms, prototype 0.13 ms (slowest 16.5, the first 16.5); reach insert 30
an edge more, 200 nodes, 400 edges, apart(X,Y) :- node(X), node(Y), not path(X,Y)
  today 35.6 ms, prototype 1.53 ms (slowest 10.5, the first 5.16); path insert 30, apart repair 16
an edge less in the same
  today 68.7 ms, prototype 5.18 ms (slowest 30.2, the first 8.56); path repair 30, apart insert 11
a weighted edge more, 20,000 nodes, 100,000 edges: dist, and reach, which reads it
  today 27.9 ms, prototype 0.19 ms (slowest 9.12, the first 0.19); dist insert 30, reach repair 16, near repair 16
a weighted edge less in the same
  today 353 ms, prototype 0.14 ms (slowest 28.1, the first 4.61); dist repair 30, reach repair 4, near repair 4
a weighted edge less, all pairs of 150 nodes, 1,500 edges
  today 488 ms, prototype 1.09 ms (slowest 43.4, the first 13.1); dist repair 30
after: load 3.52 2.33 1.11; 2026-12-24T07:48:24-05:00; 43 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.1% cpu5 0.1% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3793 MHz after
== without-removals
before: load 0.09 0.06 0.15; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T07:43:40-05:00
linear      app    median    374 ms, best    350,  177 bytes for each of 106176 rows
linear      lazy   median    379 ms, best    357,  177 bytes for each of 106176 rows
linear      clock  median    396 ms, best    385,  212 bytes for each of 106176 rows
linear      match  median    430 ms, best    417,  213 bytes for each of 106176 rows
linear      key    median    403 ms, best    382,  212 bytes for each of 106176 rows
linear      app    median    352 ms, best    341,  177 bytes for each of 106176 rows
linear      lazy   median    374 ms, best    355,  177 bytes for each of 106176 rows
linear      clock  median    402 ms, best    372,  212 bytes for each of 106176 rows
linear      match  median    432 ms, best    418,  212 bytes for each of 106176 rows
linear      key    median    412 ms, best    385,  212 bytes for each of 106176 rows
linear      app    median    362 ms, best    343,  177 bytes for each of 106176 rows
linear      lazy   median    376 ms, best    357,  177 bytes for each of 106176 rows
linear      clock  median    393 ms, best    382,  212 bytes for each of 106176 rows
linear      match  median    437 ms, best    412,  212 bytes for each of 106176 rows
linear      key    median    410 ms, best    389,  212 bytes for each of 106176 rows
pairs       app    median   1370 ms, best   1342,  243 bytes for each of 23817 rows
pairs       lazy   median   1415 ms, best   1384,  244 bytes for each of 23817 rows
pairs       clock  median   1409 ms, best   1372,  281 bytes for each of 23817 rows
pairs       match  median   1436 ms, best   1402,  282 bytes for each of 23817 rows
pairs       key    median   1429 ms, best   1384,  281 bytes for each of 23817 rows
pairs       app    median   1374 ms, best   1359,  243 bytes for each of 23817 rows
pairs       lazy   median   1407 ms, best   1366,  243 bytes for each of 23817 rows
pairs       clock  median   1403 ms, best   1372,  281 bytes for each of 23817 rows
pairs       match  median   1416 ms, best   1400,  282 bytes for each of 23817 rows
pairs       key    median   1426 ms, best   1387,  282 bytes for each of 23817 rows
pairs       app    median   1384 ms, best   1340,  243 bytes for each of 23817 rows
pairs       lazy   median   1414 ms, best   1375,  243 bytes for each of 23817 rows
pairs       clock  median   1411 ms, best   1381,  281 bytes for each of 23817 rows
pairs       match  median   1420 ms, best   1401,  283 bytes for each of 23817 rows
pairs       key    median   1404 ms, best   1373,  281 bytes for each of 23817 rows
generation  app    median    570 ms, best    548,  174 bytes for each of 105318 rows
generation  lazy   median    575 ms, best    554,  174 bytes for each of 105318 rows
generation  clock  median    593 ms, best    575,  209 bytes for each of 105318 rows
generation  match  median    630 ms, best    608,  209 bytes for each of 105318 rows
generation  key    median    611 ms, best    593,  209 bytes for each of 105318 rows
generation  app    median    565 ms, best    545,  174 bytes for each of 105318 rows
generation  lazy   median    576 ms, best    559,  174 bytes for each of 105318 rows
generation  clock  median    599 ms, best    578,  209 bytes for each of 105318 rows
generation  match  median    634 ms, best    616,  209 bytes for each of 105318 rows
generation  key    median    607 ms, best    589,  209 bytes for each of 105318 rows
generation  app    median    567 ms, best    545,  174 bytes for each of 105318 rows
generation  lazy   median    583 ms, best    563,  174 bytes for each of 105318 rows
generation  clock  median    597 ms, best    579,  209 bytes for each of 105318 rows
generation  match  median    635 ms, best    619,  209 bytes for each of 105318 rows
generation  key    median    612 ms, best    588,  209 bytes for each of 105318 rows
both        app    median    286 ms, best    276,  193 bytes for each of 92083 rows
both        lazy   median    300 ms, best    284,  193 bytes for each of 92083 rows
both        clock  median    308 ms, best    301,  233 bytes for each of 92083 rows
both        match  median    349 ms, best    347,  224 bytes for each of 92083 rows
both        key    median    323 ms, best    304,  207 bytes for each of 92083 rows
both        app    median    288 ms, best    271,  193 bytes for each of 92083 rows
both        lazy   median    285 ms, best    282,  193 bytes for each of 92083 rows
both        clock  median    311 ms, best    301,  233 bytes for each of 92083 rows
both        match  median    358 ms, best    342,  224 bytes for each of 92083 rows
both        key    median    326 ms, best    304,  207 bytes for each of 92083 rows
both        app    median    283 ms, best    274,  193 bytes for each of 92083 rows
both        lazy   median    300 ms, best    293,  193 bytes for each of 92083 rows
both        clock  median    318 ms, best    301,  233 bytes for each of 92083 rows
both        match  median    352 ms, best    347,  224 bytes for each of 92083 rows
both        key    median    328 ms, best    303,  207 bytes for each of 92083 rows
distances   app    median    520 ms, best    505,  289 bytes for each of 24000 rows
distances   lazy   median    535 ms, best    517,  289 bytes for each of 24000 rows
distances   clock  median    547 ms, best    536,  366 bytes for each of 24000 rows
distances   match  median    597 ms, best    572,  364 bytes for each of 24000 rows
distances   key    median    547 ms, best    527,  351 bytes for each of 24000 rows
distances   app    median    519 ms, best    501,  289 bytes for each of 24000 rows
distances   lazy   median    531 ms, best    517,  289 bytes for each of 24000 rows
distances   clock  median    546 ms, best    532,  366 bytes for each of 24000 rows
distances   match  median    599 ms, best    579,  364 bytes for each of 24000 rows
distances   key    median    552 ms, best    530,  351 bytes for each of 24000 rows
distances   app    median    521 ms, best    505,  289 bytes for each of 24000 rows
distances   lazy   median    528 ms, best    518,  289 bytes for each of 24000 rows
distances   clock  median    548 ms, best    534,  366 bytes for each of 24000 rows
distances   match  median    598 ms, best    574,  364 bytes for each of 24000 rows
distances   key    median    575 ms, best    537,  351 bytes for each of 24000 rows
insertions  app    median   0.60 ms, best   0.05,  179 bytes for each of 106176 rows
insertions  lazy   median   0.63 ms, best   0.06,  180 bytes for each of 106176 rows
insertions  clock  median   0.70 ms, best   0.06,  215 bytes for each of 106176 rows
insertions  match  median   0.65 ms, best   0.05,  217 bytes for each of 106176 rows
insertions  key    median   0.64 ms, best   0.05,  215 bytes for each of 106176 rows
insertions  app    median   0.58 ms, best   0.06,  180 bytes for each of 106176 rows
insertions  lazy   median   0.66 ms, best   0.06,  182 bytes for each of 106176 rows
insertions  clock  median   0.75 ms, best   0.06,  217 bytes for each of 106176 rows
insertions  match  median   0.66 ms, best   0.07,  217 bytes for each of 106176 rows
insertions  key    median   0.63 ms, best   0.05,  217 bytes for each of 106176 rows
insertions  app    median   0.58 ms, best   0.05,  180 bytes for each of 106176 rows
insertions  lazy   median   0.63 ms, best   0.06,  181 bytes for each of 106176 rows
insertions  clock  median   0.70 ms, best   0.06,  215 bytes for each of 106176 rows
insertions  match  median   0.91 ms, best   0.06,  217 bytes for each of 106176 rows
insertions  key    median   0.69 ms, best   0.06,  217 bytes for each of 106176 rows
after: load 3.80 2.69 1.57; 2026-12-24T07:53:10-05:00; 570 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.1% cpu14 0.0% cpu28 0.1% cpu29 0.1% cpu30 0.1% cpu31 0.0% 
cpu 15 clock: 3796 MHz before, 3795 MHz after
