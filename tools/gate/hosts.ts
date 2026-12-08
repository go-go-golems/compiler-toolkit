// hosts.ts — where suites run (README.md, "Hosts"). Each architecture a suite is checked on maps to one host of a
// run: x64 to uu, arm64 to bling; the quick tier runs on the laptop.
//
// - uu.local (AMD Ryzen 9 3950X, Ubuntu 22.04): tools/uu/README.md is the protocol. Everything in ~/ctk-uu; the env
//   file puts node on PATH, sets CTK_THIRD_PARTY and pins to the throughput CPUs. CPUs 12-15 and 28-31 are reserved
//   for timed runs. The gate's budget is the other 12 cores (CPUs 0-11 with their SMT siblings 16-27): a job runs on
//   as many whole cores as it is wide (both threads: the second takes its GC, compiler and worker threads), so an
//   agent keeps at most 12 jobs' worth busy. Two gate runs may share the host (the second starts on the other half of
//   the cores); a third waits. (Fixed halves of the cores gave a lone run 6 cores: apps/c's tests took 4 min 47 s;
//   the first threads of all 12 cores as one mask gave 10 min 10 s for the full tier, every job slowed by its own
//   helper threads.)
// - bling.local (NVIDIA GB10, AArch64): only ~/ctk-arm64, at most 4 cores (0-3, Cortex-A725), one gate at a time.
// - the laptop: in the worktree itself, at most 4 jobs, no timing.
//
// gated (tools/gated, CTK-029) reads the same hosts: uu has the `timing` resource and keeps other work to quietCores
// beside a timed run; bling is shared with the user's other projects, so the cores it may use follow its load.

import type { Arch, Host } from './types.ts';

export const HOSTS: Record<string, Host> = {
  laptop: {
    name: 'laptop',
    arch: 'x64',
    root: '~/.cache/ctk-gate',
    env: {},
    cores: ['0', '1', '2', '3'],
    slots: 1,
    copy: false,
  },
  uu: {
    name: 'uu',
    arch: 'x64',
    ssh: 'manuel@uu.local',
    root: '~/ctk-uu',
    envFile: '~/ctk-uu/env',
    env: { CTK_THIRD_PARTY: '~/ctk-uu/_third_party', CTK_NO_TIMING_WAIT: '1' },
    cores: Array.from({ length: 12 }, (_, c) => `${c},${c + 16}`),
    slots: 2,
    copy: true,
    thirdParty: '~/ctk-uu/_third_party',
    timing: true,
    // CTK-029 phase 5's calibration (ttmp/2026/12/07/CTK-029--*/scripts/02-quiet-calibration.sh): clang kernels on the
    // reserved CPU moved by no more than the machine's own drift (<= 2.7 %) beside 4 or 12 cores of gate work, the
    // torture corpus included. So all 12 of gated's cores may run beside a timed run; memory-heavy jobs still wait.
    quietCores: 12,
  },
  bling: {
    name: 'bling',
    arch: 'arm64',
    ssh: 'manuel@bling.local',
    root: '~/ctk-arm64',
    env: { CTK_THIRD_PARTY: '~/ctk-arm64/_third_party' },
    cores: ['0', '1', '2', '3'],
    slots: 1,
    copy: true,
    thirdParty: '~/ctk-arm64/_third_party',
    shared: true,
  },
};

/** the hosts of a tier: the laptop for quick; otherwise one per architecture */
export const TIER_HOSTS: Record<'quick' | 'remote', Partial<Record<Arch, string>>> = {
  quick: { x64: 'laptop' },
  remote: { x64: 'uu', arm64: 'bling' },
};
