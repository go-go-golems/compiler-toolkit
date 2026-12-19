import type { GateConfig } from '@go-go-golems/ctk-gate';
import scanner, { study } from './83-service-heap.ts';

// Link just this file. Check both policies with the same worker, then
// replace the timing command with the charged preparation experiment.
export default (g: GateConfig) => {
  scanner(g);
  study(g, '53');
};
