import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { IgnIR } from '../ir.ts';
import type { Profile } from '../profile.ts';
import { recordProfile } from '../profile-recorder.ts';
import { specializeWhole } from './plan.ts';
import { optimizerSession } from './optimize.ts';
import type { OptimizerInspection, OptimizerOptions } from './optimize.ts';
import { linkWhole } from './link.ts';

/** One graph per source editor. Recording executes trusted input on request.
 * The graph owns its caches. Consumers that edit Mid must clone linked.ir first. */
export function jsCompilation<S, E = undefined>(source: S, frontend: (source: S) => ModuleOf<IgnIR>, inspect: OptimizerInspection<E> & { allocated?: (kind: string, site?: object) => void } = {}) {
  const graph = tk.graph('ctk-js')
    .node('source', () => source)
    .node('ign', ['source'], frontend)
    .node('training', (): Profile | 'record' | undefined => undefined)
    .node('profile', ['ign', 'training'], (ign, training) => training === 'record' ? recordProfile(ign, { allocated: inspect.allocated }) : training)
    .node('specialized', ['ign', 'profile'], (ign, profile) => specializeWhole(ign, { profile }))
    .node('settings', (): OptimizerOptions => ({}))
    .node('optimizer', ['specialized'], plan => optimizerSession(plan, inspect))
    .node('experiment', ['optimizer', 'settings'], (run, options) => run(options))
    .node('optimized', ['experiment'], experiment => experiment.result)
    .node('linked', ['ign', 'optimized'], (ign, plan) => linkWhole(ign, plan, {}));
  graph.doc({ summary: 'Specialize JavaScript bytecode and link a Mid program on demand.' });
  graph.stages().get('ign').output('Ign').doc({ summary: 'Checked bytecode in SSA form.' });
  graph.stages().get('training').doc({ summary: 'Recording a profile executes the trusted input only when requested.' });
  graph.stages().get('linked').output('Mid').doc({ summary: 'Link the optimized functions to the JS runtime.' });
  graph.stages().get('specialized').doc({ summary: 'Representations, guards and generic resume blocks before optimization.' });
  graph.stages().get('optimized').output('TJS').doc({ summary: 'A private TJS copy after the selected passes.' });
  return graph;
}
