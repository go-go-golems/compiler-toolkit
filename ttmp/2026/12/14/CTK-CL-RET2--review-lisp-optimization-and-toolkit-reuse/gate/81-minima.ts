import type { GateConfig } from '@go-go-golems/ctk-gate';
import { at } from '#gate/lib.ts';

// Measured in RET2/sources/ret2-integration.txt and scalar-closed.txt.
export default (g: GateConfig) => {
  for (const [name, count] of [['test/apps/common-lisp', 230], ['test/packages/run', 12]] as const) {
    g.suite.replace(name, s => ({ ...s, expect: { 'checks-off': at(count), 'checks-on': at(count) } }));
  }
};
