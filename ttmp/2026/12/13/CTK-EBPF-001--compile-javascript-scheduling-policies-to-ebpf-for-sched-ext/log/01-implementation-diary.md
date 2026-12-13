---
Title: Implementation diary
Ticket: CTK-EBPF-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scx/src/emit.ts
      Note: Mid to BPF C
    - Path: repo://apps/scx/src/policy.ts
      Note: JS source to Mid
    - Path: repo://ttmp/2026/12/13/CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/scripts/guest.c
      Note: Guest kernel attach and task testing
    - Path: repo://ttmp/2026/12/13/CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/sources/guest-disassembly.txt
      Note: Relocations and observed decisions
ExternalSources: []
Summary: An executable JavaScript policy, scalar Mid lowering, a sched_ext callback and guest verification.
LastUpdated: 2026-12-13T16:46:37.370142354-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1. Select the enqueue boundary and verify a guest target

I created CTK-EBPF-001 and its design after the runtime separation checkpoint. I probed a compiler target and extracted type information from an Ubuntu kernel package without installing it. The smallest runnable scheduler here is a JS function selecting a slice in an enqueue callback.

### Prompt Context

**User prompt (verbatim)** “ok, then create a new docmgr ticket and design doc, and start working on it. Ideally, i would like to write sched_ext schedulers in javascript / a subset of javascript.”

I interpreted this as a request to start an eBPF backend with the scheduler as its first real client. The goal is a useful JS decision that can execute inside a kernel callback. See [the ongoing diary instruction](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-7-backfill-the-cross-ticket-commit-record).

### What I did

Ran `docmgr ticket create --ticket CTK-EBPF-001 --title 'Compile JavaScript scheduling policies to eBPF for sched_ext' --topics backend,tooling`, added the design and this log, and related the three implementation references. Inspected `packages/mid/src/program.ts`, `ir.ts`, the JS parser and the RV32 subpath. Read the kernel scheduler guide and the Linux 6.17 callback definitions linked from the design.

### Why

The existing JS whole-program compiler assumes a GC heap and speculation. A restricted numeric function can go straight to Mid. The kernel owns the task pointer. I chose a static callback binding and Clang for ELF/BTF generation to get to a kernel test before designing a general backend.

### What worked

`clang --print-targets` listed bpfel. In the temporary directory, `printf 'int p(int x){return x > 100 ? 2 : 1;}\n' | clang -O2 -g -target bpfel -x c -c - -o probe.o` succeeded and `llvm-objdump -d probe.o` listed six instructions. `apt-get download linux-image-6.17.0-42-generic` fetched the package. `sha256sum *.deb` matched the apt metadata. `dpkg-deb -x *.deb kernel` unpacked the image.

### What didn't work

`ls /sys/kernel/sched_ext /sys/kernel/btf/vmlinux` printed `ls: cannot access '/sys/kernel/sched_ext': No such file or directory`. `uname -r` reported `6.8.0-155-generic`. `ls -l /dev/kvm` printed `ls: cannot access '/dev/kvm': No such file or directory`. Use QEMU software emulation. The upstream raw 6.17 header requests returned “Internal Error” for some URLs. I checked the guest's own BTF instead. `bash /usr/src/linux-headers-6.8.0-155/scripts/extract-vmlinux kernel/boot/vmlinuz-* > vmlinux` printed `tail: error writing 'standard output': Broken pipe` three times while searching, but produced a readable ELF. Both BTF dump modes succeeded.

### What I learned

`bpftool btf dump file vmlinux format raw` gave function 100790 and prototype 100789 with a void result and four parameters. The C dump gave `SCX_OPS_SWITCH_PARTIAL = 8ULL` and `SCX_DSQ_GLOBAL = 9223372036854775809ULL`. Use the header symbols directly.

### What was tricky to build

Kernel metadata must be for the guest, not the running 6.8 kernel. Keep generated headers, disk images and object files outside git. The compiler session uses /tmp/ctk-scx.81FLUEJq for the experiment.

### What warrants a second pair of eyes

The compiler must compare unsigned inputs, must avoid emitting arbitrary user text into C and must not require a host attach. Confirm the actual callback executes on an opted-in guest task.

### What should be done in the future

Implement the accepted expressions and statement list. Check the policy on the Mid interpreter, inspect a real BPF relocatable object and then exercise the guest.

### Code review instructions

Read [the design](../design-doc/01-compiling-a-javascript-subset-for-sched-ext.md). Compare its target section with `bpftool btf dump file vmlinux format c`. The probe established code generation support only.

### Technical details

Compiler versions were Ubuntu Clang 18.1.3, bpftool 7.4.0 with libbpf 1.4 and system libbpf development package 1.3.0. No kernel program was loaded in this step.

## Step 2. Translate JavaScript through Mid and check unsigned semantics

The design commit is `fe64c67`. I implemented a private npm workspace, `apps/scx`, and the weighted example. The first gate found an unused declaration when TypeScript followed the Mid source imports. After removing it, the expanded gate passed all 55 items. The intervening RTQ collector fixture repair landed separately in `c48c9af`.

### Prompt Context

See Step 1. The concrete milestone is compiling an ordinary JS scheduling decision and giving it independent executable references.

### What I did

Added Acorn parsing, numeric interval checks and guarded returns in `src/policy.ts`. An ordinary `mid.program()` builds one function. The final program runs both `tk.std.verifySSA` and `verifyMid`. Added the C emitter and CLI, a three-way example, differential tests and a workspace gate entry. Ran `npm run -s -w tools/gate plans:update` for the new suite.

### Why

A pure expression grammar allows lowering both conditional arms to SSA. Evaluating only the chosen operand would require a branch once either operand can have a side effect. Calls and mutable bindings therefore stay outside this first grammar.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-scx.81FLUEJq npm run -s gate -- test --here --base c48c9af --suites test/apps/scx,typecheck/apps/scx,test/packages/mid,typecheck/packages/mid,test/tools/gate` ran all 55 items. The four scheduler tests and 91 Mid cases passed in each checks mode. The planner suite reported 279 with five skipped. Two policies across nine inputs each agreed between trusted JavaScript, Mid and the host compiler.

### What didn't work

`npm install --offline --ignore-scripts --no-audit --no-fund --workspace apps/scx` printed `npm warn workspaces @go-go-golems/ctk-scx in filter set, but no workspace folder present`. It added the symlink and lockfile entries. `CTK_THIRD_PARTY=/tmp/ctk-scx.81FLUEJq npm run -s gate -- test --here --base c48c9af --suites test/apps/scx,typecheck/apps/scx` ran the tests but TypeScript reported `../../packages/mid/src/opt/clone.ts(20,7): error TS6133: 'edgesOf' is declared but its value is never read.` I verified that no code called that function and removed it. Its EdgeOf type remains used by the loop copy.

### What I learned

A JS weight with bit 31 set crosses the Mid boundary as a signed i32 bit pattern. Comparisons need the unsigned opcode, and C constants need an unsigned suffix. The tests exercise the equality, lower and upper sides of that boundary.

### What was tricky to build

The first matching guard wins. The lowering records guards in source order and folds them from the final return backwards. Statement order also prevents reading a const before it is defined.

### What warrants a second pair of eyes

Review `emitSlice` as a consumer of the single-block program produced by `compilePolicy`. It is internal to this frontend. The CLI never evaluates source. Only the static test fixtures use Node's Function constructor.

### What should be done in the future

Capture the first kernel run and make the guest input and test recipe reproducible. An observed BPF invocation is separate evidence from executing the inline function on the host.

### Code review instructions

Read `apps/scx/examples/weighted.js` first. Follow `number` and `test` in `policy.ts` through `emitSlice` and the `SCX_OPS_SWITCH_PARTIAL` registration. The failed and successful transcripts are `sources/scx-compiler.txt` and `sources/scx-checked.txt`.

### Technical details

The frontend retains the JavaScript identifier map only while lowering. The C function contains generated value names and numeric values. The probe has one memory write for observing the last decision, and the fixed enqueue binding owns all access to the task pointer.

## Step 3. Run the generated scheduler in a disposable Linux guest

The compiler landed in `61f16fe`. I built a static guest init process that loads the actual weighted-policy ELF with libbpf, registers it and opts into sched_ext. I used one task at three nice values. My first progress update described these as three tasks. The guest code and console record show the same PID changing its priority between observations.

### Prompt Context

See Step 1. The goal is an observable kernel scheduling decision and a repeatable test that leaves the host scheduler untouched.

### What I did

Added `scripts/guest.c`, `guest.sh`, `fetch.sh` and `gate/64-scx.ts`. The first gate used the extracted temporary data. The repeat tested the digest-checked fetch from a locally staged copy of the .deb. Added `--weights` to the CLI to inspect the Mid result before kernel execution. Added the README with the exact commands.

### Why

Tests with a host C compiler cannot show that the BPF program type, BTF relocations and argument convention satisfy the selected kernel. Only an actual load and an executing callback test all three together.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-scx.81FLUEJq npm run -s gate -- test --here --base c48c9af --suites scx/guest` passed in seven seconds. The repeat with `--suites scx/guest,test/apps/scx,typecheck/apps/scx` passed four items in 11 seconds. Guest job `33644d-j4` reported SCX_LOADED, SCX_ATTACHED ctk_slice and SCX_PASS detached. Nice 0 gave weight 100 and 2 ms. Nice 5 gave weight 33 and 1 ms. Nice −5 gave weight 305 and 4 ms.

### What didn't work

No failure in either guest run. The staged package came from apt. The fallback URL in the fetch script has not been exercised by these runs.

### What I learned

The program text was 168 bytes, or 21 BPF instruction slots. Two wide immediates each occupy two slots. The CO-RE relocation for the weight field is at offset 0x10 and the kfunc relocation at 0x98. The guest registered the requested name. The last-decision word matched each result from the CLI.

### What was tricky to build

The guest loader verifies a boot marker and PID 1, uses the same kernel for BTF and boot, and opts out between samples. With partial switching and one CPU, an unrelated guest task cannot replace the sample unless it explicitly opts in as well. Caching the full header inside the source tree would bind every build to this machine.

### What warrants a second pair of eyes

The global observation word is appropriate for this experiment only. A production client would need a policy for concurrent updates. Results are the requested slices and do not measure time actually consumed.

### What should be done in the future

Keep the public API scoped to JS slice selection. Verify another kernel before expanding the supported target. Demonstrate another BPF use before extracting a general target emitter.

### Code review instructions

Read `apps/scx/README.md`. Inspect `sources/guest-disassembly.txt` for the actual serialized Mid, relocation entries and serial output. The transcript drops trailing whitespace and terminal carriage returns. The separate gate reports include the tested tree and suite names.

### Technical details

QEMU used TCG with one CPU and 512 MiB of guest RAM, the ordinary QEMU guest allocation for this experiment. The initramfs contained the static loader and the BPF object. QEMU had no network device or host data disk. Both VM runs reached power down.

### Publication and closure

Commit `55cd472` contains the isolated kernel test and CLI weight mode. I unlinked the local gate with `npm run -s gate -- unlink 64-scx.local.ts`. I wrote “Compiling JavaScript time slice policies to eBPF for Linux sched_ext” in the go-go-parc vault, committed only the new report and pushed it. `git ls-remote origin refs/heads/main` returned `641dc32fbcd0148152900faa55b1738474ac7f64`, the same revision as the local report commit. The first milestone ends at a working global FIFO scheduler with a programmable slice. The design lists broader scheduling features separately.

## Step 4. Test scheduler attachment under contention

I ran two Linux lifecycle scenarios with the generated policy in the isolated guest. All earlier VM checks remain in the runner.

### Prompt Context

> ok, can we pull in some coverage tests? what are the test suites for each language that people commonly use?

### What I did

Read the Linux 6.17 minimal and reload_loop selftests. Adapted the trial structure to the CTK guest instead of loading the upstream object. The generated code must attach, detach, tolerate competing attempts, and run the actual scheduling checks afterward.

### Why

The original test established that attaching once worked. The second check exercises reuse of a loaded object and release of its previous link.

### What worked

The [serial excerpt](../sources/scx-lifecycle-serial.txt) shows 664 successful attaches in 2,048 attempts. The subsequent single attach returned 2, 1 and 4 ms at nice 0, 5 and -5. The guest detached cleanly.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-scx.81FLUEJq npm run -s gate -- test --here --base 4fe4250 --suites scx/guest,test/apps/scx,typecheck/apps/scx` initially recorded `qemu-system-x86_64: terminating on signal 15 from pid 1553888` in 967df7-j2. The scheduler retried the job and 967df7-j3 passed. The command selected only scx/guest because this change touched the guest test.

### What I learned

A count of successful attaches depends on scheduling. Require successful lifecycles and a working scheduler after contention.

### What was tricky to build

Never run the test on the host. Guest PID 1 uses two threads with 1,024 attempts each as in upstream. Contended attempts need not all succeed.

### What warrants a second pair of eyes

The guest uses one virtual CPU. This tests interleaving without proving multicore behavior or fairness.

### What should be done in the future

Broader Linux BPF and scheduler selftests need the kernel harness, multiple CPUs and more callback types.

### Code review instructions

Review scripts/guest.c and scripts/guest.sh with the upstream references in the app guide. See the gate verdict in sources/scx-lifecycle.txt.

### Technical details

The pinned source is Linux e5f0a698b34ed76002dc5cff3804a61c80233a7a. The guest continues to use its recorded Ubuntu kernel. No upstream scheduler binary was substituted.
