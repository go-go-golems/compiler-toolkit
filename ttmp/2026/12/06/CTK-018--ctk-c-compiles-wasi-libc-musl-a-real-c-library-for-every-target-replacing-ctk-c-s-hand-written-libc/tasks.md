# Tasks

- [x] L1: pinned wasi-libc and libc-test downloads (sha256); the wasip1 source list from the release's build files; a driver compiling each member with ctk-c; front-end gaps fixed; every member compiles, 0 refused
- [x] L2: the archive (index, member selection, weak/alias, linking); the overlay (setjmp); __wasm_call_ctors; missing WASI calls in each host; hello-world/printf/files/qsort natively (the user: native only by default)
- [x] L3: libc-test, the subset wasi-libc's CI runs, same pass list as clang's (120 of 120 natively; the gate's libc-test/native)
- [x] L4: switch the default library; delete apps/c/libc except the overlay; clang reference builds link the same wasi-libc; every gate and the real-world ladder at their counts; Csmith ≥300, 0 differences (full gate PASS on 03b571e, 36 jobs on uu and bling; Csmith 341 compared, 0 differences; Doom's rung is on ctk-019/doom, not on this branch)
- [x] L5: timing (kernels, real-world), size, build time; the npm package's contents (decision 2) (real-world workloads before and after on uu's reserved CPU; kernels are freestanding, not affected; build time and size by scripts/12; decision 2 is the user's: a packaged library would be about 2.8 MB uncompressed)
