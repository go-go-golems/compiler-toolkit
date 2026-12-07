# Tasks

- [x] L1: pinned wasi-libc and libc-test downloads (sha256); the wasip1 source list from the release's build files; a driver compiling each member with ctk-c; front-end gaps fixed; every member compiles, 0 refused
- [ ] L2: the archive (index, member selection, weak/alias, linking); the overlay (setjmp); __wasm_call_ctors; missing WASI calls in each host; hello-world/printf/files/qsort natively (the user: native only by default)
- [ ] L3: libc-test, the subset wasi-libc's CI runs, same pass list as clang's
- [ ] L4: switch the default library; delete apps/c/libc except the overlay; clang reference builds link the same wasi-libc; every gate and the real-world ladder at their counts; Csmith ≥300, 0 differences
- [ ] L5: timing (kernels, real-world), size, build time; the npm package's contents (decision 2)
