commit 25dbaba
== datalog-first
before: load 0.21 0.14 0.10; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,4,5,6,7,16,17,18,19,20,21,22,23); 2026-12-24T01:51:26-05:00
path, two recursive goals, 200 nodes   indexed  median 1376 ms (1425 1397 1403 1372 1376 1400 1367 1374 1375), 2859431 rows visited
path, two recursive goals, 200 nodes   delta    median 1443 ms (1504 1468 1440 1433 1444 1443 1443 1438 1448), 4032869 rows visited
same generation, 400 nodes             indexed  median 665 ms (660 653 672 721 659 656 665 672 676), 639023 rows visited
same generation, 400 nodes             delta    median 679 ms (788 677 694 674 677 743 673 743 679), 734741 rows visited
path, linear, 400 nodes                indexed  median 460 ms (477 468 480 460 458 464 453 443 455), 316861 rows visited
path, linear, 400 nodes                delta    median 461 ms (461 513 443 439 507 438 474 521 454), 316861 rows visited
after: load 1.22 0.41 0.19; 2026-12-24T01:52:12-05:00; 46 s; exit 0
other CPUs of CPU 11's group during the run: cpu10 0.1% cpu24 0.0% cpu25 0.0% cpu26 0.0% cpu27 0.0% cpu8 0.0% cpu9 0.1% 
cpu 11 clock: 3796 MHz before, 3795 MHz after
== datalog-thirty
before: load 0.21 0.14 0.10; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,4,5,6,7,16,17,18,19,20,21,22,23); 2026-12-24T01:51:26-05:00
30 insertions, 45 runs: median 3.95, from 3.73 to 11.56 ms; of it in generated code median 3.69, from 3.51 to 4.65 ms; 44 of 45 below 10 ms
after: load 0.44 0.19 0.12; 2026-12-24T01:51:30-05:00; 5 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 0.0% cpu13 0.0% cpu14 0.0% cpu28 0.0% cpu29 0.0% cpu30 0.0% cpu31 0.0% 
cpu 15 clock: 3796 MHz before, 3794 MHz after
