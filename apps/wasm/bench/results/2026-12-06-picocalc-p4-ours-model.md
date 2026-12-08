# The P4 cycle model against the board, our images (board run 2026-12-06)

| benchmark | n | model Mcycles | board Mcycles | model / board | model Minstret | board Minstret | instret ratio | model CPI | board CPI | checksum = board |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|:-:|
| fib | 48 | 477.1 | 451.4 | 1.057 | 438.4 | 439.2 | 0.998 | 1.09 | 1.03 | yes |
| sieve | 1 | 1416.1 | 1592.8 | 0.889 | 215.3 | 218.1 | 0.987 | 6.58 | 7.30 | yes |
| matmul | 2 | 656.7 | 351.8 | 1.867 | 551.7 | 286.6 | 1.925 | 1.19 | 1.23 | yes |
| nbody | 8000 | 645.0 | 365.8 | 1.763 | 554.3 | 297.8 | 1.861 | 1.16 | 1.23 | yes |
| mandelbrot | 4 | 753.6 | 373.1 | 2.020 | 627.1 | 310.7 | 2.018 | 1.20 | 1.20 | yes |
| fannkuch | 4 | 639.2 | 629.4 | 1.016 | 575.7 | 576.8 | 0.998 | 1.11 | 1.09 | yes |
| sha256 | 270 | 460.0 | 458.5 | 1.003 | 435.0 | 435.8 | 0.998 | 1.06 | 1.05 | yes |
| chacha20 | 720 | 383.0 | 384.4 | 0.996 | 378.0 | 378.6 | 0.998 | 1.01 | 1.02 | yes |
| crc32 | 1950 | 591.4 | 593.4 | 0.997 | 575.3 | 576.3 | 0.998 | 1.03 | 1.03 | yes |
| quicksort | 58 | 468.5 | 464.7 | 1.008 | 384.0 | 384.8 | 0.998 | 1.22 | 1.21 | yes |
| xorshift64 | 10000000 | 410.0 | 411.5 | 0.997 | 390.0 | 390.7 | 0.998 | 1.05 | 1.05 | yes |
| jacobi2d | 44 | 621.6 | 380.0 | 1.636 | 539.9 | 325.5 | 1.659 | 1.15 | 1.17 | yes |
| binary_trees | 1 | 886.6 | 853.4 | 1.039 | 690.2 | 691.7 | 0.998 | 1.28 | 1.23 | yes |

Geomean model / board: 1.201 over 13 benchmarks; mean |log error| 20.3 %.
Without the f64 benchmarks (matmul, nbody, mandelbrot, jacobi2d): geomean 0.999 over 9, mean |log error| 2.8 %. The f64 ones: cycles 1.816, instret 1.861, CPI 0.976 (model / board, geomeans): the model runs the emulator's soft-float helpers, which retire more instructions than the ROM's libgcc the board calls; per instruction the model agrees.
