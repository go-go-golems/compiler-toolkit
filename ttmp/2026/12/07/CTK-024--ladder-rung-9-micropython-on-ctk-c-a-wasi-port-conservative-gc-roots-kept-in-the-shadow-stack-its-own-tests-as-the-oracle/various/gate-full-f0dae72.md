**Gate (full): PASS**, run `ladder-mpy-20261207-163631-4dae`, 2026-12-07 16:36 UTC, 19 min 04 s; tree `e94b38b51d99` (HEAD f0dae72).

- **uu**: node v24.18.0, Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); CPUs 0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23,8,24,9,25,10,26,11,27; 19 min 04 s
- **bling**: node v26.8.1, Ubuntu clang version 18.1.3 (1ubuntu1); CPUs 0,1,2,3; 4 min 05 s

| | host | suite | records | time |
|---|---|---|---|--:|
| pass | uu | test/packages/toolkit | checks-off 36, checks-on 36 | 6 s |
| pass | uu | test/packages/mid | checks-off 55, checks-on 55 | 16 s |
| pass | uu | test/packages/rv32 | checks-off 43 | 10 s |
| pass | uu | test/packages/backend | checks-off 10, checks-on 10 | 4 s |
| pass | uu | test/apps/c | checks-off 208 (1 skipped), checks-on 208 (1 skipped) | 6 min 09 s |
| pass | uu | test/apps/query | checks-off 36, checks-on 4 | 34 s |
| pass | uu | test/apps/tensor | checks-on 31 | 27 s |
| pass | uu | test/apps/typed | checks-off 35 | 18 s |
| pass | uu | test/apps/gb | checks-off 13, checks-on 13 | 7 s |
| pass | uu | test/apps/wasm | checks-off 255 (2 skipped), checks-on 255 (2 skipped) | 1 min 52 s |
| pass | uu | test/tools/bench | checks-off 4 | 7 s |
| pass | uu | test/tools/gate | checks-off 31 (1 skipped) | 21 s |
| pass | uu | spec/native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 1 min 32 s |
| pass | uu | spec/native-checked | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 1 min 44 s |
| pass | uu | spec/rt-native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 1 min 51 s |
| pass | uu | corpus/c-testsuite/native | native 219 (1 known failures) | 2 min 28 s |
| pass | uu | corpus/torture/native | native 1518 (126 known failures, 57 skipped) | 4 min 43 s |
| pass | uu | libc-test/native | native 120 | 5 min 52 s |
| pass | uu | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 3 min 28 s |
| pass | uu | realworld/cjson/native | cjson/native 22, cjson/ref 22 | 3 min 02 s |
| pass | uu | realworld/coremark/native | coremark/native 5, coremark/ref 5 | 46 s |
| pass | uu | realworld/doom/native | doom/native 8, doom/ref 9 | 1 min 38 s |
| pass | uu | realworld/embench/native | embench/native 19, embench/ref 19 | 52 s |
| pass | uu | realworld/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 2 min 46 s |
| pass | uu | realworld/micropython/native | micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures) | 10 min 24 s |
| pass | uu | realworld/quickjs/native | quickjs/native 8, quickjs/ref 8 | 2 min 44 s |
| pass | uu | realworld/sqlite/native | sqlite/native 4, sqlite/ref 5 | 8 min 03 s |
| pass | uu | realworld/zlib/native | zlib/native 7, zlib/ref 7 | 1 min 34 s |
| pass | uu | realworld-rt/cjson/native | cjson/native 22, cjson/ref 22 | 3 min 26 s |
| pass | uu | realworld-rt/coremark/native | coremark/native 5, coremark/ref 5 | 47 s |
| pass | uu | realworld-rt/doom/native | doom/native 8, doom/ref 9 | 1 min 56 s |
| pass | uu | realworld-rt/embench/native | embench/native 19, embench/ref 19 | 57 s |
| pass | uu | realworld-rt/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 3 min 16 s |
| pass | uu | realworld-rt/micropython/native | micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures) | 10 min 11 s |
| pass | uu | realworld-rt/quickjs/native | quickjs/native 8, quickjs/ref 8 | 2 min 46 s |
| pass | uu | realworld-rt/sqlite/native | sqlite/native 4, sqlite/ref 5 | 8 min 15 s |
| pass | uu | realworld-rt/zlib/native | zlib/native 7, zlib/ref 7 | 1 min 52 s |
| pass | uu | gb/cpu-test | ok 1 | 27 s |
| pass | uu | gb/pie-test | ok 1 | 1 s |
| pass | uu | gb/image-check | ok 1 | 5 min 15 s |
| pass | bling | test/apps/wasm | checks-off 257, checks-on 257 | 1 min 07 s |
| pass | bling | spec/native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 40 s |
| pass | bling | spec/native-checked | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 38 s |
| pass | bling | spec/rt-native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 40 s |
| pass | bling | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 14 s |
