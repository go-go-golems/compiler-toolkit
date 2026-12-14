import { tk } from '@go-go-golems/compiler-toolkit';
import { read } from '../reader.ts';
import { expand } from '../expand.ts';
import { verify } from './languages.ts';
import { normalizeSequences, nameOperands, namePredicates } from './passes.ts';

/** The shared frontend. Each checked Core can also be lowered independently. */
export function experiment(source: string, file = '<input>', modules?: ReadonlyMap<string, string>) {
  const g = tk.graph('scheme')
    .doc({ summary: 'Expand a closed Scheme program and inspect its checked Core transformations.' })
    .node('source', () => source)
    .node('file', () => file)
    .node('modules', () => modules)
    .node('forms', ['source', 'file'], read)
    .node('expanded', ['forms', 'modules'], expand)
    .node('L0', ['expanded'], core => verify('L0', core))
    .node('L1', ['L0'], normalizeSequences)
    .node('L2', ['L1'], namePredicates)
    .node('L3', ['L2'], nameOperands);
  g.stages().get('source').doc({ summary: 'Closed Scheme source, including any initial import form.' });
  g.stages().get('file').doc({ summary: 'Source name used to locate forms and diagnostics.' });
  g.stages().get('modules').doc({ summary: 'Additional library sources keyed by space-separated library names.' });
  g.stages().get('forms').doc({ summary: 'Read datums with source positions before expanding imports.' });
  g.stages().get('expanded').doc({ summary: 'Expand macros, resolve bindings and plan closure captures.' });
  g.stages().get('L0').doc({ summary: 'Check lexical scope, binding identity and procedure references.' });
  g.stages().get('L1').doc({ summary: 'Flatten sequences and remove singleton sequences.' });
  g.stages().get('L2').doc({ summary: 'Name computed conditions so each predicate is atomic.' });
  g.stages().get('L3').doc({ summary: 'Name operators and operands in evaluation order while retaining known callees.' });
  return g;
}
