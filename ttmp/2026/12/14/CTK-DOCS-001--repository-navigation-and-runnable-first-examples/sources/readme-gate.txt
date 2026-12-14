config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 46-js-front-end.ts, 47-qjs.ts, 50-campaigns.ts, 60-inputs.ts, 73-jvm.ts, 84-readme.local.ts -> ttmp/2026/12/14/CTK-DOCS-001--repository-navigation-and-runnable-first-examples/gate/84-readme.ts, 90-events.ts (1 .local: this worktree's own)
here: laptop, 4 cores; every job enforced (strace)
test ctk-arch/integration for compiler-toolkit on tree 2549a5b82fe8ea60 (HEAD 570a7a6 + changes): 1 demands, 1 items before listing
  required    task/readme                         x64
  --suites leaves out test/apps/evm, test/apps/js, test/apps/query, test/apps/scheme, test/apps/typed, test/apps/wasm, and 5 more: the tests of what you changed; add them, or use --also
  fingerprints with the toolchains of x64 (from this machine)
submitted r1: test ctk-arch/integration: 1 items, expected about 1 min (configured times: no run of these suites measured yet)
PASS  test ctk-arch/integration (r1) on tree 2549a5b82fe8ea60 after 0:06: 1 items, 1 run, 0 shared, 0 already proven
  narrowed to --suites task/readme: part of test's plan
  (judged by the expectations it was submitted with, config 8c26b3613f46; this checkout is tree 439a7b11ba91bb8e)
pass  task/readme @x64                     laptop    ok 1
