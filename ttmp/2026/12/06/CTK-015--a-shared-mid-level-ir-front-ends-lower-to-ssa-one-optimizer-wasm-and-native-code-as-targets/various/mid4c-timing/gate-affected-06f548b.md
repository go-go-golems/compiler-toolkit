**Gate (affected): FAIL**, run `p4c-vectorize-20261207-184027-f5df`, 2026-12-07 18:40 UTC, 34 min 08 s; tree `f4a80a503c05` (HEAD 06f548b with uncommitted changes).

- **uu**: node v24.18.0, Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144); CPUs 0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23,8,24,9,25,10,26,11,27; 34 min 08 s
- **bling**: node v26.8.1, Ubuntu clang version 18.1.3 (1ubuntu1); CPUs 0,1,2,3; 4 min 16 s

| | host | suite | records | time |
|---|---|---|---|--:|
| pass | uu | test/packages/mid | checks-off 55, checks-on 55 | 11 s |
| pass | uu | test/packages/backend | checks-off 10, checks-on 10 | 3 s |
| pass | uu | test/apps/c | checks-off 211 (1 skipped), checks-on 211 (1 skipped) | 7 min 55 s |
| pass | uu | test/apps/wasm | checks-off 255 (2 skipped), checks-on 255 (2 skipped) | 1 min 35 s |
| pass | uu | test/tools/bench | checks-off 4 | 6 s |
| pass | uu | spec/native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 1 min 18 s |
| pass | uu | spec/native-checked | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 1 min 21 s |
| pass | uu | spec/rt-native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 1 min 40 s |
| pass | uu | corpus/c-testsuite/native | native 219 (1 known failures) | 2 min 19 s |
| pass | uu | corpus/torture/native | native 1518 (126 known failures, 57 skipped) | 5 min 01 s |
| pass | uu | libc-test/native | native 120 | 4 min 55 s |
| pass | uu | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 25 s |
| pass | uu | realworld/chibicc/native | chibicc/native 52, chibicc/ref 52 | 36 s |
| pass | uu | realworld/cjson/native | cjson/native 22, cjson/ref 22 | 2 min 52 s |
| pass | uu | realworld/coremark/native | coremark/native 5, coremark/ref 5 | 26 s |
| pass | uu | realworld/doom/native | doom/native 8, doom/ref 9 | 1 min 13 s |
| pass | uu | realworld/embench/native | embench/native 19, embench/ref 19 | 37 s |
| pass | uu | realworld/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 2 min 36 s |
| pass | uu | realworld/micropython/native | micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures) | 14 min 29 s |
| pass | uu | realworld/quickjs/native | quickjs/native 8, quickjs/ref 8 | 2 min 24 s |
| pass | uu | realworld/sqlite/native | sqlite/native 4, sqlite/ref 5 | 6 min 46 s |
| pass | uu | realworld/xz/native | xz/native 20, xz/ref 4 (16 known failures) | 16 min 58 s |
| pass | uu | realworld/zlib/native | zlib/native 7, zlib/ref 7 | 1 min 17 s |
| FAIL | uu | realworld/zstd/native | the runner wrote no records to /home/manuel/ctk-uu/gate-p4c-vectorize-20261207-184027-f5df/records/realworld_zstd_native.json | 20 min 01 s |
| pass | uu | realworld-rt/chibicc/native | chibicc/native 52, chibicc/ref 52 | 33 s |
| pass | uu | realworld-rt/cjson/native | cjson/native 22, cjson/ref 22 | 2 min 12 s |
| pass | uu | realworld-rt/coremark/native | coremark/native 5, coremark/ref 5 | 30 s |
| pass | uu | realworld-rt/doom/native | doom/native 8, doom/ref 9 | 1 min 13 s |
| pass | uu | realworld-rt/embench/native | embench/native 19, embench/ref 19 | 31 s |
| pass | uu | realworld-rt/lua/native | lua/native 8, lua/ref 5 (30 known failures) | 2 min 59 s |
| pass | uu | realworld-rt/micropython/native | micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures) | 15 min 53 s |
| pass | uu | realworld-rt/quickjs/native | quickjs/native 8, quickjs/ref 8 | 1 min 56 s |
| pass | uu | realworld-rt/sqlite/native | sqlite/native 4, sqlite/ref 5 | 7 min 02 s |
| pass | uu | realworld-rt/xz/native | xz/native 20, xz/ref 4 (16 known failures) | 28 min 43 s |
| pass | uu | realworld-rt/zlib/native | zlib/native 7, zlib/ref 7 | 1 min 17 s |
| FAIL | uu | realworld-rt/zstd/native | the runner wrote no records to /home/manuel/ctk-uu/gate-p4c-vectorize-20261207-184027-f5df/records/realworld-rt_zstd_native.json | 20 min 01 s |
| pass | bling | test/apps/wasm | checks-off 257, checks-on 257 | 1 min 19 s |
| pass | bling | spec/native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 39 s |
| pass | bling | spec/native-checked | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 38 s |
| pass | bling | spec/rt-native | v1 18830 (430 skipped), v2 52811 (1112 skipped) | 41 s |
| pass | bling | bench | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | 2 min 13 s |

**Failures:**

- realworld/zstd/native on uu: timed out after 1201 s (its process group was killed), and no records (the runner wrote no records to /home/manuel/ctk-uu/gate-p4c-vectorize-20261207-184027-f5df/records/realworld_zstd_native.json); expected realworld/zstd/native, realworld/zstd/ref; log /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/p4c-vectorize/tools/gate/out/runs/p4c-vectorize-20261207-184027-f5df/uu/logs/realworld_zstd_native.log
- realworld-rt/zstd/native on uu: timed out after 1201 s (its process group was killed), and no records (the runner wrote no records to /home/manuel/ctk-uu/gate-p4c-vectorize-20261207-184027-f5df/records/realworld-rt_zstd_native.json); expected realworld-rt/zstd/native, realworld-rt/zstd/ref; log /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/p4c-vectorize/tools/gate/out/runs/p4c-vectorize-20261207-184027-f5df/uu/logs/realworld-rt_zstd_native.log
