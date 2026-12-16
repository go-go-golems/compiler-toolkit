import type { GateConfig } from '@go-go-golems/ctk-gate';

// In r7739 a single x64 job made progress through both attempts but
// exhausted 40 and 80 minutes. Give a run the combined measured budget.
// Scheduling only. Keep every item, expectation, executable and input.
export default (g: GateConfig) => {
  g.suite.replace('test/apps/js', suite => ({ ...suite, timeout: 40 + 80 }));
};
