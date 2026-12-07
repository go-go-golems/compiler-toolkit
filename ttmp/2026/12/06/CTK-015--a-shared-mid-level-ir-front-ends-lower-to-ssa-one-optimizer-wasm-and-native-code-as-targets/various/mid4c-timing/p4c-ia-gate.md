# Gate runs of phase 4c inline-a64

`npm run gate -- affected --base cd43b1d` (HEAD fbc69d4):

```
gate affected: tree 4c1f18f70b9f (HEAD fbc69d4); uu: 36 suites, bling: 5 suites; run p4c-inline-a64-20261207-183202-0913
pass   uu     test/packages/mid                checks-off 57, checks-on 57  17 s
pass   uu     test/packages/backend            checks-off 10, checks-on 10  6 s
pass   uu     test/apps/c                      checks-off 213 (1 skipped), checks-on 213 (1 skipped)  5 min 46 s
pass   uu     test/apps/wasm                   checks-off 255 (2 skipped), checks-on 255 (2 skipped)  2 min 08 s
pass   uu     test/tools/bench                 checks-off 4  10 s
pass   uu     spec/native                      v1 18830 (430 skipped), v2 52811 (1112 skipped)  2 min 31 s
pass   uu     spec/native-checked              v1 18830 (430 skipped), v2 52811 (1112 skipped)  2 min 35 s
pass   uu     spec/rt-native                   v1 18830 (430 skipped), v2 52811 (1112 skipped)  2 min 40 s
pass   uu     corpus/c-testsuite/native        native 219 (1 known failures)  3 min 02 s
pass   uu     corpus/torture/native            native 1518 (126 known failures, 57 skipped)  8 min 00 s
pass   uu     libc-test/native                 native 120  2 min 52 s
pass   uu     bench                            clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13  2 min 08 s
pass   uu     realworld/chibicc/native         chibicc/native 52, chibicc/ref 52  37 s
pass   uu     realworld/cjson/native           cjson/native 22, cjson/ref 22  3 min 56 s
pass   uu     realworld/coremark/native        coremark/native 5, coremark/ref 5  50 s
pass   uu     realworld/doom/native            doom/native 8, doom/ref 9  1 min 34 s
pass   uu     realworld/embench/native         embench/native 19, embench/ref 19  1 min 17 s
pass   uu     realworld/lua/native             lua/native 8, lua/ref 5 (30 known failures)  3 min 41 s
pass   uu     realworld/micropython/native     micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures)  6 min 11 s
pass   uu     realworld/quickjs/native         quickjs/native 8, quickjs/ref 8  3 min 29 s
pass   uu     realworld/sqlite/native          sqlite/native 4, sqlite/ref 5  9 min 31 s
pass   uu     realworld/xz/native              xz/native 20, xz/ref 4 (16 known failures)  8 min 11 s
pass   uu     realworld/zlib/native            zlib/native 7, zlib/ref 7  2 min 13 s
FAIL   uu     realworld/zstd/native            missing data: /home/manuel/ctk-uu/_third_party/zstd-1.6.0-patched-711ef05399f9 (the corpora are read from $CTK_THIRD_PARTY; copy them there)  0 s
pass   uu     realworld-rt/chibicc/native      chibicc/native 52, chibicc/ref 52  48 s
pass   uu     realworld-rt/cjson/native        cjson/native 22, cjson/ref 22  4 min 28 s
pass   uu     realworld-rt/coremark/native     coremark/native 5, coremark/ref 5  1 min 03 s
pass   uu     realworld-rt/doom/native         doom/native 8, doom/ref 9  1 min 58 s
pass   uu     realworld-rt/embench/native      embench/native 19, embench/ref 19  1 min 27 s
pass   uu     realworld-rt/lua/native          lua/native 8, lua/ref 5 (30 known failures)  4 min 06 s
pass   uu     realworld-rt/micropython/native  micropython/native 387 (4 known failures), micropython/ref 2 (389 known failures)  6 min 51 s
pass   uu     realworld-rt/quickjs/native      quickjs/native 8, quickjs/ref 8  3 min 42 s
pass   uu     realworld-rt/sqlite/native       sqlite/native 4, sqlite/ref 5  10 min 40 s
pass   uu     realworld-rt/xz/native           xz/native 20, xz/ref 4 (16 known failures)  25 min 28 s
pass   uu     realworld-rt/zlib/native         zlib/native 7, zlib/ref 7  2 min 16 s
FAIL   uu     realworld-rt/zstd/native         missing data: /home/manuel/ctk-uu/_third_party/zstd-1.6.0-patched-711ef05399f9 (the corpora are read from $CTK_THIRD_PARTY; copy them there)  0 s
pass   bling  test/apps/wasm                   checks-off 257, checks-on 257  1 min 07 s
pass   bling  spec/native                      v1 18830 (430 skipped), v2 52811 (1112 skipped)  39 s
pass   bling  spec/native-checked              v1 18830 (430 skipped), v2 52811 (1112 skipped)  38 s
pass   bling  spec/rt-native                   v1 18830 (430 skipped), v2 52811 (1112 skipped)  40 s
pass   bling  bench                            clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13  2 min 14 s
gate affected: FAIL: 41 jobs on uu, bling, 96 records, 434985 passed, 9315 skipped, 2 failing verdicts; 26 min 53 s; tree 4c1f18f70b9f (HEAD fbc69d4)
```

The two zstd suites failed for missing data (the patched extraction was not on uu yet); rerun after the timing run p4c-ia-a1 extracted it, `npm run gate -- full --hosts uu --suites realworld/zstd/native,realworld-rt/zstd/native`:

```
gate full: tree f181d5e546c9 (HEAD fbc69d4 + changes); uu: 2 suites; run p4c-inline-a64-20261207-185908-41e4
pass   uu  realworld/zstd/native     zstd/native 14, zstd/ref 14  7 min 48 s
pass   uu  realworld-rt/zstd/native  zstd/native 14, zstd/ref 14  8 min 11 s
gate full: PASS: 2 jobs on uu, 4 records, 56 passed, 0 skipped; 48 min 37 s; tree f181d5e546c9 (HEAD fbc69d4 + changes)
```

After merging origin/main (ba6f512), `npm run gate -- full --hosts uu --suites realworld/zstd/native,realworld-rt/zstd/native,bench`:

```
gate full: tree e0d6747af4fd (HEAD d2da14b); uu: 3 suites; run p4c-inline-a64-20261207-204619-9451
pass   uu  bench                     clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13  2 min 15 s
pass   uu  realworld/zstd/native     zstd/native 14, zstd/ref 14  10 min 34 s
pass   uu  realworld-rt/zstd/native  zstd/native 14, zstd/ref 14  11 min 15 s
gate full: PASS: 3 jobs on uu, 17 records, 225 passed, 0 skipped; 11 min 18 s; tree e0d6747af4fd (HEAD d2da14b)
```
