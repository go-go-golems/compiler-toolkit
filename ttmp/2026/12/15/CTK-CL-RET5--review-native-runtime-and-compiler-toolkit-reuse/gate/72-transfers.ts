import type { GateConfig } from '@go-go-golems/ctk-gate';
import native from '../../CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts';
import observe from '../../CTK-CL-016--general-common-lisp-native-compilation/gate/61-flow-observe.ts';
import cases from '../../CTK-CL-016--general-common-lisp-native-compilation/gate/63-workloads.ts';
import paired from '../../CTK-CL-016--general-common-lisp-native-compilation/gate/64-paired.ts';
import boundaries from './65-boundaries.ts';

export default (g: GateConfig) => {
  for (const configure of [native, observe, cases, paired, boundaries]) configure(g);
};
