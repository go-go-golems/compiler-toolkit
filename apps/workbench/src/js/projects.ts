import { emptySpec } from '@go-go-golems/ctk-workbench';
import type { BuiltinProject, ProjectSpec } from '@go-go-golems/ctk-workbench';

export const modes = {
  body: 'Function body · return a result from the entry file',
  script: 'Script · use script scope and disallow a top-level return',
  modules: 'Modules · link imports against project files and show entry exports',
};

export function blankJSProject(id: string): ProjectSpec {
  const p = emptySpec(id);
  p.compile = { target: 'bytecode', sources: ['main.js'], trace: ['*'], options: { mode: 'body' } };
  p.run.kind = 'ign';
  return p;
}

export const isSource = (path: string) => !path.toLowerCase().endsWith('.md');

interface PackedExample {
  spec: ProjectSpec;
  size: BuiltinProject['size'];
  files: Record<string, string>;
}

export function examples(index: PackedExample[]): BuiltinProject[] {
  return index.map(({ spec, size, files }) => ({ spec, size, files: async () => ({ ...files }) }));
}
