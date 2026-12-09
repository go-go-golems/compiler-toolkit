# Job database analysis: server 0cfb9f

1178 jobs that ran, from 2026-12-08 01:00 to 2026-12-08 21:22 UTC.

## 1. The timed runs of 2026-12-08 (CTK-036 §6.3, §6.4, §7)

| job | request | started | ended | min | other jobs' core-min | gate core-min | used % |
|---|---|---|---|---|---|---|---|
| j1245 | r1244 | 15:19:20 | 15:20:34 | 1.2 | 12.3 | 14.7 | 83.3 |
| j1380 | r1379 | 19:05:12 | 19:25:12 | 20.0 | 64.5 | 240.1 | 26.9 |
| j1420 | r1379 | 19:25:12 | 20:01:42 | 36.5 | 14.9 | 438.1 | 3.4 |
| j1455 | r1454 | 20:18:12 | 20:38:12 | 20.0 | 0.0 | 240.0 | 0.0 |
| j1456 | r1454 | 20:38:12 | 21:14:58 | 36.8 | 0.0 | 441.3 | 0.0 |

Gate core-minutes not given to any job while the four long timed jobs ran: **1280**.

- r1379: submitted 19:05:12, ended 20:01:42, 56.5 min, done, verdict fail
- r1381: submitted 19:05:16, ended 19:35:26, 30.2 min, cancelled, verdict None
- r1454: submitted 20:18:12, ended 21:14:58, 56.8 min, done, verdict fail
- from the first submission to both numbers: 129.8 min

## 2. Jobs that waited for a timed run (the memory-heavy rule, CTK-036 F8)

| job | family | request | waited min | ran min | why |
|---|---|---|---|---|---|
| j1413 | corpus/torture | r1407 | 39.7 | 1.9 | memory-heavy: it waits while j1420 times on uu |
| j1385 | test/packages/backend | r1383 | 1.9 | 0.1 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1384 | test/packages/mid | r1383 | 1.7 | 0.2 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1398 | typecheck/tools/bench | r1383 | 1.7 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1397 | typecheck/apps/workbench | r1383 | 1.6 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1396 | typecheck/packages/workbench | r1383 | 1.6 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1395 | typecheck/apps/gb | r1383 | 1.6 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1394 | typecheck/apps/typed | r1383 | 1.6 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1393 | typecheck/apps/tensor | r1383 | 1.5 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1392 | typecheck/apps/query | r1383 | 1.5 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1389 | test/tools/gate | r1383 | 1.5 | 0.8 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1390 | typecheck/packages/toolkit | r1383 | 1.5 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |
| j1391 | typecheck/packages/rv32 | r1383 | 1.5 | 0.0 | uu keeps to 12 cores of other work beside the timed j1380 (1 |

13 jobs, 59 queue-minutes, for 3 minutes of running.

- r1407 (corpus/torture last): its other jobs had ended at 19:31:41; it ended at 20:03:39: the rule delayed its verdict 32.0 min

## 3. While jobs waited for uu, how many of its cores were given out?

| cores given | a timed run held uu | minutes |
|---|---|---|
| 1 | yes | 30 |
| 3 | yes | 6 |
| 7 |  | 1 |
| 8 |  | 13 |
| 9 |  | 33 |
| 9 | yes | 1 |
| 10 |  | 257 |
| 10 | yes | 2 |
| 11 |  | 3 |
| 11 | yes | 2 |
| 12 |  | 25 |
| 12 | yes | 2 |

375 minutes had jobs queued for uu; in them, 1066 core-minutes were not given to any job (23.7 % of uu's gate cores). The smallest waiting job needed: 1 cores in 214 minutes, 2 cores in 123 minutes, 4 cores in 38 minutes.

| host | jobs | queue min | run min | given core-min |
|---|---|---|---|---|
| uu | 968 | 9138 | 1687 | 3683 |
| bling | 210 | 450 | 251 | 609 |

## 4. Inside a job: how much of its run its items account for (a proxy for the cores it used)

`items/own` is the sum of the job's item times (`items.ms`) over its own run time (`own_ms`): about 1 means one item at a time all along; about `given` means its cores were kept busy. Only families whose runners time their items; item times are the runner's, not CPU.

| family | host | given | jobs | run min | items/own (mean) |
|---|---|---|---|---|---|
| realworld/zstd | uu | 2 | 21 | 209 | 0.1 |
| test/apps/c | uu | 4 | 32 | 144 | 1.0 |
| realworld/micropython | uu | 2 | 22 | 104 | 13.6 |
| realworld-rt/xz | uu | 2 | 16 | 101 | 0.5 |
| realworld/xz | uu | 2 | 22 | 96 | 0.5 |
| bench | bling | 2 | 48 | 96 | 0.8 |
| realworld-rt/zstd | uu | 2 | 10 | 86 | 0.1 |
| bench | uu | 2 | 43 | 79 | 0.8 |
| bench/timed | uu | 1 | 3 | 75 | 1.0 |
| realworld-rt/micropython | uu | 2 | 16 | 71 | 17.4 |
| realworld/sqlite | uu | 2 | 20 | 67 | 0.0 |
| corpus/torture | uu | 4 | 29 | 63 | 2.1 |
| test/apps/wasm | bling | 4 | 40 | 56 | 1.0 |
| libc-test | uu | 1 | 22 | 55 | 0.4 |
| test/apps/workbench | uu | 2 | 20 | 55 | 1.0 |
| spec/native | bling | 2 | 43 | 54 | 1.0 |
| spec/native | uu | 2 | 37 | 45 | 1.0 |
| test/apps/wasm | uu | 4 | 36 | 41 | 1.0 |
| gb/image-check | uu | 1 | 16 | 32 | 1.0 |
| corpus/c-testsuite | uu | 2 | 28 | 30 | 1.1 |

## 5. Preparing a job: its run minus its own work (tree, node_modules, the enforcement copy)

| family | host | jobs | prep min | run min | prep % | mean prep s |
|---|---|---|---|---|---|---|
| realworld/micropython | uu | 24 | 1.1 | 106.9 | 1.1 | 2.8 |
| realworld-rt/micropython | uu | 17 | 0.5 | 71.5 | 0.7 | 1.7 |
| spec/native | uu | 41 | 0.3 | 45.0 | 0.6 | 0.4 |
| spec/native | bling | 48 | 0.2 | 53.7 | 0.4 | 0.3 |
| test/apps/c | uu | 42 | 0.2 | 154.6 | 0.1 | 0.3 |
| test/apps/wasm | uu | 39 | 0.2 | 41.9 | 0.5 | 0.3 |
| bench | uu | 44 | 0.2 | 79.5 | 0.3 | 0.3 |
| corpus/torture | uu | 30 | 0.2 | 62.5 | 0.3 | 0.4 |
| bench | bling | 50 | 0.2 | 96.3 | 0.2 | 0.2 |
| test/packages/mid | uu | 36 | 0.2 | 5.0 | 3.6 | 0.3 |
| test/packages/backend | uu | 34 | 0.2 | 1.7 | 10.1 | 0.3 |
| spec/native-checked | uu | 23 | 0.2 | 24.7 | 0.6 | 0.4 |

In all: 7.0 of 1909.0 job-minutes (0.4 %) were preparation.

## 6. The scheduler's estimates against the runs (CTK-036 F4, for every family)

| family | host | jobs | est s | run s | run/est mean | min | max |
|---|---|---|---|---|---|---|---|
| bench/timed | uu | 5 | 360.0 | 1374.2 | 3.8 | 0.2 | 6.1 |
| realworld/xz | uu | 25 | 550.5 | 252.4 | 0.4 | 0.0 | 0.6 |
| realworld/sqlite | uu | 23 | 58.0 | 179.7 | 3.1 | 0.3 | 4.0 |
| realworld/zstd | uu | 26 | 393.4 | 524.8 | 1.4 | 0.1 | 2.0 |
| realworld-rt/zstd | uu | 10 | 306.7 | 514.9 | 1.9 | 1.0 | 4.4 |
| realworld-rt/xz | uu | 17 | 500.1 | 378.4 | 0.6 | 0.2 | 1.1 |
| test/apps/workbench | uu | 23 | 360.0 | 144.6 | 0.4 | 0.0 | 0.6 |
| realworld-rt/sqlite | uu | 9 | 50.4 | 196.0 | 4.3 | 3.5 | 7.2 |
| realworld/micropython | uu | 25 | 397.0 | 269.9 | 0.7 | 0.1 | 0.8 |
| spec/native | bling | 48 | 33.6 | 67.2 | 1.9 | 0.0 | 2.2 |
| test/apps/c | uu | 42 | 180.0 | 220.8 | 1.2 | 0.0 | 1.6 |
| spec/native | uu | 41 | 33.2 | 65.9 | 1.9 | 0.1 | 3.1 |
| bench | bling | 50 | 89.3 | 115.5 | 1.3 | 0.1 | 1.6 |
| realworld-rt/micropython | uu | 18 | 364.6 | 257.1 | 0.7 | 0.0 | 1.1 |
| spec/native-checked | bling | 25 | 32.5 | 70.3 | 2.0 | 0.3 | 2.3 |

## 7. Requests: when the last job ended, had it been waiting or running?

| event | requests | mean took min | its last job's mean wait | its last job's mean run |
|---|---|---|---|---|
| test | 28 | 3.1 | 0.7 | 2.3 |
| checkpoint | 16 | 22.3 | 19.4 | 3.7 |
| pr | 19 | 9.7 | 8.0 | 1.7 |
