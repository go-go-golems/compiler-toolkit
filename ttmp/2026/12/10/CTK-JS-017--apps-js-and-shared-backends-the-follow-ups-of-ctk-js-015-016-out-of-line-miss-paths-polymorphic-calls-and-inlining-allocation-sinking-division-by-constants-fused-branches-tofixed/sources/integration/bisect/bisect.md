
acorn-parse, median wall ms (~ noisy)

| commit | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| 80a7cd2 main before | – | – | – | – | – |
| 025ff15 + #65 | 449 | 7776 | 2036 | 11772 | 3985 |
| d69e457 + #62 (B) | 438 | 8342 | 2071 | 12700 | 4291 |
| 9931fdd + #64 (A) | 451 | 8430 | 2032 | 12690~ | 3797 |
| 874cfa6 + #66 (C) = main | – | – | – | – | – |

splay, median wall ms (~ noisy)

| commit | node | ours | ours-pgo | ours-wasm | ours-pgo-wasm |
|---|---:|---:|---:|---:|---:|
| 80a7cd2 main before | – | – | – | – | – |
| 025ff15 + #65 | 567 | 1013 | 983 | 1194 | 1302 |
| d69e457 + #62 (B) | 536 | 956 | 955~ | 1203 | 1250 |
| 9931fdd + #64 (A) | 549~ | 1061 | 1002~ | 1203~ | 1259 |
| 874cfa6 + #66 (C) = main | – | – | – | – | – |
