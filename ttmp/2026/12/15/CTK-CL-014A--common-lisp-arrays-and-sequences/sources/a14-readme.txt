.gate.d/68-array-contract.local.ts -> ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts
config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 46-js-front-end.ts, 47-qjs.ts, 50-campaigns.ts, 60-inputs.ts, 68-array-contract.local.ts -> ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts, 73-jvm.ts, 90-events.ts (1 .local: this worktree's own)
here: laptop, 4 cores; every job enforced (strace)
test ctk/common-lisp-world for compiler-toolkit on tree 47aa6cffb7a4689f (HEAD 1627661 + changes): 1 demands, 1 items before listing
  required    cl/array-reference                  x64
  --suites leaves out test/apps/common-lisp: the tests of what you changed; add them, or use --also
  fingerprints with the toolchains of x64 (from this machine)
submitted r1: test ctk/common-lisp-world: 1 items, expected under a minute (configured times: no run of these suites measured yet)
PASS  test ctk/common-lisp-world (r1) on tree 47aa6cffb7a4689f after 0:01: 1 items, 1 run, 0 shared, 0 already proven
  narrowed to --suites cl/array-reference: part of test's plan
  (judged by the expectations it was submitted with, config a63077ee8ada; this checkout is tree ec38b600688141e3)
pass  cl/array-reference @x64              laptop    ok 1
removed .gate.d/68-array-contract.local.ts
