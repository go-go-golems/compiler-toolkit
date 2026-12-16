import type { GateConfig } from '@go-go-golems/ctk-gate';
import { experiment } from './70-pressure.ts';

export default (g: GateConfig) => {
  experiment(g, 'owners', '11-owners', 'Count live runtime root registrations and per-call turnover on return and failure');
};
