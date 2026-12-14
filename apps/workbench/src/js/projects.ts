import { emptySpec } from '@go-go-golems/ctk-workbench';
import type { ProjectSpec } from '@go-go-golems/ctk-workbench';

export function blankJSProject(id: string): ProjectSpec {
  const p = emptySpec(id);
  p.compile = { target: 'bytecode', sources: ['main.js'], trace: ['*'], options: { mode: 'body' } };
  p.run.kind = 'ign';
  return p;
}

export const isSource = (path: string) => !path.toLowerCase().endsWith('.md');
