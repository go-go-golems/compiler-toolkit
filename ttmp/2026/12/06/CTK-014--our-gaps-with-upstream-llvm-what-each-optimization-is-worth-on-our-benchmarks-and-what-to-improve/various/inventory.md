Ratios: lower is better for us; 1.000 = parity. ref = clang -O2 wasm32 on our backend; ctkc = ctk-c on our backend.

### Kernels (13)

| | x64 native ms | x64 ref/native | x64 ctkc/native | x64 ctkc/ref | x64 novec/native | x64 best-ours/native | arm64 ref/native | p4 ref/native-gcc | p4 ctkc/ref | rv32 ref/clang-rv32 cycles | rv32 ctkc/clang-rv32 cycles | rv32 ref/clang-rv32-tuned cycles | rv32 ref/clang-rv32 instret |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| fib | 693.0 | 1.185 | 1.190 | 1.004 | 1.178 | 1.160 | 0.909 | 0.839 | 0.970 | 0.635 | 0.691 | 0.635 | 0.640 |
| sieve | 311.5 | 1.656 | 1.350 | 0.816 | 1.207 | 1.244 | 1.290 | 1.018 | 1.031 | 1.022 | 1.073 | 1.045 | 1.197 |
| matmul | 476.5 | 1.932 | 2.826 | 1.463 | 1.883 | 1.001 | 2.175 | 0.993 | 1.012 | 0.996 | 1.034 | 1.011 | 0.959 |
| nbody | 824.9 | 1.297 | 1.201 | 0.926 | 1.243 | 1.035 | 1.287 | 1.029 | 0.983 | 1.005 | 1.008 | 1.005 | 1.112 |
| mandelbrot | 649.1 | 0.994 | 1.063 | 1.069 | 0.998 | 0.994 | 0.985 | 0.955 | 1.055 | 1.003 | 1.022 | 1.009 | 1.039 |
| fannkuch | 484.6 | 0.982 | 1.086 | 1.106 | 0.996 | 0.979 | 0.972 | 1.248 | 1.378 | 0.656 | 0.971 | 1.152 | 0.615 |
| sha256 | 488.3 | 1.216 | 1.131 | 0.930 | 0.999 | 1.172 | 1.216 | 0.945 | 1.049 | 0.884 | 0.911 | 1.011 | 0.871 |
| chacha20 | 563.1 | 1.309 | 1.392 | 1.063 | 1.000 | 1.274 | 1.044 | 1.236 | 0.860 | 0.927 | 0.953 | 0.938 | 0.911 |
| crc32 | 587.3 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.051 | 0.962 | 0.869 | 0.922 | 1.049 | 0.956 |
| quicksort | 557.8 | 0.991 | 0.986 | 0.994 | 1.002 | 0.956 | 1.027 | 1.251 | 1.072 | 1.321 | 1.426 | 1.260 | 1.302 |
| xorshift64 | 370.3 | 0.963 | 1.001 | 1.039 | 1.000 | 0.963 | 1.000 | 0.972 | 1.028 | 0.921 | 0.947 | 0.993 | 0.972 |
| jacobi2d | 510.3 | 1.686 | 2.267 | 1.345 | 1.725 | 1.299 | 1.749 | 1.009 | 1.017 | 1.030 | 1.035 | 1.043 | 1.505 |
| binary_trees | 744.3 | 0.974 | 1.004 | 1.031 | 0.980 | 0.804 | 0.845 | 1.932 | 1.008 | 0.866 | 0.905 | 0.813 | 0.744 |
| **geomean** |  | **1.210** | **1.270** | **1.049** | **1.142** | **1.058** | **1.149** | **1.089** | **1.027** | **0.918** | **0.981** | **0.986** | **0.957** |

### Real-world workloads

| | x64 clang/gcc | x64 ref/gcc | x64 ctkc/gcc | x64 ctkc/ref | x64 ref/clang | Ir ctkc/ref | Ir ref/clang | x64 ctkc/ref (CTK-011) | x64 ref/clang (CTK-011) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| coremark | 1.230 | 1.281 | 1.991 | 1.554 | 1.042 | 1.420 | 1.107 |  |  |
| lua-fib | 1.053 | 1.307 | 2.201 | 1.684 | 1.241 | 1.896 | 1.194 | 1.741 | 1.226 |
| lua-spectral | 1.230 | 1.432 | 2.769 | 1.934 | 1.164 | 2.095 | 1.207 | 1.988 | 1.199 |
| lua-tables | 0.944 | 0.872 | 1.272 | 1.459 | 0.924 | 1.460 | 1.289 | 1.364 | 0.918 |
| lua-strings | 0.948 | 0.986 | 1.364 | 1.383 | 1.040 | 1.284 | 1.206 | 1.338 | 1.031 |
| speedtest1 | 1.019 | 1.265 | 1.627 | 1.286 | 1.242 | 1.331 | 1.478 | 1.300 | 1.187 |
| quickjs | 0.979 | 1.280 | 2.215 | 1.730 | 1.308 | 1.508 | 1.264 |  |  |
| zlib | 0.994 | 1.100 | 1.391 | 1.264 | 1.107 | 1.547 | 1.543 |  |  |
| quickjs-microbench |  |  |  |  |  |  |  | 1.001 | 1.103 |
| quickjs-toolkit |  |  |  |  |  |  |  | 1.738 | 1.307 |
| harness coremark | 1.227 | 1.288 | 2.005 | 1.556 | 1.049 |  |  |  |  |
| harness aha-mont64 | 1.730 |  | 1.268 |  |  |  |  |  |  |
| harness crc32 | 1.001 | 0.992 | 1.029 | 1.037 | 0.991 |  |  |  |  |
| harness cubic | 1.052 |  | 5.618 |  |  |  |  |  |  |
| harness edn | 0.715 | 0.852 | 1.225 | 1.437 | 1.193 |  |  |  |  |
| harness huffbench | 0.795 | 0.980 | 1.467 | 1.497 | 1.233 |  |  |  |  |
| harness matmult-int | 0.493 | 0.678 | 1.436 | 2.117 | 1.376 |  |  |  |  |
| harness minver | 1.004 | 0.984 | 1.272 | 1.293 | 0.980 |  |  |  |  |
| harness nbody | 1.126 | 1.039 | 1.437 | 1.383 | 0.922 |  |  |  |  |
| harness nettle-aes | 0.930 | 1.291 | 1.478 | 1.145 | 1.388 |  |  |  |  |
| harness nettle-sha256 | 1.001 | 1.185 | 1.325 | 1.119 | 1.184 |  |  |  |  |
| harness nsichneu | 0.543 | 1.036 | 2.291 | 2.212 | 1.908 |  |  |  |  |
| harness picojpeg | 0.641 | 1.294 | 1.661 | 1.284 | 2.020 |  |  |  |  |
| harness qrduino | 0.852 | 1.025 | 1.525 | 1.488 | 1.203 |  |  |  |  |
| harness sglib-combined | 0.911 | 1.141 | 1.743 | 1.529 | 1.251 |  |  |  |  |
| harness slre | 1.123 | 1.629 | 1.924 | 1.181 | 1.450 |  |  |  |  |
| harness st | 1.041 | 1.017 | 1.945 | 1.913 | 0.977 |  |  |  |  |
| harness statemate | 0.892 | 0.885 | 1.426 | 1.611 | 0.992 |  |  |  |  |
| harness ud | 1.071 | 1.157 | 1.175 | 1.015 | 1.080 |  |  |  |  |
| harness wikisort | 0.546 | 0.637 | 6.170 | 9.682 | 1.167 |  |  |  |  |
| harness zbench | 1.014 | 1.272 | 1.413 | 1.111 | 1.255 |  |  |  |  |
| **geomean** | **0.938** | **1.085** | **1.729** | **1.544** | **1.188** | **1.547** | **1.279** | **1.462** | **1.132** |

Sources:

- x64: ctk013-uu-1.json, ctk013-uu-2.json, ctk013-uu-3.json (uu, 19-uu-timed.sh, median of the runs' medians)
- arm64: s6-run1.json, s6-run2.json (CTK-012, GB10 Cortex-X925)
- p4: p4-board.md (apps/c/README.md, CTK-008 C3: mcycle on the ESP32-P4, median of 5)
- rv32 model: rv32-gap3.json (CTK-014 30-rv32-gap3.ts, packages/rv32 P4 cycle model, n = P4 n / 8)
- realworld x64: ctk014-rw-base.json (uu, 20-rw.sh time, the large commands)
- realworld x64 (CTK-011): perf-sqlite-lua-922de64.json (uu, CTK-011)
- quickjs x64 (CTK-011): quickjs-wall.tsv (uu, CTK-011 quickjs-timing-20261206-144055)
- realworld Ir: rw-prof-compare.json (uu, callgrind Ir of the small commands, 22-prof-compare.py)
- harness x64: harness-timings.json (ctk-011/harness 43e9fe5 diary Step 9, realworld.ts time, uu CPU 15, median of 5, CPU_MHZ=2000)
