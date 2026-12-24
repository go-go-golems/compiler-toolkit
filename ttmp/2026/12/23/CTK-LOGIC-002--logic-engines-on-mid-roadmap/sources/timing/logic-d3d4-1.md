commit 03a1895
== datalog-again
before: load 0.08 0.02 0.01; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:39-05:00
== 03-start-again.ts
one more edge, 100 nodes, 200 edges, apart(X,Y) :- node(X), node(Y), not path(X,Y)
  apart: 3226 rows, 718 changed by 30 batches; 11 groups started again; matches of one batch 81
  database: first 78, one batch 0.09 | Wasm: first 2.45, one batch 0.00 in generated code, 0.02 with everything, slowest 2.78
  at the end 40475 rows of earlier versions, room for 131072; 0 new instances
one more edge, 200 nodes, 400 edges, apart(X,Y) :- node(X), node(Y), not path(X,Y)
  apart: 12071 rows, 4512 changed by 30 batches; 16 groups started again; matches of one batch 13309
  database: first 233, one batch 69 | Wasm: first 4.56, one batch 0.43 in generated code, 1.27 with everything, slowest 4.87
  at the end 25163 rows of earlier versions, room for 131072; 0 new instances
one more closed node, 20,000 nodes, 60,000 edges, reach(Y) :- reach(X), edge(X,Y), not closed(Y)
  reach: 18787 rows, 37 changed by 30 batches; 30 groups started again; matches of one batch 56441
  database: first 261, one batch 104 | Wasm: first 6.00, one batch 2.68 in generated code, 2.82 with everything, slowest 18
  at the end 37577 rows of earlier versions, room for 131072; 0 new instances
after: load 0.53 0.12 0.04; 2026-12-24T06:10:46-05:00; 7 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.5% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3795 MHz after
== datalog-best
before: load 0.53 0.12 0.04; cpu 15 at 3795 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:47-05:00
== 04-best-values.ts
from one node, 400 nodes, 4000 edges: 400 rows, 10063 matches in 11 rounds, same: true
  first: database 49, Wasm 3.35; 602 dead rows
  30 edges, one by one: database 0.02 (slowest 1.37), Wasm 0.00 (slowest 0.00); matches 1 (most 103), better rows 0 (most 11)
from one node, 20000 nodes, 100000 edges: 19869 rows, 262995 matches in 20 rounds, same: true
  first: database 1341, Wasm 20; 32548 dead rows
  30 edges, one by one: database 0.03 (slowest 17), Wasm 0.00 (slowest 0.01); matches 1 (most 38), better rows 0 (most 8)
all pairs, 200 nodes, 2000 edges: 40000 rows, 971567 matches in 12 rounds, same: true
  first: database 2677, Wasm 21; 56743 dead rows
  30 edges, one by one: database 0.81 (slowest 66), Wasm 0.06 (slowest 1.01); matches 395 (most 17983), better rows 13 (most 1592)
all pairs, 400 nodes, 4000 edges: 160000 rows, 4145485 matches in 14 rounds, same: true
  first: database 13131, Wasm 82; 254820 dead rows
  30 edges, one by one: database 2.51 (slowest 69), Wasm 0.12 (slowest 1.58); matches 527 (most 20844), better rows 18 (most 1983)
all pairs, two recursive goals, 100 nodes, 1000 edges: 10000 rows, 1898669 matches in 5 rounds, same: true
  first: database 1617, Wasm 30; 7464 dead rows
  30 edges, one by one: database 0.04 (slowest 136), Wasm 0.00 (slowest 2.67); matches 1 (most 180046), better rows 0 (most 923)
after: load 1.57 0.40 0.13; 2026-12-24T06:11:14-05:00; 27 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.1% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.2% cpu30 0.5% cpu31 0.0% 
cpu 15 clock: 3795 MHz before, 3796 MHz after
== datalog-dead
before: load 0.53 0.12 0.04; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:49-05:00
== 05-dead-rows.ts
dead rows stay until the relation is full
 batches  dead rows   improve all     one edge         scan   (medians, microseconds in generated code)
       0          0             -          6.5          5.3
       1       1022         177.9          6.3          4.3
       3       3108          62.0          4.5          5.8
      10      10556          54.2          6.5         11.5
      30      32256          54.3          3.8         27.3
     100     109676          34.4          4.3         82.9
     300     335076          34.4          7.6        241.5
    1000    1138676          35.1         10.9        795.6
more than 65536 dead rows, and more than the valid ones, are left behind
 batches  dead rows   improve all     one edge         scan   (medians, microseconds in generated code)
       0          0             -          6.1          3.2
       1       1022          84.4          6.0          4.0
       3       3108          37.6          2.9          5.6
      10      10556          33.1          6.1         11.3
      30      32256          33.1          5.3         27.1
     100      43134          33.0          3.2         30.4
     300       3381          34.1          6.2         32.1
    1000       8036          34.7          6.1         11.2
  17 new instances; a batch with one takes 30.4 ms with everything; at most 66584 dead rows
after: load 1.81 0.63 0.22; 2026-12-24T06:11:54-05:00; 65 s; exit 0
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.1% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3794 MHz after
== datalog-endless
before: load 1.68 0.44 0.15; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:11:18-05:00
== 06-endless.ts
a circle that improves
  two nodes                                 database    3.25  the min improves without end, each time around dist(b) -> dist(a) -> dist(b)
  two nodes                                 Wasm         121  the min improves without end, each time around dist(b) -> dist(a) -> dist(b)
  one of 400 nodes, 4,000 edges, from one   database      75  the min improves without end, each time around dist(n5) -> dist(n6) -> dist(n7) -> dist(n5)
  one of 400 nodes, 4,000 edges, from one   Wasm          97  the min improves without end, each time around dist(n7) -> dist(n5) -> dist(n6) -> dist(n7)
  the same, all pairs                       Wasm         239  the min improves without end, each time around dist(n82,n5) -> dist(n82,n6) -> dist(n82,n7) -> dist(n82,n5)
  100 nodes, 1,000 edges, all pairs         database    2457  the min improves without end, each time around dist(n7,n7) -> dist(n7,n5) -> dist(n7,n6) -> dist(n7,n7)
  100 nodes, 1,000 edges, all pairs         Wasm         116  the min improves without end, each time around dist(n39,n6) -> dist(n39,n7) -> dist(n39,n5) -> dist(n39,n6)
  a circle of 1,000 nodes, 1 less each time database      48  the min improves without end, each time around dist(n49) -> dist(n50) -> dist(n51) -> dist(n52) -> dist(n53) -> dist(n54) -> dist(n55) -> … 993 more - …
  a circle of 1,000 nodes, 1 less each time Wasm          85  the min improves without end, each time around dist(n25) -> dist(n26) -> dist(n27) -> dist(n28) -> dist(n29) -> dist(n30) -> dist(n31) -> … 993 more - …
  two recursive goals                       database      14  the min improves without end, each time around dist(b,b) -> dist(b,b)
  two recursive goals                       Wasm          57  the min improves without end, each time around dist(b,a) -> dist(b,a)
no circle, but many rounds
  a line of 1000 edges, each -1             database      44  ends, 1001 rows, 1001 rounds
  a line of 1000 edges, each -1             Wasm          70  ends, 1001 rows, 10 ms in generated code
  a line of 20000 edges, each -1            database     354  ends, 20001 rows, 20001 rounds
  a line of 20000 edges, each -1            Wasm         237  ends, 20001 rows, 115 ms in generated code
a relation without a value in the middle of the circle: it is found once, so the value starts anew
  no error                                  database    4.12  ends, 1 rows, 3 rounds
  no error                                  Wasm          60  ends, 1 rows, 0.10 ms in generated code
after: load 1.87 0.50 0.17; 2026-12-24T06:11:22-05:00; 4 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3797 MHz before, 3792 MHz after
== datalog-first
before: load 0.08 0.02 0.01; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:39-05:00
path, two recursive goals, 200 nodes   indexed  median 1469 ms (1545 1481 1490 1462 1464 1485 1453 1469 1453), 2859431 rows visited
path, two recursive goals, 200 nodes   delta    median 1536 ms (1583 1558 1542 1536 1525 1543 1524 1526 1529), 4032869 rows visited
same generation, 400 nodes             indexed  median 772 ms (784 756 777 852 757 824 772 759 762), 639023 rows visited
same generation, 400 nodes             delta    median 799 ms (869 779 837 788 778 799 773 861 800), 734741 rows visited
path, linear, 400 nodes                indexed  median 548 ms (553 604 526 548 531 569 612 538 540), 316861 rows visited
path, linear, 400 nodes                delta    median 545 ms (558 535 557 603 546 534 529 532 545), 316861 rows visited
after: load 2.04 0.58 0.20; 2026-12-24T06:11:31-05:00; 52 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% cpu25 0.1% cpu26 0.3% cpu27 0.2% cpu8 0.0% cpu9 0.0% 
cpu 11 clock: 3796 MHz before, 3791 MHz after
== datalog-thirty
before: load 0.08 0.02 0.01; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:39-05:00
30 insertions, 45 runs: median 4.19, from 3.90 to 13.45 ms; of it in generated code median 3.94, from 3.67 to 5.16 ms; 43 of 45 below 10 ms
after: load 0.40 0.08 0.03; 2026-12-24T06:10:44-05:00; 5 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.4% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3797 MHz before, 3793 MHz after
== datalog-variants
before: load 1.96 0.54 0.19; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:11:26-05:00
== 13-variants.ts
all pairs, 400 nodes, 4,000 edges
  as designed            87 ms (85 to 89)    254820 dead rows, 64 MB
  without origins        84 ms (83 to 87)    254820 dead rows, 60 MB
  always a new row       90 ms (88 to 91)    423870 dead rows, 64 MB
two recursive goals, 150 nodes, 1,500 edges
  as designed           105 ms (103 to 106)     17434 dead rows, 64 MB
  without origins       110 ms (109 to 112)     17434 dead rows, 60 MB
  always a new row      182 ms (179 to 183)     68805 dead rows, 64 MB
after: load 2.04 0.61 0.21; 2026-12-24T06:11:35-05:00; 9 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.1% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3797 MHz before, 3796 MHz after

before: load 0.08 0.02 0.01; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:39-05:00
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.5% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3795 MHz after
before: load 0.53 0.12 0.04; cpu 15 at 3795 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:47-05:00
other CPUs of CPU 15's group during the run: cpu12 0.1% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.2% cpu30 0.5% cpu31 0.0% 
cpu 15 clock: 3795 MHz before, 3796 MHz after
before: load 0.53 0.12 0.04; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:49-05:00
other CPUs of CPU 7's group during the run: cpu20 0.0% cpu21 0.0% cpu22 0.0% cpu23 0.0% cpu4 0.1% cpu5 0.0% cpu6 0.0% 
cpu 7 clock: 3796 MHz before, 3794 MHz after
before: load 1.68 0.44 0.15; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:11:18-05:00
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3797 MHz before, 3792 MHz after
before: load 0.08 0.02 0.01; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:39-05:00
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% cpu25 0.1% cpu26 0.3% cpu27 0.2% cpu8 0.0% cpu9 0.0% 
cpu 11 clock: 3796 MHz before, 3791 MHz after
before: load 0.08 0.02 0.01; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:10:39-05:00
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.4% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3797 MHz before, 3793 MHz after
before: load 1.96 0.54 0.19; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-24T06:11:26-05:00
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.1% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3797 MHz before, 3796 MHz after
