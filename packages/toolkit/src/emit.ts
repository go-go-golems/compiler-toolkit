// emit.ts — from an IR to text, from the outside in: a table of lambdas, one per op. A case gets the value, the text of
// its arguments and a writer. If it returns an expression, the writer declares a variable for it; an op with regions
// writes its opening line, then the body, then its closing line. tk.std.asm does the same for flat blocks and registers.

import { TkError, strict, describe } from './diag.ts';
import { Documented } from './docs.ts';
import { IR } from './ir.ts';
import type { Block, Fn } from './function.ts';
import type { Value } from './value.ts';
import type { OpNames, Shape, ValOf } from './types.ts';

/** what a case writes with */
export interface Out {
  line(text: string): void;
  /** everything that f writes, one step further to the right */
  indented(f: () => void): void;
  /** write the body of a region; `params` are the texts of its parameters; gives the texts of what it yields */
  body(region: Block<any>, params?: string[]): string[];
  /** the text that stands for a value */
  ref(v: Value<any>): string;
  /** a name nobody else has, beginning with this */
  fresh(prefix: string): string;
}

export type EmitCase<S extends Shape, K extends PropertyKey> = (v: ValOf<S, K>, args: string[], out: Out) => string | void;

export class Emit<S extends Shape = any> extends Documented {
  declare from: IR<S>;
  declare name: string;
  declare cases: Map<string, EmitCase<S, any>>;
  declare _declare: (v: Value<any>, name: string, text: string) => string;
  declare _inline: (v: Value<any>, text: string) => boolean;
  constructor(from: IR<S>, name?: string) {
    super();
    if (!(from instanceof IR)) throw new TypeError(`tk.emit(IR): takes an IR, got ${describe(from)}`);
    this.from = from;
    this.name = name ?? `${from.name}->text`;
    this.cases = new Map();
    this._declare = (_v, n, text) => `const ${n} = ${text};`;
    this._inline = () => false;
    return strict(this, t => `emitter ${t.name}`);
  }
  /** how an op is written: an expression to return, or lines written with `out` */
  op<K extends OpNames<S>>(kinds: K | readonly K[], f: EmitCase<S, K>): this {
    for (const k of ([] as K[]).concat(kinds as K[])) {
      this.from.ops().get(k);
      this.cases.set(k, f);
    }
    return this;
  }
  /** the line that gives an expression a name */
  declaring(f: (v: Value<any>, name: string, text: string) => string): this {
    this._declare = f;
    return this;
  }
  /** expressions for which no variable is made: their text stands wherever they are used */
  inline(f: (v: Value<any>, text: string) => boolean): this {
    this._inline = f;
    return this;
  }
  /** the text of a function's blocks; `params` are the texts of its parameters */
  run(fn: Fn<S>, params: string[] = [], indent = '  '): string {
    const lines: string[] = [];
    const texts = new Map<Value<any>, string>();
    const used = new Map<string, number>();
    let pad = indent;
    fn.params.forEach((p, i) => texts.set(p, params[i] ?? p.name ?? `p${i}`));
    const names = new Set(texts.values());
    const fresh = (prefix: string): string => {
      let n = used.get(prefix) ?? 0;
      while (names.has(prefix + n)) n++;
      used.set(prefix, n + 1);
      names.add(prefix + n);
      return prefix + n;
    };
    const ref = (v: Value<any>): string => {
      const t = texts.get(v);
      if (t === undefined) throw new TkError(`${this.name}: ${v.ref} (${v.kind}) has no text: its case returned nothing`);
      return t;
    };
    const walk = (b: Block<any>): string[] => {
      for (const v of b.values()) {
        if (v.kind === 'arg') continue;
        if (v.kind === 'yield') return v.args.map(ref);
        const f = this.cases.get(v.kind);
        if (!f) throw new TkError(`${this.name} has no case for ${this.from.name} op '${v.kind}': add .op('${v.kind}', …)`);
        const text = f(v as any, v.args.map(a => texts.get(a) ?? ''), out);
        if (typeof text !== 'string') continue;
        if (this._inline(v, text)) texts.set(v, text);
        else {
          const suggested = `v${v.id}`;
          const name = names.has(suggested) ? fresh('v') : suggested;
          names.add(name);
          texts.set(v, name);
          out.line(this._declare(v, name, text));
        }
      }
      return [];
    };
    const out: Out = {
      line: t => void lines.push(t ? pad + t : ''),
      indented: f => {
        const before = pad;
        pad += '  ';
        try { f(); } finally { pad = before; }
      },
      body: (r, given = []) => {
        r.params.forEach((p, i) => texts.set(p, given[i]));
        return walk(r);
      },
      ref,
      fresh,
    };
    for (const b of fn.blocks) walk(b);
    return lines.join('\n');
  }
}
