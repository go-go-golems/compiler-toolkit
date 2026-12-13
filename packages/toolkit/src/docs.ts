// Author callbacks live with the definition. Only the return value crosses a
// worker boundary. Inspection never evaluates a stage or compiles an input.
import type { AnyValue } from './types.ts';

export interface Help {
  summary: string;
  detail?: string;
  examples?: readonly string[];
  links?: readonly { label: string; href: string }[];
  highlights?: readonly number[];
}

export interface Selection {
  stage?: string;
  revision?: number;
  fn?: string;
  value?: AnyValue;
}

export type Documentation<P = {}> = Help | ((context: Selection & { params: Readonly<P> }) => Help);

export class Documented<P = {}> {
  declare protected _doc: Documentation<P> | undefined;
  constructor() {
    this._doc = undefined;
  }
  doc(spec: Documentation<P>): this {
    this._doc = spec;
    return this;
  }
  protected settings(): P {
    return {} as P;
  }
  help(selection: Selection = {}): Help {
    const spec = this._doc;
    return typeof spec === 'function' ? spec({ ...selection, params: this.settings() }) : spec ?? { summary: '' };
  }
}

export type ParamControl = {
  name: string;
  min?: number;
  max?: number;
  help: Help;
} & ({ kind: 'integer'; value: number } | { kind: 'boolean'; value: boolean }
  | { kind: 'choice'; value: string; choices: Readonly<Record<string, Help>> });

/** The builder chooses a type before accepting a default or a bound. */
export class Parameter<T extends number | boolean | string> extends Documented {
  declare name: string;
  declare kind: ParamControl['kind'];
  declare choices: Readonly<Record<string, Help>>;
  declare minimum?: number;
  declare maximum?: number;
  declare initial?: T;
  constructor(name: string, kind: ParamControl['kind'], choices: Readonly<Record<string, Help>> = {}) {
    super();
    this.choices = choices;
    this.name = name;
    this.kind = kind;
  }
  min(this: Parameter<number>, n: number): Parameter<number> {
    this.minimum = n;
    return this;
  }
  max(this: Parameter<number>, n: number): Parameter<number> {
    this.maximum = n;
    return this;
  }
  default(value: T): this {
    this.initial = this.read(value);
    return this;
  }
  read(value: unknown = this.initial): T {
    if (this.kind === 'choice') {
      if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(this.choices, value))
        throw new TypeError(`${this.name} expects one of ${Object.keys(this.choices).join(', ')}`);
    } else if (this.kind === 'boolean') {
      if (typeof value !== 'boolean') throw new TypeError(`${this.name} expects a boolean`);
    } else {
      if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new TypeError(`${this.name} expects an integer`);
      if (this.minimum !== undefined && value < this.minimum) throw new RangeError(`${this.name} must be at least ${this.minimum}`);
      if (this.maximum !== undefined && value > this.maximum) throw new RangeError(`${this.name} must be at most ${this.maximum}`);
    }
    return value as T;
  }
  control(value: unknown = this.read(), selection?: Selection): ParamControl {
    const name = this.name, help = this.help(selection);
    if (this.kind === 'choice') return { name, kind: 'choice', choices: this.choices, value: this.read(value) as string, help };
    return this.kind === 'boolean'
      ? { name, kind: 'boolean', value: this.read(value) as boolean, help }
      : { name, kind: 'integer', value: this.read(value) as number, min: this.minimum, max: this.maximum, help };
  }
}

export const param = (name: string) => ({
  integer: () => new Parameter<number>(name, 'integer'),
  choice: <K extends string>(choices: Record<K, Help>) => new Parameter<K>(name, 'choice', choices),
  boolean: () => new Parameter<boolean>(name, 'boolean'),
});

export type ParamMap = Record<string, Parameter<number> | Parameter<boolean> | Parameter<string>>;
export type Settings<P extends ParamMap> = { [K in keyof P]: ReturnType<P[K]['read']> };
