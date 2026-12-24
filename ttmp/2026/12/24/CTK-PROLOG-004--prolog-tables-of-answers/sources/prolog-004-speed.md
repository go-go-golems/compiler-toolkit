ms for all paths, the best of 7 runs. Twice as many edges as nodes. Each run begins with empty tables and relations. Datalog: the time in the generated code, which has the edges already.

| The recursive rule | nodes | paths | Datalog, WebAssembly | Prolog: `path(_, _)`, WebAssembly | machine code | `node(X), path(X, _)`, WebAssembly | machine code | the same with `:- table edge/2` | tables | waiting goals | rows handed over |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `path(X, Y), edge(Y, Z)` | 400 | 105376 | 20.6 | 31.2 | 24.4 | 26.3 | 24.0 | 25.5 | 400 | 400 | 105376 |
| `edge(X, Y), path(Y, Z)` | 400 | 105376 | 15.4 | 26.3 | 21.2 | 14.2 | 10.1 | 14.6 | 400 | 531 | 171513 |
| `path(X, Y), edge(Y, Z)` | 1000 | 671577 | 62.9 | 485 | 281 | 360 | 226 | 149 | 1000 | 1000 | 671577 |
| `edge(X, Y), path(Y, Z)` | 1000 | 671577 | 53.4 | 215 | 177 | 92.8 | 66.7 | 99.4 | 1000 | 1344 | 1122240 |
| `path(X, Y), path(Y, Z)` | 200 | 23417 | 23.8 | 233 | 176 | 130 | 96.1 | 142 | 200 | 14361 | 2317499 |

µs for one round. Machine code: the best of 12. WebAssembly: four processes for each version, and their medians.

| Engine | Program | before | now | now / before |
|---|---:|---:|---:|---:|
| native | nrev | 1.69 | 1.69 | 1.001 |
| native | tak | 587 | 597 | 1.016 |
| native | qsort | 3.28 | 3.33 | 1.014 |
| native | queens | 376 | 381 | 1.014 |
| native | deriv | 0.636 | 0.654 | 1.029 |
| native | zebra | 533 | 517 | 0.970 |
| native | primes | 5.87 | 5.85 | 0.996 |
| wasm | nrev | 2.06 | 2.05 | 0.999 |
| wasm | tak | 887 | 893 | 1.007 |
| wasm | qsort | 4.19 | 4.17 | 0.995 |
| wasm | queens | 546 | 548 | 1.003 |
| wasm | deriv | 0.886 | 0.889 | 1.004 |
| wasm | zebra | 582 | 586 | 1.008 |
| wasm | primes | 9.23 | 9.21 | 0.997 |
