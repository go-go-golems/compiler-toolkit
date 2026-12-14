import { tk, type Pipeline } from '@go-go-golems/compiler-toolkit';
import { parse } from './parse.ts';
import { check } from './check.ts';
import { ir, lower, mapObjects, verify } from './ir.ts';
import { schedule } from './stack.ts';
import { assemble, listing } from './layout.ts';

const baseline = tk.pipeline('baseline', ir).doc({ summary: 'Emit verified Yul words without optional passes.' }).seal();
const standard = baseline.derive('standard')
  .step('fold', tk.std.fold)
  .step('dce', tk.std.dce)
  .doc({ summary: 'Fold pure words, then remove unused pure values.' }).seal();

function compiler(source: string, plan: Pipeline = standard) {
  const g = tk.graph('Yul to Cancun')
    .doc({ summary: 'Compile a strict Yul block or object to executable EVM bytecode.' })
    .node('source', () => source)
    .node('plan', () => plan)
    .node('syntax', ['source'], parse)
    .node('checked', ['syntax'], check)
    .node('ir', ['checked'], tree => mapObjects(tree, lower))
    .node('optimized', ['ir', 'plan'], (tree, p) => mapObjects(tree, m => verify(m.clone().apply(p))))
    .node('stack', ['optimized'], tree => mapObjects(tree, schedule))
    .node('layout', ['stack'], assemble)
    .node('listing', ['layout'], listing)
    .node('bytecode', ['layout'], image => image.bytes);

  const stages = g.stages();
  stages.get('source').doc({ summary: 'Strict Yul text, including any nested data and objects.' });
  stages.get('plan').doc({ summary: 'A toolkit pipeline. Set the input again after editing a derived plan.' });
  stages.get('syntax').output('Syntax').doc({ summary: 'Parse blocks and expressions with line and column positions.' });
  stages.get('checked').output('Bindings').doc({ summary: 'Resolve variables, signatures and data references.' });
  stages.get('ir').output('Word SSA').doc({ summary: 'Build and verify one toolkit module per object.' });
  stages.get('optimized').output('Optimized SSA').doc({ summary: 'Run the selected plan on a copy and verify the result.' });
  stages.get('stack').output('Stack instructions').doc({ summary: 'Schedule stack shuffles, branches and internal calls.' });
  stages.get('layout').output('Image').doc({ summary: 'Resolve jump targets and data relative to each object.' });
  stages.get('listing').output('Listing').doc({ summary: 'Inspect the image at absolute byte offsets with Yul positions.' });
  stages.get('bytecode').output('Bytecode').doc({ summary: 'Read the root object as executable Cancun bytes.' });
  return g;
}

export const evm = { compiler, ir, baseline, standard };
