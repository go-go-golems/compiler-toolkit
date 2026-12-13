import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { IgnIR } from '../ir.ts';
import type { Profile } from '../profile.ts';
import { recordProfile } from '../profile-recorder.ts';
import { specializeWhole } from './plan.ts';
import { optimizeTjs } from './optimize.ts';
import type { OptimizerOptions } from './optimize.ts';
import { linkWhole } from './link.ts';

/** One graph per source editor. Recording executes trusted input on request.
 * The graph owns its caches. Consumers that edit Mid must clone linked.ir first. */
export function jsCompilation<S>(source: S, frontend: (source: S) => ModuleOf<IgnIR>) {
  const graph = tk.graph('ctk-js')
    .node('source', () => source)
    .node('ign', ['source'], frontend)
    .node('training', (): Profile | 'record' | undefined => undefined)
    .node('profile', ['ign', 'training'], (ign, training) => training === 'record' ? recordProfile(ign) : training)
    .node('specialized', ['ign', 'profile'], (ign, profile) => specializeWhole(ign, { profile }))
    .node('settings', (): OptimizerOptions => ({}))
    .node('optimized', ['specialized', 'settings'], (plan, options) =>
      optimizeTjs({ ...plan, tjs: plan.tjs.clone() }, options))
    .node('linked', ['ign', 'optimized'], (ign, plan) => linkWhole(ign, plan, {}));
  graph.stageNamed('specialized').doc({ summary: 'Representations, guards and generic resume blocks before optimization.' });
  graph.stageNamed('optimized').doc({ summary: 'A private TJS copy after the selected passes.' });
  return graph;
}
