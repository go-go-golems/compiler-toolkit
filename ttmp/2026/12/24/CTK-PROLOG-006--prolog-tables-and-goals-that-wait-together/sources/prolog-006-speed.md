ms for all paths, the best of 7 runs. Twice as many edges as nodes. Each run begins with empty tables and relations. Datalog: the time in the generated code, which has the edges already.

| The recursive rule | nodes | paths | Datalog, WebAssembly | Prolog: `path(_, _)`, WebAssembly | machine code | `node(X), path(X, _)`, WebAssembly | machine code | the same with `:- table edge/2` | tables | waiting goals | rows handed over |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `path(X, Y), edge(Y, Z)` | 400 | 105376 | 28.9 | 31.0 | 24.3 | 26.5 | 20.8 | 24.8 | 400 | 400 | 105376 |
| `edge(X, Y), path(Y, Z)` | 400 | 105376 | 12.4 | 26.7 | 22.6 | 15.0 | 11.7 | 14.7 | 400 | 531 | 171513 |
| `path(X, Y), edge(Y, Z)` | 1000 | 671577 | 54.1 | 332 | 274 | 416 | 231 | 163 | 1000 | 1000 | 671577 |
| `edge(X, Y), path(Y, Z)` | 1000 | 671577 | 53.5 | 222 | 187 | 95.6 | 68.6 | 93.9 | 1000 | 1344 | 1122240 |
| `path(X, Y), path(Y, Z)` | 200 | 23417 | 24.1 | 239 | 182 | 128 | 89.8 | 138 | 200 | 14361 | 2317499 |

µs for one round. Machine code: the best of 12. WebAssembly: four processes for each version, and their medians.

| Engine | Program | before | now | now / before |
|---|---:|---:|---:|---:|
| native | nrev | 1.68 | 1.69 | 1.004 |
| native | tak | 588 | 601 | 1.022 |
| native | qsort | 3.30 | 3.34 | 1.012 |
| native | queens | 390 | 391 | 1.003 |
| native | deriv | 0.653 | 0.672 | 1.029 |
| native | zebra | 533 | 516 | 0.969 |
| native | primes | 5.88 | 5.86 | 0.997 |
| wasm | nrev | 2.06 | 2.06 | 0.999 |
| wasm | tak | 888 | 890 | 1.002 |
| wasm | qsort | 4.20 | 4.19 | 0.998 |
| wasm | queens | 546 | 546 | 0.999 |
| wasm | deriv | 0.886 | 0.886 | 0.999 |
| wasm | zebra | 580 | 587 | 1.012 |
| wasm | primes | 9.44 | 9.30 | 0.984 |
