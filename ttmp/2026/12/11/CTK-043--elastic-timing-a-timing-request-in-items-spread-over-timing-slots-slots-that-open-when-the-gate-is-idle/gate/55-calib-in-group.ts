// 55-calib-in-group.ts — CTK-043 calibration C1 (scripts/01-calib-in-group.sh): the timing family's command replaced by
// the calibration, so that it runs as a gated `timing` request on a timing CPU whose L3 group gated keeps idle. Linked
// only for the calibration (`npm run gate -- link …`, then `unlink`); never merged.

import type { GateConfig } from '@go-go-golems/ctk-gate';

const SCRIPT = 'ttmp/2026/12/11/CTK-043--elastic-timing-a-timing-request-in-items-spread-over-timing-slots-slots-that-open-when-the-gate-is-idle/scripts/01-calib-in-group.sh';

export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t,
    argv: ['bash', SCRIPT, '{label}', '{commit}', '{work}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.md', '{label}.state.txt'], to: 'tools/bench/out/results' },
  }));
};
