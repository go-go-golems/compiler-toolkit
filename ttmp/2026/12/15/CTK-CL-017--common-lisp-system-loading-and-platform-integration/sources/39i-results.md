# SQLite foreign calls on uu

Gate request `cl17-foreign` measured `26a098d+`. The raw file contains 228 packets.
Read the [method and scope](39i-method.md), [raw JSONL](cl17-foreign.jsonl) and [host state](cl17-foreign.state.txt) for reproduction.
Each cell gives the median [minimum–maximum] of one complete three-position rotation, unless marked otherwise.
Elapsed time includes one pipe exchange per request. CPU time in the execution table covers work inside the worker.
SQLite comes from the 3.54.1 amalgamation, built with `-O2` and the same in-memory C connection policy in each process.

## Process and source loading

| Engine | Host runtime | Build shared object, start and bind (s) | Load Lisp (ms) | Load CPU (ms) | Peak RSS (MiB) |
|---|---|---|---|---|---|
| vm | v24.18.0 | 28.61 [28.29–28.95] | 102.52 [98.63–133.92] | 99.82 [95.65–131.11] | 367.61 [367.61–367.83] |
| native | v24.18.0 | 28.24 [28.17–28.32] | 1,559.36 [1,541.99–1,572.27] | 1,404.48 [1,387.38–1,415.63] | 367.81 [367.57–367.86] |
| sbcl | 2.1.11.debian | 27.53 [27.46–27.54] | 10.15 [10.11–10.18] | 9.12 [9.08–9.15] | 84.00 [83.75–84.00] |

The first phase includes a fresh C compilation. Worker peak RSS includes both scenarios and all calibration batches.
Host runtime versions identify Node for the two CTK modes and SBCL for the independent reference.

## Short workload

| Engine | First (µs) | Second (µs) | Steady wall (µs/op) | Steady CPU (µs/op) | Callbacks/s | Wall / SBCL |
|---|---|---|---|---|---|---|
| vm | 5,092.63 [4,755.42–7,498.49] | 1,191.23 [1,110.61–1,193.17] | 225.39 [219.65–243.12] | 223.68 [218.38–241.57] | 4,436.72 [4,113.12–4,552.60] | 7.31× |
| native | 8,335.45 [5,228.49–16,786.10] | 1,388.87 [1,291.19–1,776.42] | 324.24 [300.63–347.18] | 321.71 [297.89–344.28] | 3,084.14 [2,880.37–3,326.40] | 10.51× |
| sbcl | 2,066.35 [1,970.38–2,121.95] | 91.36 [89.94–91.58] | 30.85 [29.48–31.64] | 30.71 [29.41–31.50] | 32,412.53 [31,602.52–33,925.88] | 1.00× |

Steady batches in rotation order, followed by medians per operation. The final column gives collections per batch.

| Engine | Batch counts | Batch wall (ms) | Lisp allocations | SBCL bytes consed | VM instructions | Native invocations | Collections |
|---|---|---|---|---|---|---|---|
| vm | 512, 512, 512 | 115.40 [112.46–124.48] | 8.01 | — | 154.11 | 0.00 | 2, 2, 2 |
| native | 256, 256, 256 | 83.01 [76.96–88.88] | 8.03 | — | 0.00 | 33.03 | 1, 1, 1 |
| sbcl | 4096, 4096, 4096 | 126.37 [120.73–129.61] | — | 9,889.35 | — | — | — |

## Transaction workload

| Engine | First (µs) | Second (µs) | Steady wall (µs/op) | Steady CPU (µs/op) | Callbacks/s | Wall / SBCL |
|---|---|---|---|---|---|---|
| vm | 55,670.02 [55,311.64–70,983.50] | 46,321.86 [43,278.01–46,481.82] | 41,966.53 [40,417.68–44,672.51] | 41,755.50 [40,223.75–44,459.75] | 6,147.76 [5,775.36–6,383.35] | 6.97× |
| native | 96,954.91 [93,061.93–98,127.16] | 74,937.42 [71,850.42–77,226.30] | 65,529.33 [65,238.38–86,960.66] | 65,143.50 [64,921.50–71,232.75] | 3,937.17 [2,966.86–3,954.73] | 10.88× |
| sbcl | 6,426.83 [5,159.11–6,754.67] | 5,120.93 [5,029.29–6,385.09] | 6,025.30 [5,442.06–6,319.56] | 6,007.12 [5,433.62–6,292.31] | 42,819.47 [40,825.60–47,408.52] | 1.00× |

Steady batches in rotation order, followed by medians per operation. The final column gives collections per batch.

| Engine | Batch counts | Batch wall (ms) | Lisp allocations | SBCL bytes consed | VM instructions | Native invocations | Collections |
|---|---|---|---|---|---|---|---|
| vm | 4, 4, 4 | 167.87 [161.67–178.69] | 2,317.75 | — | 37,618.75 | 0.00 | 3, 3, 3 |
| native | 2, 4, 2 | 131.06 [130.48–347.84] | 2,319.50 | — | 0.00 | 8,237.00 | 2, 3, 2 |
| sbcl | 32, 32, 16 | 174.15 [101.11–192.81] | — | 3,689,497.50 | — | — | — |

## Verification

All nine workers matched the expected answer at every batch size. The short operation opens, queries and closes once, checking the SQLite version and the value 42.
The transaction operation commits 256 IDs, aborts a second statement batch after one nested query, rolls back and scans the surviving rows.
It delivers 258 rows including the sentinel and nested aggregate, one NULL and one empty label. The other 254 labels occupy 1,016 characters and 2,286 UTF-8 bytes. The surviving IDs sum to 32,640.
The audit sampled open handles, active calls and retained visitors at four points. It recorded `[1,0,0]` after open, `[1,1,1]` in the short callback or `[1,2,2]` in the nested callback, `[1,0,0]` after execution and `[0,0,0]` after close.
CTK reads the host counters and excludes the observer itself. SBCL dynamically binds one visitor per synchronous call and checks that it becomes unbound on return.
The timing uses ordinary allocation and collection. The separate `38-sqlite.mjs` stress test forces collection inside nested callbacks.

## Host record

```text
before: load 16.68 17.39 16.88; cpu 15 at 3795 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,4,5,6,7,8,9,10,11,16,17,18,19,20,21,22,23,24,25,26,27); 2026-12-16T00:34:19-05:00
after: load 16.31 16.84 16.78; 2026-12-16T00:38:47-05:00; 268 s; exit 0
other CPUs of CPU 15's group during the run: cpu12 1.0% cpu13 0.9% cpu14 1.8% cpu28 1.8% cpu29 1.0% cpu30 1.1% cpu31 0.6%
cpu 15 clock: 3795 MHz before, 3794 MHz after
```
