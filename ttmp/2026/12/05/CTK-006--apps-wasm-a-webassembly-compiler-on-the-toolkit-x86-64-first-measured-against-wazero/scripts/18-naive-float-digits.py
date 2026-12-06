#!/usr/bin/env python3
"""18-naive-float-digits.py — why a printf must not produce decimal digits by multiplying a double by 10.

For the C compiler report (CTK-008's libc/src/printf.c computes digits exactly with multi-word integers). Compares,
for doubles x in [0, 1), the digits of the naive loop

    f = x; repeat: f = f * 10 (rounded to double); digit = floor(f); f = f - digit

with the exact decimal expansion of x (Python's Decimal of a float is exact). Prints two worked examples and, over
N pseudo-random doubles, how often the naive digits, rounded to 17 significant digits (enough to identify any
double), differ from the exact value rounded to 17 significant digits.

usage: python3 -I 18-naive-float-digits.py [N]
"""
import random
import sys
from decimal import ROUND_HALF_EVEN, Decimal, getcontext

getcontext().prec = 2000


def naive_digits(x: float, n: int) -> str:
    out = []
    f = x
    for _ in range(n):
        f = f * 10.0
        d = int(f)
        out.append(str(d))
        f = f - d
    return ''.join(out)


def exact_digits(x: float, n: int) -> str:
    # the first n digits after the decimal point, truncated (no rounding), of the exact value of x
    s = format(Decimal(x), 'f')
    frac = s.split('.')[1] if '.' in s else ''
    return (frac + '0' * n)[:n]


def sig17(digits: str) -> Decimal:
    # 0.<digits> rounded to 17 significant digits, ties to even
    d = Decimal('0.' + digits)
    if d == 0:
        return d
    q = Decimal(1).scaleb(d.adjusted() - 16)
    return d.quantize(q, rounding=ROUND_HALF_EVEN)


def main() -> None:
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 100000
    for x in (0.1, 0.3):
        print(f'x = {x!r}')
        print(f'  exact, 30 digits: 0.{exact_digits(x, 30)}')
        print(f'  naive, 30 digits: 0.{naive_digits(x, 30)}')
    rng = random.Random(1)
    bad = 0
    example = None
    for _ in range(n):
        x = rng.random()
        want = sig17(format(Decimal(x), 'f').split('.')[1])
        got = sig17(naive_digits(x, 40))
        if want != got:
            bad += 1
            if example is None:
                example = (x, want, got)
    print(f'{n} random doubles in [0, 1): naive 17 significant digits wrong for {bad} ({100 * bad / n:.1f}%)')
    if example:
        x, want, got = example
        print(f'  first: x = {x!r}: exact rounds to {want}, naive gives {got}')


if __name__ == '__main__':
    main()
