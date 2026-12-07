// hosts.ts — where suites run (README.md, "Hosts"). Each architecture a suite is checked on maps to one host of a
// run: x64 to uu, arm64 to bling; the quick tier runs on the laptop.
//
// - uu.local (AMD Ryzen 9 3950X, Ubuntu 22.04): tools/uu/README.md is the protocol. Everything in ~/ctk-uu; the env
//   file puts node on PATH, sets CTK_THIRD_PARTY and pins to the throughput CPUs. CPUs 12-15 and 28-31 are reserved
//   for timed runs. The gate's two slots are the first and the second hardware thread of the 12 other cores (CPUs
//   0-11 and their SMT siblings 16-27), 12 CPUs each: one gate run alone has 12 whole cores, two at once share them
//   thread by thread, and a third waits. (Halves of the cores, 0-5+16-21 and 6-11+22-27, gave a lone run only 6
//   cores: apps/c's tests took 4 min 47 s there against 2 min 33 s on the whole machine.)
// - bling.local (NVIDIA GB10, AArch64): only ~/ctk-arm64, at most 4 cores (0-3, Cortex-A725), one gate at a time.
// - the laptop: in the worktree itself, at most 4 jobs, no timing.

import type { Arch, Host } from './types.ts';

export const HOSTS: Record<string, Host> = {
  laptop: {
    name: 'laptop',
    arch: 'x64',
    root: '~/.cache/ctk-gate',
    env: {},
    jobs: 4,
    slots: ['0-3'],
    copy: false,
  },
  uu: {
    name: 'uu',
    arch: 'x64',
    ssh: 'manuel@uu.local',
    root: '~/ctk-uu',
    envFile: '~/ctk-uu/env',
    env: { CTK_THIRD_PARTY: '~/ctk-uu/_third_party', CTK_NO_TIMING_WAIT: '1' },
    jobs: 12,
    slots: ['0-11', '16-27'],
    copy: true,
    thirdParty: '~/ctk-uu/_third_party',
  },
  bling: {
    name: 'bling',
    arch: 'arm64',
    ssh: 'manuel@bling.local',
    root: '~/ctk-arm64',
    env: { CTK_THIRD_PARTY: '~/ctk-arm64/_third_party' },
    jobs: 4,
    slots: ['0-3'],
    copy: true,
    thirdParty: '~/ctk-arm64/_third_party',
  },
};

/** the hosts of a tier: the laptop for quick; otherwise one per architecture */
export const TIER_HOSTS: Record<'quick' | 'remote', Partial<Record<Arch, string>>> = {
  quick: { x64: 'laptop' },
  remote: { x64: 'uu', arm64: 'bling' },
};
