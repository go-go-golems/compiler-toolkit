import { isString } from './array-text.ts';
import type { Word } from './heap.ts';
import type { Occurrence } from './reader.ts';
import { functionName } from './syntax.ts';
import type { Syntax } from './syntax.ts';

/** A present key with no expansion is a lexical binding, shadowing the
 * global definition. The two namespaces are intentionally independent. */
export class Environment {
  readonly variables: Map<Word, Word | undefined>;
  readonly functions: Map<Word, Word | undefined>;
  readonly notinline: Map<Word, boolean>;

  constructor(parent?: Environment) {
    this.variables = new Map(parent?.variables);
    this.functions = new Map(parent?.functions);
    this.notinline = new Map(parent?.notinline);
  }

  body(info: Declarations) {
    const env = new Environment(this);
    for (const name of info.specials) env.variables.set(name, undefined);
    for (const [name, value] of info.notinline) env.notinline.set(name, value);
    return env;
  }
}

export type Declarations = { specials: Set<Word>; notinline: Map<Word, boolean> };

export function declaration(s: Syntax, spec: Word, info: Declarations) {
  const [name, ...args] = s.items(spec);
  if (name === undefined) throw Error('expected a declaration');
  const kind = s.name(name);
  switch (kind) {
    case 'SPECIAL':
      for (const arg of args) {
        if (s.world.heap.kind(arg) !== 'symbol' || s.world.symbol(arg).value.constant)
          throw Error('expected a variable name');
        info.specials.add(arg);
      }
      break;
    case 'NOTINLINE': case 'INLINE':
      for (const arg of args) info.notinline.set(functionName(s.world, arg), kind === 'NOTINLINE');
      break;
    // Type abbreviations, type promises, optimization hints and usage
    // declarations do not change lexical addresses in this backend.
    default: break;
  }
}

export function splitBody(s: Syntax, words: readonly Word[], docs = true) {
  const declarations: Word[] = [];
  let start = 0, doc: Word | undefined;
  for (; start < words.length; start++) {
    const word = words[start];
    if (docs && start + 1 < words.length && isString(s.world.heap, word)) {
      doc = word;
      docs = false;
      continue;
    }
    if (s.world.heap.kind(word) !== 'pair' || s.name(s.world.heap.get(word, 0)) !== 'DECLARE') break;
    declarations.push(word);
  }
  return { declarations, doc, start };
}

export function declarations(s: Syntax, forms: readonly Occurrence[], docs = false) {
  const info: Declarations = { specials: new Set(), notinline: new Map() };
  const prefix = splitBody(s, forms.map(f => f.value), docs);
  for (const decl of prefix.declarations) {
    for (const spec of s.items(decl).slice(1)) declaration(s, spec, info);
  }
  return { ...info, doc: prefix.doc, forms: forms.slice(prefix.start) };
}

export function proclaim(s: Syntax, specs: Word[]) {
  const info: Declarations = { specials: new Set(), notinline: new Map() };
  for (const spec of specs) {
    const [head, ...args] = s.items(spec);
    if (head === s.world.cl('DECLARATION')) {
      for (const name of args) s.world.types.declare(name);
    } else declaration(s, spec, info);
  }
  for (const name of info.specials) s.world.symbol(name).special = true;
  for (const [name, value] of info.notinline) s.world.symbol(name).notinline = value;
}

export function situations(s: Syntax, value: Word) {
  const keys = new Set(s.items(value));
  const { world } = s;
  return {
    compile: keys.has(world.keyword('COMPILE-TOPLEVEL')) || keys.has(world.cl('COMPILE')),
    load: keys.has(world.keyword('LOAD-TOPLEVEL')) || keys.has(world.cl('LOAD')),
    execute: keys.has(world.keyword('EXECUTE')) || keys.has(world.cl('EVAL')),
  };
}
