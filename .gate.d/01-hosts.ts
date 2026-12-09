// 01-hosts.ts — where this repository's suites run, and where gated runs (README.md of tools/gate, "Hosts").
//
// - uu.local (AMD Ryzen 9 3950X, Ubuntu 22.04): tools/uu/README.md is the protocol. Everything in ~/ctk-uu; the env
//   file puts node on PATH, sets CTK_THIRD_PARTY and pins what is started by hand to CPUs 0-7 and 16-23. The gate's
//   budget is all 16 cores (CPUs 0-15 with their SMT siblings 16-31), less 4 for each timed run while it runs: a timed
//   run holds the L3 group of its CPU (15: cores 12-15; 11: cores 8-11, CTK-042). Jobs are charged what they were
//   measured to use and float over the gate's CPUs (CTK-040). gated's server runs here, and starts bling's executor
//   over ssh.
// - bling.local (NVIDIA GB10, AArch64): only ~/ctk-arm64, at most 4 cores (0-3, Cortex-A725). Shared with the user's
//   other projects, so the cores gated may use follow its load.
// - the laptop: `--here` runs a request on this machine, at most 4 jobs, no timing.

import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.host({
    name: 'laptop',
    arch: 'x64',
    root: '~/.cache/ctk-gate',
    env: {},
    cores: ['0', '1', '2', '3'],
  });
  g.host({
    name: 'uu',
    arch: 'x64',
    ssh: 'manuel@uu.local',
    root: '~/ctk-uu',
    envFile: '~/ctk-uu/env',
    env: { CTK_THIRD_PARTY: '~/ctk-uu/_third_party', CTK_NO_TIMING_WAIT: '1' },
    // all four L3 groups; the last two are a timed run's while it runs (timing.holds)
    cores: Array.from({ length: 16 }, (_, c) => `${c},${c + 16}`),
    thirdParty: '~/ctk-uu/_third_party',
    // CTK-042: two timed runs at once, each on a CPU of its own L3 group (CPU 15: cores 12-15; CPU 11: cores 8-11),
    // tools/uu/timed.sh taking the first whose lock is free. A run holds its group's 4 cores while it runs, and only
    // then: the user, 2026-12-09, "block a timing cpu only when a timing job is scheduled"
    timing: { cpus: [15, 11], holds: 4 },
    // CTK-029 phase 5's calibration (ttmp/2026/12/07/CTK-029--*/scripts/02-quiet-calibration.sh): clang kernels on the
    // reserved CPU moved by no more than the machine's own drift (<= 2.7 %) beside 4 or 12 cores of gate work, the
    // torture corpus included. So all of gated's cores may run beside a timed run; memory-heavy jobs still wait.
    quietCores: 16,
  });
  g.host({
    name: 'bling',
    arch: 'arm64',
    ssh: 'manuel@bling.local',
    root: '~/ctk-arm64',
    env: { CTK_THIRD_PARTY: '~/ctk-arm64/_third_party' },
    cores: ['0', '1', '2', '3'],
    thirdParty: '~/ctk-arm64/_third_party',
    shared: true,
  });
  // gated: the server on uu, scheduling on uu and bling; uu reaches bling with a key of its own (~/.ssh/id_ed25519_gated,
  // which bling accepts only from uu's address, with `restrict`), so the server starts bling's executor itself
  g.server({ host: 'uu', hosts: ['uu', 'bling'], sshHosts: ['bling'], dir: '~/ctk-uu/gated', socket: '/home/manuel/ctk-uu/gated/gated.sock' });
};
