// Link this file by itself, in a separate request from the normal matrix.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { NODE } from '#gate/lib.ts';
import observe from '../../../../15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts';
import { registryArgs, registryInputs, scripts } from '../../../../15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts';

const stack = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/01-stack.mjs';
export default (g: GateConfig) => {
  observe(g);
  g.suite.replace('cl/rt-native', suite => ({
    ...suite, what: 'Observe RT with one page of native stack frames, recording coverage by name',
    argv: [...NODE, stack, 'all', ...registryArgs],
    inputs: { ...suite.inputs, paths: [...registryInputs, scripts + '03-*', stack] },
  }));
};
