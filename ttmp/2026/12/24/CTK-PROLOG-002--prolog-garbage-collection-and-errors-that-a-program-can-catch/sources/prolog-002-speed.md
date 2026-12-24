µs for one round, the best of 12. WebAssembly: in four processes, and the middle of them against the middle before.

| Engine | Program | before | now | now / before |
|---|---:|---:|---:|---:|
| native | nrev | 1.59 | 1.66 | 1.044 |
| native | tak | 536 | 544 | 1.015 |
| native | qsort | 3.00 | 3.24 | 1.081 |
| native | queens | 361 | 368 | 1.018 |
| native | deriv | 0.653 | 0.652 | 0.999 |
| native | zebra | 521 | 532 | 1.022 |
| native | primes | 5.57 | 5.89 | 1.058 |
| wasm | nrev | 1.71 1.71 1.73 1.74 | 2.08 2.08 2.09 2.09 | 1.211 |
| wasm | tak | 702 705 706 714 | 741 748 752 768 | 1.062 |
| wasm | qsort | 3.91 3.92 3.93 3.94 | 4.09 4.11 4.11 4.16 | 1.047 |
| wasm | queens | 472 472 474 474 | 540 540 541 547 | 1.143 |
| wasm | deriv | 0.777 0.780 0.780 0.905 | 0.781 0.783 0.784 0.787 | 1.005 |
| wasm | zebra | 619 623 626 629 | 620 631 633 633 | 1.012 |
| wasm | primes | 8.54 8.57 8.59 8.60 | 9.22 9.24 9.27 9.31 | 1.078 |
