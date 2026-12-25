<!-- timing request r12467 on uu: 06-on-uu.sh, items `without` and `sums`; `before` is the app at 47dee53, the end of part A -->
commit 81e9e7e+
== sums
before: load 0.53 0.70 0.39; cpu 11 at 3797 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,4,5,6,7,16,17,18,19,20,21,22,23); 2026-12-24T10:49:30-05:00
                                                          |    first, one more, one less   (medians)
degree, 20000/100000      database                        |   580 ms    34 µs    48 µs
degree, 20000/100000      database, starting again        |   525 ms    71 µs  92.1 ms
degree, 20000/100000      memory, plain                   |  14.7 ms   2.3 µs        -
degree, 20000/100000      memory, repairs                 |  15.0 ms   3.3 µs   0.4 µs
degree, 20000/100000      memory, starting again          |  15.0 ms   3.5 µs  2.04 ms
total, 20000/100000       database                        |   530 ms    31 µs    37 µs
total, 20000/100000       database, starting again        |   500 ms    72 µs  88.2 ms
total, 20000/100000       memory, plain                   |  14.7 ms   2.1 µs        -
total, 20000/100000       memory, repairs                 |  15.0 ms   3.3 µs   0.4 µs
total, 20000/100000       memory, starting again          |  15.5 ms   3.5 µs  2.06 ms
all edges, 100000         database                        |   453 ms    14 µs    19 µs
all edges, 100000         database, starting again        |   432 ms    44 µs  18.5 ms
all edges, 100000         memory, plain                   |  1.30 ms   0.3 µs        -
all edges, 100000         memory, repairs                 |  1.58 ms   0.3 µs   0.3 µs
all edges, 100000         memory, starting again          |  1.58 ms   0.4 µs   435 µs
two steps, 20000/100000   database                        |   957 ms    61 µs    70 µs
two steps, 20000/100000   database, starting again        |   898 ms   120 µs   416 ms
two steps, 20000/100000   memory, plain                   |  42.2 ms   1.5 µs        -
two steps, 20000/100000   memory, repairs                 |  40.6 ms   1.7 µs   0.6 µs
two steps, 20000/100000   memory, starting again          |  40.0 ms    11 µs  9.81 ms
reachable, 1000/2000      database                        |  3074 ms  1.09 ms  39.1 ms
reachable, 1000/2000      database, starting again        |  3128 ms   203 ms  3014 ms
reachable, 1000/2000      memory, plain                   |  74.4 ms    84 µs        -
reachable, 1000/2000      memory, repairs                 |  90.4 ms    99 µs  1.21 ms
reachable, 1000/2000      memory, starting again          |  94.5 ms   112 µs  79.9 ms
only paths, 1000/2000     database                        |  2792 ms  1.03 ms  32.8 ms
only paths, 1000/2000     database, starting again        |  2719 ms   196 ms  2906 ms
only paths, 1000/2000     memory, plain                   |  64.0 ms    71 µs        -
only paths, 1000/2000     memory, repairs                 |  88.5 ms   101 µs  1.26 ms
only paths, 1000/2000     memory, starting again          |  90.8 ms   110 µs  86.7 ms
after: load 2.50 1.83 1.03; 2026-12-24T10:55:43-05:00; 374 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.1% cpu25 0.0% cpu26 0.1% cpu27 0.1% cpu8 0.0% cpu9 0.0% 
cpu 11 clock: 3797 MHz before, 3792 MHz after
== without
before: load 0.53 0.70 0.39; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,4,5,6,7,16,17,18,19,20,21,22,23); 2026-12-24T10:49:29-05:00
                                                          |    first, one more, one less   (medians)
paths, 1000/2000          database                before  |  2800 ms  1.12 ms  34.4 ms
paths, 1000/2000          database                now     |  2858 ms  1.08 ms  38.9 ms
paths, 1000/2000          database                before  |  3026 ms  1.07 ms  33.4 ms
paths, 1000/2000          database                now     |  3029 ms  1.05 ms  33.0 ms
paths, 1000/2000          memory, plain           before  |  65.5 ms    76 µs        -
paths, 1000/2000          memory, plain           now     |  62.5 ms    77 µs        -
paths, 1000/2000          memory, plain           before  |  72.0 ms    72 µs        -
paths, 1000/2000          memory, plain           now     |  70.1 ms    71 µs        -
paths, 1000/2000          memory, repairs         before  |  82.4 ms   102 µs  1.23 ms
paths, 1000/2000          memory, repairs         now     |  83.1 ms   102 µs  1.22 ms
paths, 1000/2000          memory, repairs         before  |  88.5 ms   104 µs  1.33 ms
paths, 1000/2000          memory, repairs         now     |  86.1 ms   109 µs  1.29 ms
two goals, 200/400        database                before  |  1344 ms    37 µs  26.4 ms
two goals, 200/400        database                now     |  1380 ms    36 µs  26.1 ms
two goals, 200/400        database                before  |  1371 ms    34 µs  23.5 ms
two goals, 200/400        database                now     |  1408 ms    31 µs  26.9 ms
two goals, 200/400        memory, plain           before  |  30.7 ms   0.4 µs        -
two goals, 200/400        memory, plain           now     |  30.8 ms   0.5 µs        -
two goals, 200/400        memory, plain           before  |  33.1 ms   0.4 µs        -
two goals, 200/400        memory, plain           now     |  39.8 ms   0.4 µs        -
two goals, 200/400        memory, repairs         before  |  44.9 ms   0.6 µs  1.31 ms
two goals, 200/400        memory, repairs         now     |  45.5 ms   0.7 µs  1.30 ms
two goals, 200/400        memory, repairs         before  |  46.1 ms   0.6 µs  1.25 ms
two goals, 200/400        memory, repairs         now     |  49.6 ms   0.6 µs  1.30 ms
open nodes, 20000/40000   database                before  |   149 ms    12 µs    17 µs
open nodes, 20000/40000   database                now     |   149 ms    12 µs    17 µs
open nodes, 20000/40000   database                before  |   162 ms    12 µs    16 µs
open nodes, 20000/40000   database                now     |   141 ms    12 µs    17 µs
open nodes, 20000/40000   memory, plain           before  |  10.9 ms   0.1 µs        -
open nodes, 20000/40000   memory, plain           now     |  11.1 ms   0.2 µs        -
open nodes, 20000/40000   memory, plain           before  |  10.9 ms   0.1 µs        -
open nodes, 20000/40000   memory, plain           now     |  10.9 ms   0.2 µs        -
open nodes, 20000/40000   memory, repairs         before  |  18.6 ms   0.2 µs   0.2 µs
open nodes, 20000/40000   memory, repairs         now     |  18.8 ms   0.2 µs   0.2 µs
open nodes, 20000/40000   memory, repairs         before  |  19.0 ms   0.2 µs   0.2 µs
open nodes, 20000/40000   memory, repairs         now     |  18.9 ms   0.2 µs   0.2 µs
distances, 20000/100000   database                before  |   813 ms    16 µs    24 µs
distances, 20000/100000   database                now     |   804 ms    16 µs    22 µs
distances, 20000/100000   database                before  |   854 ms    17 µs    23 µs
distances, 20000/100000   database                now     |   815 ms    17 µs    22 µs
distances, 20000/100000   memory, plain           before  |  31.9 ms   0.3 µs        -
distances, 20000/100000   memory, plain           now     |  31.5 ms   0.4 µs        -
distances, 20000/100000   memory, plain           before  |  33.8 ms   0.3 µs        -
distances, 20000/100000   memory, plain           now     |  32.8 ms   0.3 µs        -
distances, 20000/100000   memory, repairs         before  |  32.9 ms   0.5 µs   0.4 µs
distances, 20000/100000   memory, repairs         now     |  32.6 ms   0.4 µs   0.4 µs
distances, 20000/100000   memory, repairs         before  |  35.9 ms   0.4 µs   0.3 µs
distances, 20000/100000   memory, repairs         now     |  34.6 ms   0.5 µs   0.4 µs
after: load 2.35 1.45 0.72; 2026-12-24T10:51:55-05:00; 146 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.1% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3796 MHz before, 3793 MHz after
