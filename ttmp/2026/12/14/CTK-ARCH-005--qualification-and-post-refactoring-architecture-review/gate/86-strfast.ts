import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'task/strfast';
  g.suite({
    name, what: 'Isolate native strfast with a collection at every allocation',
    cwd:'apps/js', argv:['env','CTK_JS_GC_PROGRAMS=strfast', ...NODE, '--test','test/stress/gc-native-3.test.ts'],
    report:'exit', arch:['x64'], jobs:1, minutes:20, timeout:25,
    workspaces:['apps/js'], inputs:{tools:NATIVE_TOOLS}, expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:'Reproduce j6757 without other corpus cases'});
};
