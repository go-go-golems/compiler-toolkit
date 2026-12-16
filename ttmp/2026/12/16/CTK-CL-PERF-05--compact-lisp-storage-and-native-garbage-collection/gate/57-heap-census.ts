import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';

export default (g: GateConfig) => {
  const name='cl/heap-census', what='Check object and word conservation on CL-016 by allocation kind';
  const script='ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/scripts/10-census.mjs';
  const program='ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp';
  g.suite({
    name,what,cwd:'.',report:'exit',workspaces,argv:[...NODE,script],
    inputs:{paths:[script,program], tools:NATIVE_TOOLS, npm:true},
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:10,tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
