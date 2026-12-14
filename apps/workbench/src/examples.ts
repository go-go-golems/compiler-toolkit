import type { BuiltinProject, ProjectSpec } from '@go-go-golems/ctk-workbench';

interface PackedExample {
  spec: ProjectSpec;
  size: BuiltinProject['size'];
  files: Record<string, string>;
}

export function examples(index: PackedExample[]): BuiltinProject[] {
  return index.map(({ spec, size, files }) => ({ spec, size, files: async () => ({ ...files }) }));
}
