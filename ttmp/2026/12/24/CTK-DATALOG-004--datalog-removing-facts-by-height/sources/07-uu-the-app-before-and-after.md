commit 082bb91+
== fallback
before: load 0.67 0.74 0.94; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:41:20-05:00
                                           starting again   | no limit: later, cost, first | limit 0.5, 0.6: later/first, * gave up
chain of 400, the middle edge       linear    142 ms  197 ns/cost |  3.35  3.34  197 ns/cost   3.11 |  1.62*/1.93*  1.70*/1.91*
chain of 400, the first edge        linear    230 ms  318 ns/cost |  0.03  0.03  297 ns/cost   0.17 |    0.05/0.19    0.03/0.19
chain of 400, the last edge         linear    224 ms  311 ns/cost |  0.05  0.03  487 ns/cost   0.18 |    0.05/0.16    0.05/0.18
chain of 400, edge 40               linear    192 ms  266 ns/cost |  0.89  1.23  193 ns/cost   1.05 |  1.53*/1.56*  1.57*/1.58*
chain of 120, the middle edge       pairs    44.6 ms  129 ns/cost |  6.82  6.88  128 ns/cost   6.80 |  2.06*/2.09*  2.16*/2.15*
chain of 120, edge 12               pairs     110 ms  318 ns/cost |  0.80  2.64   96 ns/cost   0.82 |  1.37*/1.36*  1.39*/1.40*
ring of 300, one edge               linear    121 ms  150 ns/cost |  3.89  3.34  175 ns/cost   4.07 |  2.02*/2.28*  2.07*/2.28*
ring of 80, one edge                pairs    45.6 ms   81 ns/cost |  7.75  4.66  135 ns/cost   7.74 |  2.31*/2.30*  2.50*/2.52*
chain of 300, the middle edge       both     76.6 ms  188 ns/cost |  2.67  3.34  150 ns/cost   3.05 |  1.53*/1.70*  1.63*/1.93*
random 300/600, 1 % of the edges    linear    234 ms  340 ns/cost |  0.55  0.48  390 ns/cost   0.62 |    0.54/0.68    0.56/0.65
random 300/600, 5 %                 linear    237 ms  344 ns/cost |  1.36  1.74  270 ns/cost   1.64 |  1.43*/1.53*  1.50*/1.64*
random 300/600, 10 %                linear    181 ms  263 ns/cost |  2.88  3.14  241 ns/cost   3.24 |  1.78*/1.89*  1.83*/2.04*
random 300/600, half                linear   27.8 ms   40 ns/cost | 30.50  6.11  201 ns/cost  32.93 |  7.67*/9.24*  8.30*/9.63*
random 300/600, all                 linear   16.3 ms   24 ns/cost | 43.29  5.38  191 ns/cost  45.83 | 12.91*/15.29* 14.74*/17.65*
dense 120/1200, one edge            linear    112 ms  429 ns/cost |  0.11  0.02 2238 ns/cost   0.15 |    0.11/0.15    0.11/0.16
dense 120/1200, 10 %                linear   83.8 ms  322 ns/cost |  1.14  1.02  359 ns/cost   1.17 |  1.89*/1.75*  1.74*/2.01*
dense 120/1200, half                linear   56.9 ms  218 ns/cost |  3.48  2.72  279 ns/cost   3.66 |  1.82*/1.89*  2.30*/2.47*
random 120/240, one edge            pairs     294 ms  376 ns/cost |  0.25  0.38  246 ns/cost   0.33 |    0.32/0.33    0.32/0.33
random 120/240, 10 %                pairs     201 ms  258 ns/cost |  1.62  2.41  174 ns/cost   1.62 |  1.53*/1.56*  1.62*/1.61*
random 120/240, half                pairs    21.8 ms   28 ns/cost | 26.75  7.87   95 ns/cost  26.70 |  4.79*/4.81*  5.36*/5.59*
after: load 3.54 2.26 1.52; 2026-12-24T08:44:23-05:00; 183 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% cpu25 0.0% cpu26 0.0% cpu27 0.2% cpu8 0.0% cpu9 0.0% 
cpu 11 clock: 3796 MHz before, 3792 MHz after
== three-ways
before: load 0.67 0.74 0.94; cpu 7 at 3797 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:41:20-05:00
a closed node more, 20,000 nodes, 60,000 edges, reach(Y) :- reach(X), edge(X,Y), not closed(Y)
  before 77.1 ms (mean 79.8), now 0.20 ms (mean 3.79, slowest 81.6, the first 20.9); reach repair 30
open them again
  before 77.6 ms (mean 76.0), now 0.11 ms (mean 1.21, slowest 32.6, the first 32.6); reach insert 30
an edge more, 200 nodes, 400 edges, apart(X,Y) :- node(X), node(Y), not path(X,Y)
  before 36.2 ms (mean 24.1), now 0.32 ms (mean 2.82, slowest 17.0, the first 5.16); path insert 30, apart repair 16
an edge less in the same
  before 83.1 ms (mean 80.2), now 5.00 ms (mean 9.32, slowest 28.2, the first 9.35); path repair 30, apart insert 11
a weighted edge more, 20,000 nodes, 100,000 edges: dist, and reach, which reads it
  before 28.2 ms (mean 19.1), now 0.17 ms (mean 1.37, slowest 24.8, the first 24.8); dist insert 30, reach repair 16, near repair 16
a weighted edge less in the same
  before 334 ms (mean 343), now 0.14 ms (mean 2.07, slowest 39.1, the first 4.60); dist repair 30, reach repair 4, near repair 4
a weighted edge less, all pairs of 150 nodes, 1,500 edges
  before 465 ms (mean 470), now 0.84 ms (mean 4.63, slowest 33.0, the first 13.1); dist repair 30
an edge less, linear, 1000 nodes, 2000 edges
  before 3059 ms (mean 3137), now 48.7 ms (mean 98.9, slowest 457, the first 457); path repair 10
an edge less, linear, 400 nodes, 800 edges
  before 357 ms (mean 364), now 7.46 ms (mean 16.7, slowest 71.4, the first 71.4); path repair 20
an edge less, pairs, 150 nodes, 300 edges
  before 554 ms (mean 548), now 11.5 ms (mean 17.0, slowest 77.7, the first 13.8); path repair 20
an edge less, both, 200 nodes, 400 edges
  before 129 ms (mean 129), now 7.68 ms (mean 16.3, slowest 81.7, the first 53.3); odd,even repair 20
after: load 3.78 1.88 1.34; 2026-12-24T08:43:03-05:00; 103 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.1% cpu21 0.1% cpu22 0.0% cpu23 0.0% cpu4 0.0% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3797 MHz before, 3796 MHz after
== without-removals
waiting: CPU 15's group is busy (cpu12 0.0% cpu13 2.0% cpu14 0.0% cpu28 0.0% cpu29 4.0% cpu30 0.0% cpu31 1.0% )
before: load 0.67 0.74 0.94; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T08:41:22-05:00
linear      before median    359 ms, best    342,  177 bytes for each of 106176 rows
linear      now    median    364 ms, best    351,  177 bytes for each of 106176 rows
linear      before median    368 ms, best    342,  177 bytes for each of 106176 rows
linear      now    median    347 ms, best    344,  177 bytes for each of 106176 rows
linear      before median    361 ms, best    340,  177 bytes for each of 106176 rows
linear      now    median    351 ms, best    344,  177 bytes for each of 106176 rows
pairs       before median   1382 ms, best   1354,  242 bytes for each of 23817 rows
pairs       now    median   1373 ms, best   1352,  242 bytes for each of 23817 rows
pairs       before median   1377 ms, best   1336,  243 bytes for each of 23817 rows
pairs       now    median   1388 ms, best   1363,  242 bytes for each of 23817 rows
pairs       before median   1367 ms, best   1351,  242 bytes for each of 23817 rows
pairs       now    median   1382 ms, best   1360,  242 bytes for each of 23817 rows
generation  before median    564 ms, best    541,  174 bytes for each of 105318 rows
generation  now    median    553 ms, best    535,  174 bytes for each of 105318 rows
generation  before median    566 ms, best    550,  174 bytes for each of 105318 rows
generation  now    median    554 ms, best    543,  174 bytes for each of 105318 rows
generation  before median    564 ms, best    547,  174 bytes for each of 105318 rows
generation  now    median    543 ms, best    537,  174 bytes for each of 105318 rows
both        before median    274 ms, best    269,  193 bytes for each of 92083 rows
both        now    median    271 ms, best    263,  192 bytes for each of 92083 rows
both        before median    287 ms, best    270,  193 bytes for each of 92083 rows
both        now    median    272 ms, best    259,  192 bytes for each of 92083 rows
both        before median    276 ms, best    271,  193 bytes for each of 92083 rows
both        now    median    272 ms, best    256,  193 bytes for each of 92083 rows
distances   before median    527 ms, best    503,  289 bytes for each of 24000 rows
distances   now    median    499 ms, best    487,  289 bytes for each of 24000 rows
distances   before median    521 ms, best    507,  289 bytes for each of 24000 rows
distances   now    median    509 ms, best    490,  289 bytes for each of 24000 rows
distances   before median    528 ms, best    507,  290 bytes for each of 24000 rows
distances   now    median    501 ms, best    480,  289 bytes for each of 24000 rows
insertions  before median   1.09 ms, best   0.05,  179 bytes for each of 106176 rows
insertions  now    median   0.58 ms, best   0.05,  180 bytes for each of 106176 rows
insertions  before median   0.57 ms, best   0.06,  179 bytes for each of 106176 rows
insertions  now    median   0.57 ms, best   0.04,  179 bytes for each of 106176 rows
insertions  before median   0.58 ms, best   0.05,  180 bytes for each of 106176 rows
insertions  now    median   0.55 ms, best   0.05,  180 bytes for each of 106176 rows
compile     before median   0.38 ms, best   0.36,  614 bytes for each of 14 rows
compile     now    median   0.39 ms, best   0.36,  609 bytes for each of 14 rows
compile     before median   0.38 ms, best   0.36,  614 bytes for each of 14 rows
compile     now    median   0.39 ms, best   0.34,  609 bytes for each of 14 rows
compile     before median   0.38 ms, best   0.37,  614 bytes for each of 14 rows
compile     now    median   0.39 ms, best   0.37,  609 bytes for each of 14 rows
after: load 2.92 2.26 1.55; 2026-12-24T08:45:06-05:00; 224 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.1% cpu13 0.2% cpu14 0.1% cpu28 0.1% cpu29 0.2% cpu30 0.1% cpu31 0.0% 
cpu 15 clock: 3796 MHz before, 3796 MHz after
