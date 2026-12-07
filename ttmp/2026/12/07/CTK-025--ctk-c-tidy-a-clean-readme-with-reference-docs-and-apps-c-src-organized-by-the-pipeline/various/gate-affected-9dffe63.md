**Gate (affected): PASS**, run `c-tidy-20261207-160029-3727`, 2026-12-07 16:00 UTC, 10 min 11 s; tree `dda4932d7c3b` (HEAD 9dffe63 with uncommitted changes).

- **uu**: node v24.18.0, Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); CPUs 0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23,8,24,9,25,10,26,11,27; 10 min 11 s
- **bling**: node v26.8.1, Ubuntu clang version 18.1.3 (1ubuntu1); CPUs 0,1,2,3; 2 min 16 s

| | host | suite | records | time |
|---|---|---|---|--:|
| pass | uu | test/apps/c | checks-off 199 (1 skipped), checks-on 199 (1 skipped) | 5 min 24 s |
| pass | uu | test/tools/bench | checks-off 4 | 5 s |
| pass | uu | test/tools/gate | checks-off 31 (1 skipped) | 13 s |
| pass | uu | corpus/c-testsuite/native | native 219 (1 known failures) | 1 min 13 s |
| pass | uu | corpus/torture/native | native 1518 (126 known failures, 57 skipped) | 5 min 22 s |
| pass | uu | libc-test/native | native 120 | 5 min 09 s |
| pass | uu | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 3 min 38 s |
| pass | uu | realworld/cjson/native | cjson/native 22, cjson/ref 22 | 1 min 47 s |
| pass | uu | realworld/coremark/native | coremark/native 5, coremark/ref 5 | 23 s |
| pass | uu | realworld/doom/native | doom/native 8, doom/ref 9 | 1 min 15 s |
| pass | uu | realworld/embench/native | embench/native 19, embench/ref 19 | 36 s |
| pass | uu | realworld/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 1 min 42 s |
| pass | uu | realworld/quickjs/native | quickjs/native 8, quickjs/ref 8 | 1 min 39 s |
| pass | uu | realworld/sqlite/native | sqlite/native 4, sqlite/ref 5 | 4 min 29 s |
| pass | uu | realworld/zlib/native | zlib/native 7, zlib/ref 7 | 1 min 02 s |
| pass | uu | realworld-rt/cjson/native | cjson/native 22, cjson/ref 22 | 2 min 02 s |
| pass | uu | realworld-rt/coremark/native | coremark/native 5, coremark/ref 5 | 21 s |
| pass | uu | realworld-rt/doom/native | doom/native 8, doom/ref 9 | 57 s |
| pass | uu | realworld-rt/embench/native | embench/native 19, embench/ref 19 | 30 s |
| pass | uu | realworld-rt/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 1 min 53 s |
| pass | uu | realworld-rt/quickjs/native | quickjs/native 8, quickjs/ref 8 | 1 min 33 s |
| pass | uu | realworld-rt/sqlite/native | sqlite/native 4, sqlite/ref 5 | 4 min 44 s |
| pass | uu | realworld-rt/zlib/native | zlib/native 7, zlib/ref 7 | 1 min 09 s |
| pass | bling | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 14 s |
