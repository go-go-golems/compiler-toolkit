// Calling convention requirements of the instructions actually selected. A
// frontend that builds Mid directly has no decoded Wasm code bodies to inspect.
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { FuncType, MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { tailAdapterSymbol } from '../abi.ts';
import { CodeTables } from './tables.ts';

export class NativeEntries {
  readonly tails = new Set<number>();
  readonly adapters = new Map<string, FuncType>();
  private readonly targets = new Set<number>();
  private readonly meta: ModuleMeta;

  constructor(meta: ModuleMeta) { this.meta = meta; }

  // Ordinary calls entering a local tail chain leave enough space above the
  // return address for any successor's stack arguments. Register-only chains
  // don't need any additional space. Streamed functions lack this proof.
  jumps = false;
  /** with jumps: how an indirect one finds its target (common/tables.ts) */
  codes: CodeTables | null = null;
  readonly outgoing = new Map<number, number>();

  planJumps(m: WasmModule, ir: ModuleOf<MidIR>, integerArgs: number, vectorArgs: number): void {
    const stackBytes = (t: FuncType) => {
      let g = 0, v = 0, bytes = 0;
      for (const ty of t.params) {
        if (ty === 'v128' || ty === 'f32' || ty === 'f64') {
          if (++v > vectorArgs) bytes += ty === 'v128' ? 16 : 8;
        } else if (++g > integerArgs) bytes += 8;
      }
      return bytes;
    };
    const sources = new Set<number>();
    let indirect = false, tableAccess = false, area = 0;
    // All tail edges must be eligible together. Entering a driver recursively
    // on just one edge of a cycle would violate bounded stack usage.
    for (const f of ir.fns) for (const v of f.values()) {
      if (v.kind === 'ref.func' || v.kind.startsWith('table.')) tableAccess = true;
      const kind: string = v.kind;
      if (kind !== 'tail.call' && kind !== 'tail.call_indirect' && kind !== 'tail.goto') continue;
      if (v.block?.terminator?.kind !== 'ret') return;
      const direct = v.kind === 'tail.call';
      if (direct && v.attrs.func < this.meta.imports) return;
      const type = direct ? this.meta.funcTypes[v.attrs.func] : this.meta.types[v.attrs.sig];
      if (type.results.length > 1) return; // hidden result pointer
      indirect ||= !direct;
      area = Math.max(area, stackBytes(type));
      sources.add(f.meta.index as number);
    }
    if (!sources.size) return;
    // Only closed, private tables of local functions can be jumped through.
    // The checked table lookup still tests the index, null and the signature.
    if (indirect || area) {
      if (tableAccess || m.imports.some(i => i.desc.kind === 'table') ||
          m.exports.some(e => e.kind === 'table') ||
          m.globals.some(g => g.init.some(i => i.op === 'ref.func'))) return;
      for (const seg of m.elems) for (const init of seg.init) for (const v of init)
        if (v.op !== 'ref.null' && (v.op !== 'ref.func' || v.x! < this.meta.imports)) return;
    }
    if (area) {
      // No external caller is required to know our private outgoing area.
      const narrow = (i: number) => sources.has(i) && stackBytes(this.meta.funcTypes[i]) < area;
      if ((m.start !== null && narrow(m.start)) ||
          m.exports.some(e => e.kind === 'func' && narrow(e.index))) return;
      for (const f of ir.fns)
        if (f.values().some(v => v.kind === 'call_indirect' || (v.kind === 'call' && narrow(v.attrs.func))))
          this.outgoing.set(f.meta.index as number, area);
    }
    this.jumps = true;
    this.codes = new CodeTables(m, ir);
  }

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
