---
Title: Compiling a JavaScript subset for sched_ext
Ticket: CTK-EBPF-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Existing Acorn integration
    - Path: repo://packages/mid/src/ir.ts
      Note: Pointer and integer semantics
    - Path: repo://packages/mid/src/program.ts
      Note: Build the typed policy
ExternalSources: []
Summary: An executable JavaScript policy, scalar Mid lowering, a sched_ext callback and guest verification.
LastUpdated: 2026-12-13T16:46:36.523352364-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling a JavaScript subset for sched_ext

## What the programmer controls

Compile a function in a JavaScript source file that assigns a time slice in nanoseconds to a runnable task. The Linux callback enqueues it once on the global dispatch queue. The policy can choose different slices for different weights. Queue order remains FIFO. This is a first scheduling decision that can be checked at every layer, including execution in the kernel.

```js
function sliceNs(weight) {
  const normal = 100;
  if (weight < normal) return 1_000_000;
  return weight === normal ? 2_000_000 : 4_000_000;
}
```

The values are examples for inspecting the three outcomes. The cutoff uses the default sched_ext weight. The slice lengths differ by a factor of two to make the branches easy to distinguish in a trace. No throughput or fairness claim follows from these choices.

## Supported source and semantics

The input is one ordinary synchronous function declaration called `sliceNs` with one identifier parameter. Its argument is the unsigned 32-bit value of `task_struct.scx.weight`. The body has optional single-binding `const` declarations, zero or more `if (test) return expression;` guards and a final return. A guard can wrap its return in a block. A numeric expression is an unsigned 32-bit integer literal, a previously bound numeric name, or a conditional expression with numeric alternatives. A test compares numeric expressions with `<`, `<=`, `>`, `>=`, `===` or `!==`. All values in this range are exact JavaScript numbers. Conditional arms have no effects. The compiler can therefore use Mid `select` even though JavaScript evaluates only one arm.

The compiler conservatively computes an interval for every numeric expression. A constant gives a singleton, weight gives its full unsigned domain and a conditional takes the union's enclosing interval. Every returned value must be provably positive and no greater than the target's default slice, 20,000,000 ns. This bounds the policy by the default refill quantum in the selected kernel and avoids treating zero as a special request. The first analysis does not refine intervals along guards. For example, return a constant selected by comparing weight, rather than returning weight itself. Diagnostics point at the offending source coordinate and name the unsupported construct or unproven range.

## Compiler path

1. Parse with Acorn, as `apps/js/src/front/generate.ts` already does. Keep a small checked frontend in `apps/scx`. Compiling through Ign and TJS would bring dynamic calls, speculative exits and the JS heap into a callback that requires none of them. A standalone text template interpolating JS expressions would bypass semantic checks.
2. Use `packages/mid/src/program.ts` to declare `(i32) → i32`. Translate guards into a right-associated selection of the first matching return. Emit unsigned Mid comparisons and validate the result with the toolkit SSA verifier. Preserve the unmodified program for inspection. A full control-flow frontend becomes useful when operations have effects.
3. Lower that Mid subset to a static inline C function for Clang's BPF target. Emit each SSA result once, generating names from ordinals. No source identifier or arbitrary source text enters generated C. A direct instruction encoder would also need ELF, symbol relocations and BTF support before a callback can be loaded. Clang already supplies these. Keep this first emitter with the application until a second consumer demonstrates the right public backend interface.
4. Bind the function to an enqueue callback in a constant kernel-specific translation unit. Use the target kernel's generated `vmlinux.h` and libbpf's BPF program definition. Read the task weight, retain the incoming flags and call `scx_bpf_dsq_insert` once. Kernel pointers stay in the callback. In `packages/mid/src/ir.ts` the existing `ptr` is a 32-bit linear address. Treating a task pointer as that address would lose its meaning. Use a separate target representation when a policy really needs pointers.
5. The command writes inspectable source or a relocatable BPF ELF object. Loading and attaching are separate operations. Only the isolated test guest attaches, with `SCX_OPS_SWITCH_PARTIAL`. The loader must prove that an opted-in task triggered the generated callback, then detach. Compilation requires no privileged operation.

## Target and measurements

The initial target is little-endian x86-64 Ubuntu Linux 6.17.0-42-generic. Its BTF describes `enqueue(struct task_struct *, u64)`, the four-parameter void insertion kfunc, an unsigned 32-bit weight and the flags used here. The [kernel scheduler guide](https://docs.kernel.org/scheduler/sched-ext.html) documents partial switching and the lack of a stable scheduler ABI. [The target kernel source](https://github.com/torvalds/linux/blob/v6.17/kernel/sched/ext.c) specifies the callbacks. Keep the experiment tied to this target until another version is exercised.

The host is Linux 6.8.0-155-generic without `/sys/kernel/sched_ext`. Clang 18.1.3 emitted six BPF instructions for a standalone signed integer predicate. That proves target availability only. The actual compiler must implement unsigned comparisons. The guest kernel came from the Ubuntu package `linux-image-6.17.0-42-generic`, SHA-256 `f8d0827ec4b65c5ced46a02d13912346779744d29ff2b4d3ff7636bd7cdec717`. Extract it into temporary storage. A networkless QEMU guest can run with software emulation on this machine.

## Evidence required

- Compare trusted example functions under Node against interpreted Mid at comparison boundaries, the sign bit and the largest unsigned input. Check the emitted C with a host compiler. Never evaluate arbitrary policy source in the CLI.
- Check missing returns, unsupported calls, non-integer inputs in source, bad bindings and invalid slices. Inspect the ELF section, disassembly, kfunc relocation and BTF in the generated object.
- Load the exact object in the guest through libbpf. Record kernel acceptance, scheduler registration, a task's observed weight and selected slice, and successful detach. Report a failed guest check separately from compilation.
- Use gated for every project check. Keep target-specific tools and guest data in the ticket configuration. Do not attach on the host.

## Later

- CPU selection, extra queues and dispatch need a larger policy API with explicit effects.
- Maps, persistent per-task state and time accounting need their own lifetime and concurrency design.
- A reusable eBPF target and workbench panel need a second client and evidence about pointer handling.
- Other kernels and a production loader require tested ABI selection and deployment controls.
