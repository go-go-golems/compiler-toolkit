# Cores given against CPU used

Since 2026-12-08 22:00 UTC: 47 jobs ended, 46 with CPU samples (a job shorter than about a second has none).

## By host

| host | jobs | run min | slot-min given | thread-min given | CPU-min used | used / given threads |
|---|---|---|---|---|---|---|
| uu | 43 | 101.10 | 206.90 | 413.70 | 138.60 | 34 % |
| bling | 3 | 0.20 | 0.40 | 0.40 | 0.20 | 58 % |

## By family (sampled jobs)

| family | host | jobs | slots | threads | run min | threads used (mean) | use | peak MiB | peak procs |
|---|---|---|---|---|---|---|---|---|---|
| realworld-rt/xz | uu | 2 | 2 | 4 | 14.30 | 1.31 | 33 % | 2429 | 6 |
| realworld-rt/zstd | uu | 1 | 2 | 4 | 11.90 | 1.33 | 33 % | 3273 | 5 |
| realworld/zstd | uu | 1 | 2 | 4 | 11.10 | 1.31 | 33 % | 3226 | 6 |
| realworld-rt/micropython | uu | 2 | 2 | 4 | 10.20 | 1.28 | 32 % | 3341 | 5 |
| realworld/micropython | uu | 2 | 2 | 4 | 9.60 | 1.27 | 32 % | 3154 | 5 |
| corpus/torture | uu | 2 | 4 | 8 | 4.60 | 1.75 | 22 % | 1706 | 11 |
| realworld/xz | uu | 2 | 2 | 4 | 7.90 | 1.47 | 37 % | 2693 | 6 |
| realworld-rt/sqlite | uu | 1 | 2 | 4 | 3.70 | 1.26 | 32 % | 3264 | 5 |
| realworld/sqlite | uu | 1 | 2 | 4 | 3.50 | 1.23 | 31 % | 3171 | 5 |
| test/apps/workbench | uu | 1 | 2 | 4 | 2.60 | 1.71 | 43 % | 1757 | 9 |
| corpus/c-testsuite | uu | 2 | 2 | 4 | 2.10 | 1.40 | 35 % | 719 | 7 |
| gb/image-check | uu | 2 | 1 | 2 | 4.00 | 1.18 | 59 % | 2871 | 9 |
| realworld-rt/lua | uu | 2 | 2 | 4 | 1.80 | 1.53 | 38 % | 2410 | 5 |
| realworld/lua | uu | 2 | 2 | 4 | 1.60 | 1.53 | 38 % | 2460 | 5 |
| realworld-rt/cjson | uu | 1 | 2 | 4 | 1.50 | 1.43 | 36 % | 2429 | 6 |
| realworld-rt/quickjs | uu | 1 | 2 | 4 | 1.30 | 1.38 | 35 % | 2547 | 5 |
| realworld/cjson | uu | 1 | 2 | 4 | 1.30 | 1.41 | 35 % | 1062 | 5 |
| realworld/quickjs | uu | 1 | 2 | 4 | 1.20 | 1.36 | 34 % | 2804 | 5 |
| realworld-rt/doom | uu | 1 | 2 | 4 | 0.80 | 1.70 | 43 % | 1548 | 5 |
| realworld-rt/zlib | uu | 1 | 2 | 4 | 0.80 | 1.47 | 37 % | 1296 | 5 |
| realworld/doom | uu | 1 | 2 | 4 | 0.80 | 1.70 | 42 % | 1651 | 5 |
| test/tools/gate | uu | 1 | 2 | 4 | 0.80 | 1.89 | 47 % | 978 | 14 |
| realworld/zlib | uu | 1 | 2 | 4 | 0.80 | 1.44 | 36 % | 1225 | 5 |
| realworld-rt/embench | uu | 1 | 2 | 4 | 0.50 | 1.53 | 38 % | 650 | 5 |
| realworld/embench | uu | 1 | 2 | 4 | 0.40 | 1.48 | 37 % | 628 | 5 |
| realworld-rt/chibicc | uu | 1 | 2 | 4 | 0.40 | 1.53 | 38 % | 1072 | 5 |
| realworld/chibicc | uu | 1 | 2 | 4 | 0.40 | 1.54 | 39 % | 1408 | 5 |
| realworld-rt/coremark | uu | 1 | 2 | 4 | 0.30 | 1.52 | 38 % | 686 | 4 |
| realworld/coremark | uu | 1 | 2 | 4 | 0.30 | 1.46 | 36 % | 750 | 5 |
| spec/rt-native | uu | 1 | 2 | 4 | 0.20 | 1.48 | 37 % | 697 | 9 |
| libc-test | uu | 1 | 1 | 2 | 0.40 | 1.29 | 64 % | 874 | 5 |
| spec/native | bling | 1 | 2 | 2 | 0.10 | 1.15 | 58 % | 269 | 9 |
| spec/native | uu | 1 | 2 | 4 | 0.10 | 1.48 | 37 % | 232 | 5 |
| spec/rt-native | bling | 1 | 2 | 2 | 0.10 | 1.16 | 58 % | 231 | 8 |
| spec/native-checked | uu | 1 | 2 | 4 | 0.00 | 0.87 | 22 % | 235 | 6 |
| spec/native-checked | bling | 1 | 2 | 2 | 0.00 | 1.14 | 57 % | 230 | 3 |
| check/ticket-references | uu | 1 | 1 | 2 | 0.00 | 0.66 | 33 % | 174 | 3 |

## The hosts' gate CPUs: slots given against threads busy (/proc/stat), by 10 minutes

| UTC | host | slots given | slots | given | threads busy | threads | busy | busy outside the gate | load1 | samples |
|---|---|---|---|---|---|---|---|---|---|---|
| 22:00 | bling | 0.10 | 4 | 2 % | 0.00 | 4 | 0 % | 0.00 | 0.10 | 55 |
| 22:00 | uu | 10.00 | 12 | 83 % | 6.60 | 24 | 28 % | 0.00 | 6.50 | 55 |
| 22:10 | bling | 0.00 | 4 | 0 % | 0.00 | 4 | 0 % | 0.00 | 0.10 | 60 |
| 22:10 | uu | 9.80 | 12 | 82 % | 6.90 | 24 | 29 % | 0.00 | 7.50 | 60 |
| 22:20 | bling | 0.00 | 4 | 0 % | 0.00 | 4 | 0 % | 0.00 | 0.10 | 14 |
| 22:20 | uu | 7.40 | 12 | 62 % | 5.70 | 24 | 24 % | 0.00 | 6.50 | 14 |

## What the jobs account for of the gate CPUs' busy time

| host | gate CPUs' busy thread-min | jobs' sampled CPU-min | accounted |
|---|---|---|---|
| uu | 142.50 | 137.90 | 97 % |
| bling | 0.50 | 0.20 | 40 % |
