// 56-calib-across-slots.ts — CTK-043 calibration C2 (scripts/04-calib-across-slots.sh): the timing family's list, build
// and measure commands replaced by the calibration's, so that its repetitions run as a gated `timing` request spread
// over uu's timing slots. Linked only for the calibration (`npm run gate -- link …`, then `unlink`); never merged.

import type { GateConfig } from '@go-go-golems/ctk-gate';

const SCRIPT = 'ttmp/2026/12/11/CTK-043--elastic-timing-a-timing-request-in-items-spread-over-timing-slots-slots-that-open-when-the-gate-is-idle/scripts/04-calib-across-slots.sh';

export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t,
    minutes: 4,
    list: ['bash', SCRIPT, 'items', '{args}'],
    build: { argv: ['bash', SCRIPT, 'build', '{label}-{tree}'], jobs: 1, minutes: 3, timeout: 30 },
    argv: ['bash', SCRIPT, 'measure', '{label}', '{commit}', '{label}-{tree}', '{item}'],
    results: { dir: 'ctk-uu/results', files: [], to: 'tools/bench/out/results' },
  }));
};
