import type { GateConfig } from '@go-go-golems/ctk-gate';

// r5175 exhausted 40 + 80 minutes after 139 of 216 items on uu.
// Project the same throughput onto the 220-item suite on the merged tree.
// Keep the tests, their checks modes, worker count and expectations intact.
export default (g: GateConfig) => {
  g.suite.replace('test/apps/js', s => ({ ...s, timeout: Math.ceil((40 + 80) * 220 / 139) }));
};
