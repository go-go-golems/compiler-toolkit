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
RelatedFiles: []
ExternalSources: []
Summary: "An executable JavaScript policy, scalar Mid lowering, a sched_ext callback and guest verification."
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
