# Tasks

## TODO

- [x] Ticket, plan (design-doc/01), diary (log/01)
- [x] zstd 1.6.0: manifest, roundtrip.c, zbench.c, the CLI, fuzzer/zstreamtest/decodecorpus; native oracle
- [x] xz 5.8.4: config.h, manifest, roundtrip.c, xzbench.c, xzfiles.c, the tuktest programs; native oracle
- [x] chibicc 90d1f7f: ilp32.patch, sys/ headers, workload.c, manifest; same assembler text as gcc's chibicc
- [x] Fixes with failing tests first: ctk-c's function-like -D; manifest patches
- [x] scripts/01-reproduce.sh (fetch → build → run → report), 02-native-tools.sh, 03-native-oracle.ts
- [x] Timing on uu (tools/bench/uu.sh, --workloads zstd,xz,chibicc), numbers in various/ (ctk023-ladder-1)
- [x] Gate: realworld/{zstd,xz,chibicc}/native in tools/gate/suites.ts with counts; gate affected (PASS on 5f9895c)
- [x] Backend fix: regalloc's relieve sinks a stuck reload (lzma_decode through the structurizer), test resumable.c
- [x] Merges of origin/main 8ac0ded and e822d43; docs in apps/c/docs/testing.md
- [ ] One gate full
- [ ] Csmith on the final tree (the -D change is in ctk-c's preprocessor; the allocator change)
- [ ] Later: honour always_inline in mid's inliner (zstd's 6.7x), re-time
