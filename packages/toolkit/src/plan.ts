// Shared occurrence editing. Each scheduler decides how to execute the bound order.
import { Collection } from './collection.ts';
import { Documented } from './docs.ts';
import type { Help, Selection } from './docs.ts';

type Named = string | { readonly name: string };
const nameOf = (pass: Named): string => typeof pass === 'string' ? pass : pass.name;
type Guard<C> = (context: C) => boolean;

export interface BoundStep<P, R extends string> {
  readonly id: string;
  readonly pass: P;
  readonly name: string;
  readonly region: R;
  readonly whenChanged?: string;
  readonly enabled: boolean;
}

interface Editor<P extends Named, C, R extends string> {
  check(anchor: Step<P, C, R>, pass: P): void;
  insert(anchor: Step<P, C, R>, after: boolean, id: string, pass: P): void;
  help(pass: P, selection?: Selection): Help;
}

/** One occurrence. Changes affect this owner only. Inserting leaves the anchor selected. */
export class Step<P extends Named, C, R extends string> extends Documented {
  declare readonly id: string;
  declare readonly region: R;
  declare readonly whenChanged?: string;
  declare private readonly editor: Editor<P, C, R>;
  declare private implementation: P;
  declare private condition?: Guard<C>;
  private on = true;
  constructor(editor: Editor<P, C, R>, id: string, pass: P, region: R, whenChanged?: string) {
    super();
    this.editor = editor;
    this.id = id;
    this.implementation = pass;
    this.region = region;
    this.whenChanged = whenChanged;
  }
  get pass(): P { return this.implementation; }
  get name(): string { return nameOf(this.pass); }
  get enabled(): boolean { return this.on; }
  get guard(): Guard<C> | undefined { return this.condition; }
  enable(): this { this.on = true; return this; }
  disable(): this { this.on = false; return this; }
  when(condition: Guard<C>): this { this.condition = condition; return this; }
  replace(pass: P): this {
    this.editor.check(this, pass);
    this.implementation = pass;
    return this;
  }
  before(pass: P): this;
  before(id: string, pass: P): this;
  before(first: string | P, pass?: P): this { return this.insert(false, first, pass); }
  after(pass: P): this;
  after(id: string, pass: P): this;
  after(first: string | P, pass?: P): this { return this.insert(true, first, pass); }
  private insert(after: boolean, first: string | P, pass?: P): this {
    this.editor.insert(this, after, nameOf(first), pass ?? first as P);
    return this;
  }
  help(selection?: Selection): Help {
    return this._doc ? super.help(selection) : this.editor.help(this.pass, selection);
  }
  describe() {
    const { id, name, region, whenChanged, enabled } = this;
    return { id, name, region, whenChanged, enabled, guarded: !!this.guard };
  }
  /** @internal Copy occurrence-local metadata without resolving documentation. */
  _copyTo(target: Step<P, C, R>): void {
    target._doc = this._doc;
    target.condition = this.condition;
    target.on = this.on;
  }
}

export abstract class Plan<P extends Named, C, R extends string, Settings = {}> extends Documented<Settings> {
  declare readonly name: string;
  private readonly order: Step<P, C, R>[] = [];
  private readonly editor: Editor<P, C, R> = {
    check: (s, pass) => this.check(s, pass),
    insert: (s, after, id, pass) => {
      this.check(s, pass);
      const i = this.insertionIndex(this.order, s, after);
      this.add(id, pass, s.region, s.whenChanged, i);
    },
    help: (pass, selection) => this.passHelp(pass, selection),
  };
  protected constructor(name: string) { super(); this.name = name; }
  protected abstract check(anchor: Step<P, C, R>, pass: P): void;
  protected abstract passHelp(pass: P, selection?: Selection): Help;
  protected insertionIndex(order: readonly Step<P, C, R>[], anchor: Step<P, C, R>, after: boolean): number {
    return order.indexOf(anchor) + Number(after);
  }
  protected add(id: string, pass: P, region: R, whenChanged?: string, index = this.order.length) {
    if (this.order.some(s => s.id === id)) throw new TypeError(`duplicate step '${id}' in ${this.name}`);
    const step = new Step(this.editor, id, pass, region, whenChanged);
    this.order.splice(index, 0, step);
    return step;
  }
  steps(): Collection<string, Step<P, C, R>> {
    return new Collection(`plan ${this.name} has no step`, this.order.slice(), step => step.id);
  }
  use(fragment: (plan: this) => void): this { fragment(this); return this; }
  seal(): this {
    for (const s of this.order) Object.freeze(s);
    Object.freeze(this.order);
    return Object.freeze(this);
  }
  abstract derive(name: string): Plan<P, C, R, Settings>;
  protected copyTo(other: Plan<P, C, R, Settings>, copy: (pass: P) => P = p => p) {
    other._doc = this._doc;
    for (const s of this.order) s._copyTo(other.add(s.id, copy(s.pass), s.region, s.whenChanged));
  }
  /** Resolve guards once. A callback editing the builder can only affect a later run. */
  protected bind(context: C): BoundStep<P, R>[] {
    const snapshot = this.order.map(({ id, name, region, whenChanged, pass, enabled, guard }) =>
      ({ id, name, region, whenChanged, pass, enabled, guard }));
    return snapshot.map(({ guard, enabled, ...step }) => ({ ...step, enabled: enabled && (!guard || guard(context)) }));
  }
}
