import { tk } from '@go-go-golems/compiler-toolkit';
import { read } from '../reader.ts';
import { expand } from '../expand.ts';
import { verify } from './languages.ts';
import { normalizeSequences, nameOperands, namePredicates } from './passes.ts';

/** All four outputs are legal inputs to the ordinary Scheme lowerer. */
export function experiment(source: string, file = '<input>', modules?: ReadonlyMap<string, string>) {
  return tk.graph('scheme-nanopass')
    .node('forms', () => read(source, file))
    .node('L0', ['forms'], forms => verify('L0', expand(forms, modules)))
    .node('L1', ['L0'], normalizeSequences)
    .node('L2', ['L1'], namePredicates)
    .node('L3', ['L2'], nameOperands);
}
