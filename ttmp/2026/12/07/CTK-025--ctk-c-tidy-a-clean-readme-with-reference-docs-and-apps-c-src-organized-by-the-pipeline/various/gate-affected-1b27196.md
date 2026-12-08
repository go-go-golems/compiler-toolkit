**Gate (affected): PASS**, run `split-20261207-223615-9de3`, 2026-12-07 22:36 UTC, 21 min 13 s; tree `017960ff4406` (HEAD 1b27196 with uncommitted changes).

- **uu**: node v24.18.0, Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); CPUs 0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23,8,24,9,25,10,26,11,27; 21 min 13 s
- **bling**: node v26.8.1, Ubuntu clang version 18.1.3 (1ubuntu1); CPUs 0,1,2,3; 2 min 17 s

| | host | suite | records | time |
|---|---|---|---|--:|
| pass | uu | test/apps/c | checks-off 218 (1 skipped), checks-on 218 (1 skipped) | 5 min 51 s |
| pass | uu | test/apps/workbench | checks-off 16, checks-on 16 | 4 min 44 s |
| pass | uu | test/tools/bench | checks-off 4 | 6 s |
| pass | uu | corpus/c-testsuite/native | native 219 (1 known failures) | 1 min 46 s |
| pass | uu | corpus/torture/native | native 1518 (126 known failures, 57 skipped) | 3 min 47 s |
| pass | uu | libc-test/native | native 120 | 3 min 46 s |
| pass | uu | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 27 s |
| pass | uu | realworld/chibicc/native | chibicc/native 52, chibicc/ref 52 | 28 s |
| pass | uu | realworld/cjson/native | cjson/native 22, cjson/ref 22 | 1 min 49 s |
| pass | uu | realworld/coremark/native | coremark/native 5, coremark/ref 5 | 15 s |
| pass | uu | realworld/doom/native | doom/native 8, doom/ref 9 | 1 min 09 s |
| pass | uu | realworld/embench/native | embench/native 19, embench/ref 19 | 25 s |
| pass | uu | realworld/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 2 min 04 s |
| pass | uu | realworld/micropython/native | micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures) | 7 min 27 s |
| pass | uu | realworld/quickjs/native | quickjs/native 8, quickjs/ref 8 | 1 min 42 s |
| pass | uu | realworld/sqlite/native | sqlite/native 4, sqlite/ref 5 | 4 min 50 s |
| pass | uu | realworld/xz/native | xz/native 20, xz/ref 4 (16 known failures) | 10 min 22 s |
| pass | uu | realworld/zlib/native | zlib/native 7, zlib/ref 7 | 1 min 03 s |
| pass | uu | realworld/zstd/native | zstd/native 14, zstd/ref 14 | 10 min 22 s |
| pass | uu | realworld-rt/chibicc/native | chibicc/native 52, chibicc/ref 52 | 36 s |
| pass | uu | realworld-rt/cjson/native | cjson/native 22, cjson/ref 22 | 1 min 24 s |
| pass | uu | realworld-rt/coremark/native | coremark/native 5, coremark/ref 5 | 17 s |
| pass | uu | realworld-rt/doom/native | doom/native 8, doom/ref 9 | 1 min 15 s |
| pass | uu | realworld-rt/embench/native | embench/native 19, embench/ref 19 | 21 s |
| pass | uu | realworld-rt/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 2 min 15 s |
| pass | uu | realworld-rt/micropython/native | micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures) | 10 min 00 s |
| pass | uu | realworld-rt/quickjs/native | quickjs/native 8, quickjs/ref 8 | 1 min 11 s |
| pass | uu | realworld-rt/sqlite/native | sqlite/native 4, sqlite/ref 5 | 4 min 54 s |
| pass | uu | realworld-rt/xz/native | xz/native 20, xz/ref 4 (16 known failures) | 17 min 44 s |
| pass | uu | realworld-rt/zlib/native | zlib/native 7, zlib/ref 7 | 48 s |
| pass | uu | realworld-rt/zstd/native | zstd/native 14, zstd/ref 14 | 9 min 55 s |
| pass | bling | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 14 s |
