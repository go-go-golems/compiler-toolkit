import { Documented } from '@go-go-golems/compiler-toolkit';

export type Scalar = 'i8' | 'u8' | 'i16' | 'u16' | 'i32' | 'u32' | 'i64' | 'u64';
export type Field = Scalar | 'text' | 'strings';
export type Input = Scalar | 'bytes' | 'text' | Callback | Handle;
export type Output = Scalar | 'void' | Handle;

function identifier(name: string) {
  if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(name)) throw Error('expected a C identifier: ' + name);
  return name;
}

type Visitor = { fields: Field[]; returns: 'stop' };
export class Callback extends Documented<Visitor> {
  declare readonly fields: readonly Field[];
  constructor(fields: Field[]) {
    super();
    this.fields = Object.freeze(fields.slice());
    this.doc({ summary: 'Call Lisp synchronously with copied fields. A true value stops the operation.' });
  }
  describe(): Visitor { return { fields: this.fields.slice(), returns: 'stop' }; }
  protected settings() { return this.describe(); }
}

type Ownership = { type: string; close: string; dispose: string };
export class Handle extends Documented<Ownership> {
  declare readonly type: string;
  declare readonly close: string;
  declare readonly dispose: string;
  constructor(type: string, close: string, dispose: string) {
    super();
    this.type = identifier(type);
    this.close = close;
    this.dispose = identifier(dispose);
    this.doc(({ params }) => ({ summary: 'Release an owned ' + params.type + ' handle with ' + params.close + '.' }));
  }
  describe(): Ownership { return { type: this.type, close: this.close, dispose: this.dispose }; }
  protected settings() { return this.describe(); }
}

export const callback = (...fields: Field[]) => new Callback(fields);
export const handle = (type: string, close: string, dispose: string) => new Handle(type, close, dispose);

export type Signature = {
  name: string; symbol: string; inputs: readonly Input[]; output: Output; error: boolean;
};

export function display(s: Signature) {
  return { name: s.name, symbol: s.symbol, error: s.error,
    inputs: s.inputs.map(t => typeof t === 'string' ? t : t.describe()),
    output: typeof s.output === 'string' ? s.output : s.output.describe() };
}

export class Binding extends Documented<ReturnType<typeof display>> {
  declare readonly name: string;
  declare private readonly symbol: string;
  private readonly inputs: Input[] = [];
  private output: Output = 'void';
  private error = false;
  constructor(name: string, symbol: string) {
    super();
    this.name = name;
    this.symbol = identifier(symbol);
    this.doc(({ params }) => ({ summary: `Call ${params.symbol} as ${params.name} with ${params.inputs.length} arguments.` }));
  }
  takes(...inputs: Input[]): this { this.inputs.push(...inputs); return this; }
  returns(output: Output): this { this.output = output; return this; }
  /** Add a final const char ** for a borrowed, nullable failure message. */
  errors(): this { this.error = true; return this; }

  snapshot(): Signature {
    const { name, symbol, inputs, output, error } = this;
    return Object.freeze({ name, symbol, inputs: Object.freeze(inputs.slice()), output, error });
  }
  describe() { return display(this.snapshot()); }
  protected settings() { return this.describe(); }
}

export function layout(bindings: readonly Signature[]) {
  const names = new Set(bindings.map(b => b.name)), resources = new Set<Handle>();
  for (const b of bindings) for (const type of [...b.inputs, b.output]) {
    if (!(type instanceof Handle) || resources.has(type)) continue;
    if (names.has(type.close)) throw Error('duplicate foreign name ' + type.close);
    names.add(type.close);
    resources.add(type);
  }
  return Object.freeze({ bindings: Object.freeze(bindings.slice()), handles: Object.freeze([...resources]) });
}
export type Layout = ReturnType<typeof layout>;
