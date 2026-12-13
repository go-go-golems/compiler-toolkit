import { memoryKV, OpenProject, ProjectStore } from '@go-go-golems/ctk-workbench';
import type { Workbench } from '@go-go-golems/ctk-workbench/page';
import { decodeCapture } from './decode.ts';
import { blankJSProject } from './projects.ts';
import { nativeNames } from './targets.ts';

// The largest example, stack with a profile, is about 25 MB. Most of it is the lineage of each value at each step.
export async function openTrace(wb: Workbench, file: File) {
  if (file.size > 64 * 1024 * 1024) throw Error('Trace exceeds 64 MiB. Capture fewer functions with --fn.');
  const c = decodeCapture(await file.text());
  const spec = blankJSProject(':trace');
  spec.title = 'Read-only · ' + c.file + ' · ' + nativeNames[c.target];
  spec.run.kind = '';
  const trace = Object.keys(c.assembly.trace.functions).filter(fn => c.summary.trace.functions[fn]?.length);
  spec.compile = { sources: [c.file], target: c.target, trace, optimize: c.optimize, options: { mode: c.mode, train: c.train, maxCallee: c.maxCallee, eliminateLoads: c.eliminateLoads } };
  spec.focus = { file: c.file, fn: trace.find(f => f !== 'main') ?? trace[0] };
  const store = new ProjectStore([], memoryKV(), blankJSProject);
  const project = new OpenProject(store, spec, new Map([[c.file, c.source]]), false, { id: spec.id, base: null, spec: {}, files: {} });
  wb.inspect(project, c.summary, [c.bytecode, c.assembly]);
}
