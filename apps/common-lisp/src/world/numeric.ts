import { Documented } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidProgram } from '@go-go-golems/ctk-mid';
import type { Backend, Executable, FormGraph, FormStages } from './backend.ts';
import type { Word } from './heap.ts';
import { kernel, lowerKernel } from './kernel.ts';
import type { World } from './world.ts';

export type NumericLink = (program: MidProgram, arity: number) => {
  invoke(args: bigint[]): bigint;
  close?(): void;
};

/** The target sees only untagged integers. Lisp semantics and guards stay here. */
export class Numeric extends Documented implements Backend {
  private readonly link: NumericLink;
  private selected: MidPlan = mid.standard;
  constructor(link: NumericLink) {
    super();
    this.link = link;
    this.doc({ summary: 'Accelerate bounded arithmetic definitions. Decline other calls to verified bytecode.' });
  }

  plan(plan: MidPlan) { this.selected = plan; return this; }

  extend<N extends FormStages>(graph: FormGraph<N>, world: World) {
    const plan = this.selected;
    const g = graph
      .node('kernel', ['core'], core => kernel(world, core))
      .node('mid', ['kernel'], candidate => {
        if (!candidate) return;
        const program = lowerKernel(candidate);
        plan.run(program.ir);
        program.ir.apply(verifyMid);
        return program;
      });
    g.stages().get('kernel').doc({ summary: 'Check arithmetic eligibility and prove the input interval.' });
    g.stages().get('mid').output('Numeric Mid').doc({ summary: 'Lower the kernel with the selected Mid plan.' });
    return g;
  }

  compile<N extends FormStages>(graph: FormGraph<N>, world: World, original: (name: Word) => boolean): Executable | undefined {
    const g = this.extend(graph, world);
    const candidate = g.get('kernel');
    if (!candidate || !candidate.dependencies.every(original)) return;
    const target = this.link(g.get('mid')!, candidate.arity);
    const { id: compiled, arity, bound, dependencies } = candidate;
    return {
      invoke(id, args) {
        if (id !== compiled || args.length !== arity || !dependencies.every(original)) return;
        const integers: bigint[] = [];
        for (const word of args) {
          if (word & 1n) return;
          const x = word >> 1n;
          if (x < -bound || x > bound) return;
          integers.push(x);
        }
        return [world.heap.integer(target.invoke(integers))];
      },
      close: () => target.close?.(),
    };
  }
}

export function numeric(link: NumericLink) { return new Numeric(link); }
