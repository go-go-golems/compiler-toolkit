import { Documented } from '@go-go-golems/compiler-toolkit';
import { arrayInfo, checkElement, rowMajorRef } from '../world/arrays.ts';
import { isString, text } from '../world/array-text.ts';
import { integerValue } from '../world/bounds.ts';
import { fault, typeFault } from '../world/faults.ts';
import type { Word } from '../world/heap.ts';
import type { HostCall } from '../world/host-call.ts';
import { list } from '../world/list.ts';
import type { Session } from '../world/session.ts';
import type { World } from '../world/world.ts';
import { Callback, display, Handle, type Layout, type Signature } from './signature.ts';

type Entry = (...args: unknown[]) => unknown;
type Owner = (value: unknown) => void;

function octets(w: World, word: Word) {
  const h = w.heap, info = arrayInfo(h, word);
  if (info?.dimensions.length !== 1) typeFault(w, word, 'VECTOR', 'expected an octet vector');
  if (isString(h, word)) typeFault(w, word, list(h, [w.cl('NOT'), w.cl('STRING')]), 'expected an octet vector');
  const bytes = new Uint8Array(info.fillPointer ?? info.totalSize);
  for (let i = 0; i < bytes.length; i++) {
    const item = rowMajorRef(h, word, i);
    checkElement(w, 'OCTET', item);
    bytes[i] = Number(h.integerValue(item));
  }
  return bytes;
}

/** The C trampoline has already copied every borrowed pointer into JS.
 * Copy the resulting scalars and sequences into the active Lisp World. */
function visitor(w: World, call: HostCall, fn: Word) {
  type Text = string | null;
  return call.callback(fn, (args: (bigint | Text | Text[])[], keep) => {
    const string = (value: Text) => value === null ? w.nil : keep(w.heap.string(value));
    return args.map(arg => {
      if (typeof arg === 'bigint') return keep(w.heap.integer(arg));
      if (Array.isArray(arg)) return keep(w.heap.allocate('vector', arg.map(string)));
      return string(arg);
    });
  });
}

function procedure(w: World, op: Signature, invoke: Entry, owner: (t: Handle) => Owner) {
  return (args: Word[], call: HostCall) => {
    const converted = op.inputs.map((type, i) => {
      const arg = args[i];
      if (type instanceof Handle) return call.borrow(owner(type), arg);
      if (type instanceof Callback) return visitor(w, call, arg);
      if (type === 'bytes') return octets(w, arg);
      if (type === 'text') {
        if (!isString(w.heap, arg)) typeFault(w, arg, 'STRING', 'expected a string');
        return text(w.heap, arg);
      }
      return integerValue(w, arg);
    });
    let result: unknown;
    try { result = invoke(...converted); }
    catch (cause) { fault(cause instanceof Error ? cause.message : String(cause), 'ERROR'); }
    if (op.output instanceof Handle) return [call.own(owner(op.output), result)];
    if (op.output === 'void') return [];
    if (typeof result !== 'bigint') throw Error('invalid integer from generated binding ' + op.name);
    return [w.heap.integer(result)];
  };
}

type ModuleInfo = { package: string; names: string[] };

/** Loaded code is reusable. Resource ownership and function cells are local
 * to each installed session. A fresh installation runs no guest source. */
export class NativeModule extends Documented<ModuleInfo> {
  declare private readonly pkg: string;
  declare private readonly layout: Layout;
  declare private readonly entries: readonly Entry[];
  constructor(pkg: string, layout: Layout, entries: readonly Entry[]) {
    super();
    this.pkg = pkg;
    this.layout = layout;
    this.entries = Object.freeze(entries.slice());
    this.doc(({ params }) => ({ summary: 'Install ' + params.names.length + ' operations in ' + params.package + '.' }));
  }

  install(session: Session): this {
    const { world: w } = session, platform = session.platform();
    const pkg = w.findPackage(this.pkg) ?? w.makePackage(this.pkg);
    const publish = (name: string) => {
      const symbol = pkg.intern(name);
      if (w.symbol(symbol).home !== pkg) throw Error('cannot install over an imported symbol ' + name);
      pkg.export(symbol);
      return symbol;
    };
    const { bindings, handles } = this.layout;
    const owner = (type: Handle) => this.entries[bindings.length + handles.indexOf(type)];
    bindings.forEach((op, i) => {
      platform.install(publish(op.name), op.inputs.length, procedure(w, op, this.entries[i], owner), JSON.stringify(display(op)));
    });
    for (const type of handles) {
      platform.install(publish(type.close), 1, ([word], call) => {
        call.close(owner(type), word);
        return [];
      }, JSON.stringify(type.describe()));
    }
    return this;
  }

  describe(): ModuleInfo {
    return { package: this.pkg, names: this.layout.bindings.map(b => b.name).concat(this.layout.handles.map(h => h.close)) };
  }
  protected settings() { return this.describe(); }
}
