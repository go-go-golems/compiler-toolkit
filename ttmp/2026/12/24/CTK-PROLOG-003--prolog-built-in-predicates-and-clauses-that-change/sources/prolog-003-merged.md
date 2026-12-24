
## native

| ns for one change (`retract/1` and `assertz/1`), a million in ten pieces | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| no call is open | 158 | 154 | 154 | 153 | 154 | 152 | 154 | 155 | 154 | 155 |
| a call of another predicate is open | 174 | 176 | 178 | 173 | 173 | 173 | 173 | 173 | 173 | 173 |
| a call of the same predicate is open | 171 | 168 | 168 | 168 | 168 | 168 | 168 | 168 | 168 | 167 |

| N clauses are added and removed, and each `retract/1` stays open | ns for each clause |
| --- | ---: |
| 1000 | 199 |
| 10000 | 283 |
| 100000 | 355 |

| Reversing 30 elements, 496 calls | µs |
| --- | ---: |
| compiled | 1.9 |
| stored clauses | 31.3 |
| stored clauses, the list is the second argument | 88.3 |
| stored clauses, run by a small interpreter with `clause/2` | 41.2 |

| Program | µs for one run |
| --- | ---: |
| nrev | 1.68 |
| tak | 596 |
| qsort | 3.25 |
| queens | 377 |
| deriv | 0.633 |
| zebra | 532 |
| primes | 5.87 |

## wasm

| ns for one change (`retract/1` and `assertz/1`), a million in ten pieces | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| no call is open | 375 | 197 | 197 | 197 | 197 | 197 | 197 | 197 | 197 | 197 |
| a call of another predicate is open | 354 | 194 | 194 | 194 | 194 | 193 | 194 | 194 | 195 | 193 |
| a call of the same predicate is open | 396 | 207 | 207 | 207 | 206 | 206 | 206 | 206 | 207 | 207 |

| N clauses are added and removed, and each `retract/1` stays open | ns for each clause |
| --- | ---: |
| 1000 | 479 |
| 10000 | 393 |
| 100000 | 448 |

| Reversing 30 elements, 496 calls | µs |
| --- | ---: |
| compiled | 2.1 |
| stored clauses | 31.0 |
| stored clauses, the list is the second argument | 93.9 |
| stored clauses, run by a small interpreter with `clause/2` | 39.7 |

| Program | µs for one run |
| --- | ---: |
| nrev | 2.05 |
| tak | 891 |
| qsort | 4.21 |
| queens | 548 |
| deriv | 0.885 |
| zebra | 575 |
| primes | 9.26 |
