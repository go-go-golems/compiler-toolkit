
## native, µs for one run

| Program | no goal can wait | goals can wait, and none does | ratio |
| --- | ---: | ---: | ---: |
| nrev | 1.69 | 1.89 | 1.12 |
| tak | 602 | 581 | 0.97 |
| qsort | 3.30 | 3.42 | 1.03 |
| queens | 381 | 398 | 1.05 |
| deriv | 0.651 | 0.663 | 1.02 |
| zebra | 516 | 495 | 0.96 |
| primes | 5.85 | 6.31 | 1.08 |

| Program | µs |
| --- | ---: |
| queens, the tests are last | 6.16e+3 |
| queens, the tests wait | 1.66e+3 |
| 10000 elements, made and then read | 173 |
| 10000 elements, each made when it is read | 1.13e+3 |

## wasm, µs for one run

| Program | no goal can wait | goals can wait, and none does | ratio |
| --- | ---: | ---: | ---: |
| nrev | 2.05 | 2.41 | 1.17 |
| tak | 994 | 1.07e+3 | 1.08 |
| qsort | 4.19 | 4.83 | 1.15 |
| queens | 556 | 586 | 1.05 |
| deriv | 0.889 | 0.989 | 1.11 |
| zebra | 594 | 633 | 1.06 |
| primes | 9.24 | 9.52 | 1.03 |

| Program | µs |
| --- | ---: |
| queens, the tests are last | 9.07e+3 |
| queens, the tests wait | 2.25e+3 |
| 10000 elements, made and then read | 234 |
| 10000 elements, each made when it is read | 1.42e+3 |
