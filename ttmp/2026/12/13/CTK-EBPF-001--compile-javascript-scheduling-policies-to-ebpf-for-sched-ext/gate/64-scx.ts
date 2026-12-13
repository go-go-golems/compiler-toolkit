import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext';
export default (g: GateConfig) => {
  const name = 'scx-linux-6.17.0-42';
  g.dataPins(() => ({ [name]: 'f8d0827ec4b65c5ced46a02d13912346779744d29ff2b4d3ff7636bd7cdec717' }));
  g.fetch({ name, what: 'Ubuntu guest kernel and BTF for sched_ext', argv: ['bash', ticket + '/scripts/fetch.sh'] });
  g.suite({
    name: 'scx/guest', what: 'Load and run the weighted JS scheduler in an isolated Linux 6.17 guest',
    cwd: '.', argv: ['bash', ticket + '/scripts/guest.sh', '{thirdParty}/' + name],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/scx'], fetch: [name],
    inputs: { paths: [ticket + '/scripts/**'], tools: ['node', 'cc', 'clang'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['scx/guest'], when: 'reached', strength: 'required', why: 'Exercise a sched_ext policy in the guest' });
};
