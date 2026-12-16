import type { GateConfig } from '@go-go-golems/ctk-gate';
import { experiment } from './70-pressure.ts';

// Historical negative controls. Link only with the preimplementation compiler.
export default (g: GateConfig) => {
  experiment(g, 'before', '03-before',
    'Contrast full live data with the measured recovery space on the unmodified runtime', ['02-demand.lisp']);
  experiment(g, 'literal', '04-reader', 'Check how READ classifies a valid integer that cannot fit');
};
