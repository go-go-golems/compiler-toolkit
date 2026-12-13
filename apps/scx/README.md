# JavaScript scheduling policies for sched_ext

Edit [examples/weighted.js](examples/weighted.js) or copy it into another file. A policy receives the task's unsigned 32-bit scheduling weight and chooses a time slice in nanoseconds. The fixed enqueue callback inserts the task on the global FIFO queue. The compiler never runs your JavaScript. Acorn parses it, the toolkit builds and checks a Mid function, and Clang compiles generated C to an eBPF ELF object.

From the repository root after `npm install`, try these commands.

```sh
npm run -s scx -w apps/scx -- examples/weighted.js --weights 33,100,305
npm run -s scx -w apps/scx -- examples/weighted.js --mid
npm run -s scx -w apps/scx -- examples/weighted.js
```

The first command interprets the Mid function. Expect 1000000, 2000000 and 4000000 ns. The next two print serialized Mid and BPF C. Paths are relative to `apps/scx` with `npm -w`.

## Write a policy

```js
function sliceNs(weight) {
  const short = 500_000;
  if (weight < 100) return short;
  return 2_000_000;
}
```

Use a single ordinary function named `sliceNs` with one named argument. Start with optional single-variable `const` declarations, then guarded returns, then a final return. Numeric expressions can use u32 integer literals, earlier numeric bindings, the parameter and ternaries. Compare numbers with `<`, `<=`, `>`, `>=`, `===` and `!==`. Every return must statically fit 1 through 20,000,000 ns, the upper bound being the target kernel's default slice. Guards do not refine the input range. Calls, objects, loops, mutation and timers are outside this subset.

## Compile the kernel object

The checked target is x86-64 Ubuntu 6.17.0-42-generic. Supply the matching BTF-bearing kernel ELF or raw kernel BTF, plus a Clang with the BPF target, bpftool and libbpf headers.

```sh
mkdir -p /tmp/scx-build
bpftool btf dump file /path/to/guest/vmlinux format c > /tmp/scx-build/vmlinux.h
npm run -s scx -w apps/scx -- examples/weighted.js --headers /tmp/scx-build -o /tmp/scx-build/policy.bpf.o
llvm-objdump -hdr /tmp/scx-build/policy.bpf.o
```

This builds an object. The CLI has no attach command. The callback requests partial switching. It records the most recent weight and slice in a single shared word for inspection. That observation is useful in the single-CPU test and cannot attribute concurrent updates to particular tasks.

## Repeat the guest test

The ticket suite boots a temporary networkless QEMU guest with one virtual CPU, runs the weighted example and powers down. It requires Linux x86-64, QEMU system x86, cpio, dpkg-deb, curl, zstd, a kernel headers package with `scripts/extract-vmlinux`, LLVM tools, and the C toolchain with static libbpf, libelf, zlib and zstd. To use a local copy of the pinned Ubuntu .deb place it in the chosen data directory as `scx.deb` before running the suite. The fetch verifies its digest.

```sh
ticket=ttmp/2026/12/13/CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext
data=$(mktemp -d)
npm run -s gate -- link "$ticket/gate"
CTK_THIRD_PARTY="$data" npm run -s gate -- test --here --base c48c9af --suites scx/guest,test/apps/scx,typecheck/apps/scx
npm run -s gate -- unlink 64-scx.local.ts
```

See the [design](../../ttmp/2026/12/13/CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/design-doc/01-compiling-a-javascript-subset-for-sched-ext.md) and [guest output](../../ttmp/2026/12/13/CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/sources/guest-disassembly.txt). Kernel APIs can change between releases. A successful run here establishes the tested callback and weight decisions on this guest. It gives no measure of scheduling fairness or latency.

## Lifecycle coverage

The guest adapts [minimal](https://github.com/torvalds/linux/blob/e5f0a698b34ed76002dc5cff3804a61c80233a7a/tools/testing/selftests/sched_ext/minimal.c) and [reload_loop](https://github.com/torvalds/linux/blob/e5f0a698b34ed76002dc5cff3804a61c80233a7a/tools/testing/selftests/sched_ext/reload_loop.c) from Linux v6.17. It substitutes the compiler's generated object. Two guest threads each attempt 1,024 attachments to the same operations map. Competing attempts can fail. The test requires at least one successful reload, checks every successful detach and then attaches the policy for the original scheduling checks. This covers the lifecycle on one virtual CPU. It does not run the full kernel selftests or measure scheduling fairness.
