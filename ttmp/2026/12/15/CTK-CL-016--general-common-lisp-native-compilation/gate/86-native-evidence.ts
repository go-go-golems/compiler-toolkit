// The combined correctness campaign. Timing is requested separately.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import prior from './85-prior.ts';
import probes from './56-probes.ts';
import transport from './57-transport.ts';
import native from './58-native.ts';
import window from './60-window.ts';
import flow from './61-flow-probe.ts';
import observe from './61-flow-observe.ts';
import mid from './62-mid-dispatch.ts';
import cases from './63-workloads.ts';
import paired from './64-paired.ts';

export default (g: GateConfig) => {
  for (const configure of [prior, probes, transport, native, window, flow, observe, mid, cases, paired]) configure(g);
};
