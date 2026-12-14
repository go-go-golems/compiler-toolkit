import { emptySpec } from '@go-go-golems/ctk-workbench';

export function blankTypedProject(id: string) {
  const p = emptySpec(id);
  p.compile = { target: 'rv32', sources: ['main.typed'], trace: ['*'], options: {} };
  p.run.kind = 'typed';
  p.layout = 'lab';
  return p;
}
