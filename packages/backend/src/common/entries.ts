// Calling convention requirements of the instructions actually selected. A
// frontend that builds Mid directly has no decoded Wasm code bodies to inspect.
import type { FuncType, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { tailAdapterSymbol } from '../abi.ts';

export class NativeEntries {
  readonly tails = new Set<number>();
  readonly adapters = new Map<string, FuncType>();
  private readonly targets = new Set<number>();
  private readonly meta: ModuleMeta;

  constructor(meta: ModuleMeta) { this.meta = meta; }

  reference(index: number): void {
    if (index >= this.meta.imports) this.targets.add(index);
  }

  direct(caller: number, target: number): string | undefined {
    this.tails.add(caller);
    if (target >= this.meta.imports) {
      this.reference(target);
      return;
    }
    const symbol = tailAdapterSymbol('func', target);
    this.adapters.set(symbol, this.meta.funcTypes[target]);
    return symbol;
  }

  indirect(caller: number, sig: number): string {
    this.tails.add(caller);
    const symbol = tailAdapterSymbol('type', sig);
    this.adapters.set(symbol, this.meta.types[sig]);
    return symbol;
  }

  /** Data, table initializers and exports may arrive after the last streamed function. */
  finish(m: WasmModule): ReadonlySet<number> {
    for (const i of this.tails) this.reference(i);
    for (const e of m.exports) if (e.kind === 'func') this.reference(e.index);
    if (m.start !== null) this.reference(m.start);
    for (const e of m.elems) for (const init of e.init)
      for (const i of init) if (i.op === 'ref.func') this.reference(i.x!);
    for (const g of m.globals) for (const i of g.init) if (i.op === 'ref.func') this.reference(i.x!);
    return this.targets;
  }
}
