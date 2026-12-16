import type { GateConfig } from '@go-go-golems/ctk-gate';
import { experiment, scripts } from './70-pressure.ts';

// Historical negative control. Link only with the preimplementation compiler.
export default (g: GateConfig) => {
  experiment(g, 'before', '03-before',
    'Contrast full live data with the measured recovery space on the unmodified runtime', [scripts + '02-demand.lisp']);
};
