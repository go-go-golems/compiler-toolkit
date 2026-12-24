# Seed

Run `make -C os/seed run` at repository root with GNU make, GCC capable of producing freestanding i386 objects, GNU ld, grub-file and qemu-system-x86_64. The loader starts the ELF directly. Success prints `SEED PASS` and make returns zero. The kernel polls COM1 and terminates via QEMU's isa-debug-exit device.

The producer and consumer execute immutable word programs, one instruction per turn. Only the kernel can interpret a task-local slot as a channel pointer. B receives 42, A lacks receive permission, B revokes the endpoint, and A can no longer send. B's final instruction names an absent slot. The guest has no host libraries, paging, user mode, or physical board support. Native code in this image is trusted.

Read the [intern guide](../../ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel/design-doc/01-seed-intern-guide.md) and [implementation diary](../../ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel/log/01-implementation-diary.md).
