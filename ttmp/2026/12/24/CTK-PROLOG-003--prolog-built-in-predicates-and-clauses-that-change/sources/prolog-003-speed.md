µs for one round, the best of 12. WebAssembly: in four processes, and the middle of them against the middle before.

| Engine | Program | before | now | now / before |
|---|---:|---:|---:|---:|
| native | nrev | 1.66 | 1.68 | 1.010 |
| native | tak | 544 | 587 | 1.079 |
| native | qsort | 3.23 | 3.27 | 1.013 |
| native | queens | 368 | 376 | 1.023 |
| native | deriv | 0.656 | 0.635 | 0.968 |
| native | zebra | 531 | 532 | 1.002 |
| native | primes | 5.90 | 5.87 | 0.995 |
| wasm | nrev | 2.09 2.09 2.09 2.09 | 2.05 2.06 2.06 2.06 | 0.985 |
| wasm | tak | 735 735 737 765 | 867 882 889 894 | 1.203 |
| wasm | qsort | 4.09 4.12 4.14 4.14 | 4.18 4.18 4.18 4.19 | 1.013 |
| wasm | queens | 538 539 543 549 | 545 545 545 546 | 1.008 |
| wasm | deriv | 0.779 0.779 0.781 0.784 | 0.884 0.884 0.885 0.886 | 1.134 |
| wasm | zebra | 619 632 632 632 | 578 582 583 589 | 0.922 |
| wasm | primes | 9.23 9.35 9.62 9.64 | 9.21 9.22 9.25 9.38 | 0.974 |
