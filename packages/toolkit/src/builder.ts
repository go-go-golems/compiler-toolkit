// The builder checks and assembles the operands of a new value.
import type { IR, Op } from './ir.ts';
import { Value } from './value.ts';
import { typeOk, isPlain } from './attributes.ts';
import type { Block, Fn } from './function.ts';
import type { Loc, Place } from './cursor.ts';
import type { BuilderOf, Shape, Val } from './types.ts';
import { TkError, didYouMean, describe } from './diag.ts';

// ------------------------------------------------------------------ builders
/**
 * A builder's own members. A builder of an IR also has one method per op and its fragments' members: its type is
 * BuilderOf<S> (types.ts). Builders are made by IR.builder(), Fn.builder(), Module.fn and the lambdas of replaceWith,
 * rules and lowerings, never with `new`.
 */
export class Builder<S extends Shape = any> {
  declare ir: IR<S>;
  declare fn: Fn<S>;
  /** the builder as its callers see it (with checks on, the proxy) */
  declare self: BuilderOf<S>;
  declare _cur: Block<S> | null;
  declare _before: Value<S> | null;
  declare _origin: unknown[];
  declare _by: string | null;
  declare _loc: Loc | null;
  declare _id: number | undefined;
  get current(): Block<S> {
    return this._cur!;
  }
  get entry(): Block<S> {
    return this.fn.entry;
  }
  /** continue at the end of a block */
  at(block: Block<S>): this {
    if (block.fn !== this.fn)
      throw new TkError(`at(${block.name}): the block belongs to ${block.fn.name}, not ${this.fn.name}`);
    this._cur = block;
    this._before = null;
    return this.self as unknown as this;
  }
  /** insert before a value */
  before(v: Value<S>): this {
    this._cur = v.block;
    this._before = v;
    return this.self as unknown as this;
  }
  /** a new block of the function (see fn.addBlock: last, or at { before } / { after }); the builder stays where it is */
  block(name?: string | null, at?: { before?: Block<S>; after?: Block<S> }): Block<S> {
    return this.fn.addBlock(name, at);
  }
  /** the id the next value takes (an importer keeps the numbering it reads) */
  id(n: number): this {
    this._id = n;
    return this.self as unknown as this;
  }
  /** the source position the next values come from (shows at the end of a trace); loc(null) forgets it */
  loc(where: string | null | undefined, text?: string): this {
    this._loc = where === null || where === undefined ? null : { where, text: text ?? '' };
    return this.self as unknown as this;
  }
  /**
   * the values the next values are made from: their origin(), which a trace follows (a pass that rebuilds values
   * names what each rebuilt value stands for); origin() forgets them
   */
  origin(...values: Value<any>[]): this {
    for (const v of values) if (!(v instanceof Value)) throw new TypeError(`origin(…) takes values, got ${describe(v)}`);
    this._origin = values;
    return this.self as unknown as this;
  }
  _make(op: Op, a: unknown[], extra: Place = {}): Val<S> {
    let n = 0;
    while (n < a.length && a[n] instanceof Value) n++;
    if (op.args !== '*' && n !== op.args)
      throw new TypeError(`${op.name} takes ${op.args} arg${op.args === 1 ? '' : 's'}, got ${n}`);
    const args = a.slice(0, n) as Value<any>[];
    const rest = a.slice(n);
    const names = op.attrNames;
    let attrs: Record<string, unknown> = {};
    if (rest.length === 1 && isPlain(rest[0])) {
      attrs = rest[0];
      for (const k of Object.keys(attrs))
        if (!names.includes(k))
          throw new TypeError(
            `${op.name} has no attr '${k}'${didYouMean(k, names)} (attrs: ${names.join(', ') || 'none'})`,
          );
    } else if (rest.length === names.length) {
      names.forEach((k, i) => (attrs[k] = rest[i]));
    } else if (rest.length) {
      throw new TypeError(
        `${op.name} takes ${op.args} args and the attrs {${names.join(', ')}}; got ${describe(rest[0])} after the args`,
      );
    }
    for (const k of names) {
      const t = op.attrs[k];
      if (attrs[k] === undefined && !t.endsWith('?')) throw new TypeError(`${op.name} needs attr '${k}' (${t})`);
      if (!typeOk(t, attrs[k])) throw new TypeError(`${op.name}.${k} is ${t}, got ${describe(attrs[k])}`);
    }
    for (const v of args) {
      if (v.ir !== this.ir) throw new TkError(`${v.ref} is a ${v.ir.name} value: a ${this.ir.name} builder cannot use it`);
      if (v.fn !== this.fn)
        throw new TkError(`${v.ref} (${v.kind}) belongs to another ${v.fn.expr ? 'builder' : `function, ${v.fn.name}`}`);
      if (v._erased) throw new TkError(`${v.ref} (${v.kind}) was erased`);
    }
    const id = this._id;
    this._id = undefined;
    return this.fn._create(op, args, attrs, {
      block: this._cur,
      before: this._before,
      origin: this._origin,
      by: this._by,
      loc: this._loc,
      id,
      ...extra,
    });
  }
}
