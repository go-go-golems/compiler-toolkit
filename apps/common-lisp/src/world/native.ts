import { Documented, tk } from '@go-go-golems/compiler-toolkit';
import { mid, type MidPlan, type MidProgram } from '@go-go-golems/ctk-mid';
import type { Backend, Executable, FormGraph, FormStages, Linkage, RegionEvent } from './backend.ts';
import { kernel, kernelLookup } from './kernel.ts';
import type { Specialize } from './native-abi.ts';
import { nativeFlow } from './native-flow.ts';
import { pack, publish } from './native-frame.ts';
import { lowerNative } from './native-mid.ts';
import { nativeSites, verifySites } from './native-sites.ts';
import { transferAt, transfers } from './native-transfer.ts';
import type { World } from './world.ts';

/** A trusted, synchronous leaf. Calls use only the requested prefix of the
 * supplied array. The target must release the view before returning. */
export type NativeLink = (program: MidProgram, words: readonly number[]) => {
  readonly bytes: number;
  invoke(index: number, frame: BigInt64Array): void;
  close(): void;
};

export class Native extends Documented<{ plan: string }> implements Backend {
  private readonly link: NativeLink;
  private selected: MidPlan = mid.standard;
  private select: Specialize = () => true;
  private observer?: (event: RegionEvent) => void;

  constructor(link: NativeLink) {
    super();
    this.link = link;
    this.doc(({ params }) => ({ summary: 'Compile resumable Lisp functions with the ' + params.plan + ' Mid plan.' }));
  }

  protected settings() { return { plan: this.selected.name }; }
  plan(plan: MidPlan) { this.selected = plan; return this; }
  /** Called during site selection, once per eligible optimization. */
  specialize(select: Specialize) { this.select = select; return this; }
  /** Called at runtime after publishing a request, before its machine effect. */
  observe(callback?: (event: RegionEvent) => void) { this.observer = callback; return this; }

  extend<N extends FormStages>(graph: FormGraph<N>, world: World, linkage?: Linkage) {
    const { selected, select } = this;
    const lookup = kernelLookup(world, linkage);
    const g = graph
      .node('kernel', ['core'], core => kernel(world, core))
      .node('flow', ['bytecode'], nativeFlow)
      .node('sites', ['flow', 'kernel'], (flow, proof) => nativeSites(flow, world, proof, select, lookup))
      .node('transfers', ['sites'], transfers)
      .node('mid', ['sites', 'kernel'], (sites, proof) => {
        const loops = tk.stage('cl.verify-sites', () => verifySites(sites, world, proof, lookup));
        return lowerNative(sites, world, selected, loops);
      });
    g.stages().get('kernel').doc({ summary: 'Prove an optional integer entry interval and its operator dependencies.' });
    g.stages().get('flow').doc({ summary: 'Resolve packet depths, active roots and control edges at each reachable instruction.' });
    g.stages().get('sites').doc({ summary: 'Choose guarded operations, prove calls within loops and assign activation lanes.' });
    g.stages().get('transfers').doc({ summary: 'Plan the exchange with generated code at each resumption.' });
    g.stages().get('mid').output('Resumable Mid').doc({ summary: 'Check the maps and compile every function to Mid.' });
    return g;
  }

  compile<N extends FormStages>(graph: FormGraph<N>, world: World, linkage: Linkage): Executable {
    const observe = this.observer;
    const g = this.extend(graph, world, linkage);
    const program = g.get('mid');
    const { functions } = g.get('sites');
    const entries = g.get('transfers');
    const words = functions.map(fn => fn.layout.words);
    const data = new BigInt64Array(words.reduce((a, b) => Math.max(a, b)));
    const target = this.link(program, words);
    return {
      bytes: target.bytes, observe, substitutable: !observe,
      resume(id, frame) {
        const fn = functions[id];
        const entry = transferAt(entries[id], frame);
        if ('immediate' in entry) return entry.immediate;
        const wordsIn = pack(world, linkage, fn.layout, entry.inputs, frame, data);
        target.invoke(id, data);
        return publish(world, fn, frame, data, wordsIn);
      },
      close: () => target.close(),
    };
  }
}

export function native(link: NativeLink) { return new Native(link); }
