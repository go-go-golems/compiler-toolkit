// Typed control for frontends building Mid directly.
import type { AnyBuilder, AnyValue as V, Block } from '@go-go-golems/compiler-toolkit';
import { COLD, typedParams } from './ir.ts';
import type { MidType } from './ir.ts';
import type { SsaBuilder } from './ssa.ts';

export interface Label {
  readonly block: Block<any>;
  readonly types: readonly MidType[];
  readonly params: readonly V[];
}

export class MidControl {
  private labels = 0;
  /** Register labels and their outgoing edges when translating variables. */
  ssa: SsaBuilder | null = null;
  private readonly open = new Set<Block<any>>();
  private coldDepth = 0;
  readonly b: AnyBuilder;
  constructor(b: AnyBuilder) { this.b = b; }

  // ---------------------------------------------------------------- control
  /** a new label with parameters of these types; an open one is not sealed when bound */
  label(name: string, types: MidType[] = [], open = false): Label {
    const block = this.b.block(`${name}${++this.labels}`) as Block<any>;
    const params = types.length ? typedParams(this.b, block, types) : [];
    this.ssa?.adopt(block);
    if (open) this.open.add(block);
    if (this.coldDepth > 0) COLD.set(block, true);
    return { block, types, params };
  }
  /** build with every label made meanwhile marked cold: the backends lay them out last, the inliner does not count them */
  cold<T>(body: () => T): T {
    this.coldDepth++;
    try {
      return body();
    } finally {
      this.coldDepth--;
    }
  }
  /** mark one label cold: a deferred region's entry, made before the region is built */
  markCold(l: Label): void {
    COLD.set(l.block, true);
  }
  /** continue building at a label: its parameters */
  bind(l: Label): readonly V[] {
    this.b.at(l.block);
    if (this.ssa && !this.open.has(l.block) && !this.ssa.sealed.has(l.block)) this.ssa.seal(l.block);
    return l.params;
  }
  /** an open label's jumps are all built */
  seal(l: Label): void {
    this.open.delete(l.block);
    this.ssa?.seal(l.block);
  }
  goto(l: Label, ...args: V[]): void {
    if (args.length !== l.types.length) throw new Error(`${l.block.name} takes ${l.types.length} values, not ${args.length}`);
    this.b.jump(l.block.to(...args));
    this.ssa?.edgesOut();
  }
  /** to `then` when c is not zero, else to `otherwise` */
  branch(c: V, then: Label, otherwise: Label): void {
    this.b.br(c, then.block.to(), otherwise.block.to());
    this.ssa?.edgesOut();
  }
  /** to `out` when c is not zero; building goes on in a new block otherwise */
  branchOut(c: V, out: Label, ...args: V[]): void {
    const cont = this.label('ok');
    this.b.br(c, out.block.to(...args), cont.block.to());
    this.ssa?.edgesOut();
    this.bind(cont);
  }
  ret(...vs: V[]): void {
    this.b.ret(...vs);
  }
}
