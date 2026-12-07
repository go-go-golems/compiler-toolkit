**Gate (full): FAIL**, run `mid-p4a-20261207-055711-a5f8`, 2026-12-07 05:57 UTC, 5 min 16 s; tree `3b31746c55f1` (HEAD 4fc1303).

- **uu**: node v24.18.0, Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); CPUs 0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23,8,24,9,25,10,26,11,27; 5 min 16 s
- **bling**: node v26.8.1, Ubuntu clang version 18.1.3 (1ubuntu1); CPUs 0,1,2,3; 3 min 21 s

| | host | suite | records | time |
|---|---|---|---|--:|
| pass | uu | test/packages/toolkit | checks-off 36, checks-on 36 | 4 s |
| pass | uu | test/packages/mid | checks-off 35, checks-on 35 | 7 s |
| pass | uu | test/packages/rv32 | checks-off 43 | 6 s |
| FAIL | uu | test/apps/c | checks-off 173, checks-on 173 | 1 min 43 s |
| pass | uu | test/apps/query | checks-off 36, checks-on 4 | 14 s |
| pass | uu | test/apps/tensor | checks-on 31 | 17 s |
| pass | uu | test/apps/typed | checks-off 35 | 6 s |
| FAIL | uu | test/apps/wasm | checks-off 259 (1 failed, 2 skipped) | 16 s |
| pass | uu | test/tools/bench | checks-off 4 | 5 s |
| pass | uu | test/tools/gate | checks-off 31 (1 skipped) | 12 s |
| pass | uu | spec/native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 41 s |
| pass | uu | spec/native-checked | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 41 s |
| pass | uu | spec/rt-native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 43 s |
| pass | uu | corpus/c-testsuite/native | native 218 (2 known failures) | 29 s |
| pass | uu | corpus/torture/native | native 1455 (189 known failures, 57 skipped) | 1 min 37 s |
| pass | uu | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 09 s |
| pass | uu | realworld/cjson/native | cjson/native 22, cjson/ref 22 | 50 s |
| pass | uu | realworld/coremark/native | coremark/native 5, coremark/ref 5 | 13 s |
| pass | uu | realworld/embench/native | embench/native 19, embench/ref 17 (2 known failures) | 18 s |
| pass | uu | realworld/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 59 s |
| pass | uu | realworld/quickjs/native | quickjs/native 8, quickjs/ref 8 | 1 min 07 s |
| pass | uu | realworld/sqlite/native | sqlite/native 4, sqlite/ref 5 | 3 min 07 s |
| pass | uu | realworld/zlib/native | zlib/native 7, zlib/ref 7 | 39 s |
| pass | uu | realworld-rt/cjson/native | cjson/native 22, cjson/ref 22 | 58 s |
| pass | uu | realworld-rt/coremark/native | coremark/native 5, coremark/ref 5 | 14 s |
| pass | uu | realworld-rt/embench/native | embench/native 19, embench/ref 17 (2 known failures) | 17 s |
| pass | uu | realworld-rt/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 1 min 07 s |
| pass | uu | realworld-rt/quickjs/native | quickjs/native 8, quickjs/ref 8 | 1 min 02 s |
| pass | uu | realworld-rt/sqlite/native | sqlite/native 4, sqlite/ref 5 | 3 min 28 s |
| pass | uu | realworld-rt/zlib/native | zlib/native 7, zlib/ref 7 | 45 s |
| FAIL | bling | test/apps/wasm | checks-off 261 (1 failed) | 23 s |
| pass | bling | spec/native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 39 s |
| pass | bling | spec/native-checked | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 38 s |
| pass | bling | spec/rt-native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 39 s |
| pass | bling | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 15 s |

**Failures:**

- test/apps/c/checks-off on uu: 173 passed, expected at least 248
- test/apps/c/checks-on on uu: 173 passed, expected at least 248
- test/apps/wasm on uu: exited 1; log /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/mid-p4a/tools/gate/out/runs/mid-p4a-20261207-055711-a5f8/uu/logs/test_apps_wasm.log
- test/apps/wasm/checks-off on uu: 1 failed (259 passed, 2 skipped)
- test/apps/wasm/checks-on on uu: no record (expected at least 255 passed)
- test/apps/wasm on bling: exited 1; log /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/mid-p4a/tools/gate/out/runs/mid-p4a-20261207-055711-a5f8/bling/logs/test_apps_wasm.log
- test/apps/wasm/checks-off on bling: 1 failed (261 passed)
- test/apps/wasm/checks-on on bling: no record (expected at least 257 passed)
