
## native

| ns for one change (`retract/1` and `assertz/1`), a million in ten pieces | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| no call is open | 162 | 158 | 158 | 157 | 158 | 157 | 158 | 158 | 157 | 157 |
| a call of another predicate is open | 149 | 146 | 146 | 147 | 145 | 146 | 145 | 146 | 145 | 145 |
| a call of the same predicate is open | 160 | 154 | 151 | 151 | 153 | 151 | 154 | 156 | 155 | 156 |

| N clauses are added and removed, and each `retract/1` stays open | ns for each clause |
| --- | ---: |
| 1000 | 202 |
| 10000 | 292 |
| 100000 | 371 |

| Reversing 30 elements, 496 calls | µs |
| --- | ---: |
| compiled | 1.9 |
| stored clauses | 30.2 |
| stored clauses, the list is the second argument | 82.6 |
| stored clauses, run by a small interpreter with `clause/2` | 45.1 |

| Program | µs for one run |
| --- | ---: |
| nrev | 1.68 |
| tak | 545 |
| qsort | 3.24 |
| queens | 367 |
| deriv | 0.658 |
| zebra | 530 |
| primes | 5.86 |

## wasm

| ns for one change (`retract/1` and `assertz/1`), a million in ten pieces | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| no call is open | 417 | 187 | 186 | 186 | 186 | 185 | 186 | 186 | 186 | 187 |
| a call of another predicate is open | 349 | 196 | 196 | 196 | 196 | 196 | 196 | 196 | 196 | 196 |
| a call of the same predicate is open | 450 | 215 | 215 | 215 | 215 | 215 | 215 | 215 | 215 | 216 |

| N clauses are added and removed, and each `retract/1` stays open | ns for each clause |
| --- | ---: |
| 1000 | 457 |
| 10000 | 389 |
| 100000 | 446 |

| Reversing 30 elements, 496 calls | µs |
| --- | ---: |
| compiled | 2.2 |
| stored clauses | 32.2 |
| stored clauses, the list is the second argument | 93.5 |
| stored clauses, run by a small interpreter with `clause/2` | 39.8 |

| Program | µs for one run |
| --- | ---: |
| nrev | 2.09 |
| tak | 779 |
| qsort | 4.11 |
| queens | 551 |
| deriv | 0.783 |
| zebra | 635 |
| primes | 9.26 |
