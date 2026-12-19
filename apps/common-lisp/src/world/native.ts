import { Documented, tk } from '@go-go-golems/compiler-toolkit';
import { linkWindows, type NativeWindow, type WindowLink } from '@go-go-golems/ctk-run';
import { mid, type MidPlan } from '@go-go-golems/ctk-mid';
import type { GroupBackend, Executable, FormGraph, FormStages, Linkage, RegionEvent } from './backend.ts';
import { kernel, kernelLookup } from './kernel.ts';
import type { FunctionSites, Specialize } from './native-abi.ts';
import { nativeFlow } from './native-flow.ts';
import { pack, publish } from './native-frame.ts';
import { lowerNative } from './native-mid.ts';
import { nativeSites, verifySites } from './native-sites.ts';
import { packStack, planStacks, type StackLayout } from './native-stack.ts';
import { runStack, windows } from './native-continuation.ts';
import { transferAt, transfers } from './native-transfer.ts';
import type { World } from './world.ts';

/** A trusted, synchronous leaf. Calls use only the requested prefix of the
 * supplied array. The target must release the view before returning. */
export type NativeLink = WindowLink;

// Keep the binding outside the graph builder. A surviving member must not
// retain its siblings' graphs, compiler input or scratch allocations.
function bind(world: World, linkage: Linkage, functions: readonly FunctionSites[],
    entries: ReturnType<typeof transfers>, layouts: (StackLayout | undefined)[], data: BigInt64Array, target: NativeWindow,
    observe?: (event: RegionEvent) => void): Executable {
  const binding = { layouts, data, target };
  const executable: Executable = {
    bytes: target.bytes, observe, substitutable: !observe,
    resume(id, frame) {
      const fn = functions[id];
      const entry = transferAt(entries[id], frame);
      const layout = layouts[id];
      if (layout) {
        const count = packStack(layout, world, linkage, frame, data, layout.budget);
        if (count !== undefined) return runStack(world, linkage, binding, layout, count);
      }
      if ('immediate' in entry) return entry.immediate;
      const wordsIn = pack(world, linkage, fn.layout, entry.inputs, frame, data);
      target.invoke(id, data);
      return publish(world, fn, frame, data, wordsIn);
    },
    close: () => target.close(),
  };
  if (layouts.some(Boolean)) windows.set(executable, binding);
  return executable;
}

export class Native extends Documented<{ plan: string; stack: number }> implements GroupBackend {
  private readonly link: NativeLink;
  private selected: MidPlan = mid.standard;
  private select: Specialize = () => true;
  private budget = 0;
  private observer?: (event: RegionEvent) => void;

  constructor(link: NativeLink) {
    super();
    this.link = link;
    this.doc(({ params }) => ({ summary: 'Compile resumable Lisp functions with the ' + params.plan + ' Mid plan.'
      + (params.stack ? ' Up to ' + params.stack + ' words for native calls.' : '') }));
  }

  protected settings() { return { plan: this.selected.name, stack: this.budget }; }
  plan(plan: MidPlan) { this.selected = plan; return this; }
  /** Permit nested calls in a private frame array. Zero or a region observer disables it. */
  stack(words: number) {
    if (!Number.isSafeInteger(words) || words < 0 || words > 2 ** 32 / BigInt64Array.BYTES_PER_ELEMENT)
      throw Error('native stack budget must fit the wasm32 address space');
    this.budget = words;
    return this;
  }
  /** Called during site selection, once per eligible optimization. */
  specialize(select: Specialize) { this.select = select; return this; }
  /** Called at runtime after publishing a request, before its machine effect. */
  observe(callback?: (event: RegionEvent) => void) { this.observer = callback; return this; }

  extend<N extends FormStages>(graph: FormGraph<N>, world: World, linkage?: Linkage) {
    const { selected, select } = this;
    const budget = this.observer ? 0 : this.budget;
    const lookup = kernelLookup(world, linkage);
    const g = graph
      .node('kernel', ['core'], core => kernel(world, core))
      .node('flow', ['bytecode'], nativeFlow)
      .node('sites', ['flow', 'kernel'], (flow, proof) => nativeSites(flow, world, proof, select, lookup))
      .node('transfers', ['sites'], transfers)
      .node('verified', ['sites', 'kernel'], (sites, proof) => ({
        sites, loops: tk.stage('cl.verify-sites', () => verifySites(sites, world, proof, lookup)),
        stacks: planStacks(sites, world, linkage, budget, select),
      }))
      .node('mid', ['verified'], unit => lowerNative([unit], world, selected));
    g.stages().get('kernel').doc({ summary: 'Prove an optional integer entry interval and its operator dependencies.' });
    g.stages().get('flow').doc({ summary: 'Resolve packet depths, active roots and control edges at each reachable instruction.' });
    g.stages().get('sites').doc({ summary: 'Choose guarded operations, prove calls within loops and assign activation lanes.' });
    g.stages().get('transfers').doc({ summary: 'Plan the exchange with generated code at each resumption.' });
    g.stages().get('verified').doc({ summary: 'Check the site, loop and dependency maps before lowering.' });
    g.stages().get('mid').output('Resumable Mid').doc({ summary: 'Check the maps and compile every function to Mid.' });
    return g;
  }

  compile<N extends FormStages>(graph: FormGraph<N>, world: World, linkage: Linkage): Executable {
    return this.compileGroup([graph], world, linkage)[0];
  }

  compileGroup<N extends FormStages>(graphs: readonly FormGraph<N>[], world: World, linkage: Linkage): Executable[] {
    const { observer, selected } = this;
    const stages = graphs.map(graph => this.extend(graph, world, linkage));
    const program = stages.length === 1 ? stages[0].get('mid') :
      tk.stage('cl.group-mid', () => lowerNative(stages.map(g => g.get('verified')), world, selected));
    const bindings = stages.map(g => {
      const { functions } = g.get('sites');
      const { stacks } = g.get('verified');
      const layouts = functions.map(fn => stacks.get(fn.id)?.layout);
      const words = functions.map(fn => layouts[fn.id]?.words ?? fn.layout.words);
      const data = new BigInt64Array(words.reduce((a, b) => Math.max(a, b)));
      return { functions, entries: g.get('transfers'), layouts, words, data };
    });
    const targets = linkWindows(this.link, program, bindings.map(b => b.words));
    return bindings.map(({ functions, entries, layouts, data }, i) =>
      bind(world, linkage, functions, entries, layouts, data, targets[i], observer));
  }
}

export function native(link: NativeLink) { return new Native(link); }
