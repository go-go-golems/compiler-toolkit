import { isString } from './array-text.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import type { Occurrence } from './reader.ts';
import { functionName } from './syntax.ts';
import type { Syntax } from './syntax.ts';
import type { Expansion } from './expand.ts';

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

function declaration(expansion: Expansion, spec: Word, info: Declarations) {
  const { syntax: s, host } = expansion;
  const [name, ...args] = s.items(spec);
  if (name === undefined) fault('expected a declaration');
  const kind = s.name(name);
  switch (kind) {
    case 'SPECIAL':
      for (const arg of args) {
        if (s.world.heap.kind(arg) !== 'symbol' || s.world.symbol(arg).value.constant)
          fault('expected a variable name');
        info.specials.add(arg);
      }
      break;
    case 'NOTINLINE': case 'INLINE':
      for (const arg of args) info.notinline.set(functionName(s.world, arg), kind === 'NOTINLINE');
      break;
    // CL type abbreviations and declarations do not affect addresses.
    // For extension names consult the live namespace without expanding a
    // type or running user code. A detached resolver has no signal context.
    default: {
      const { world: w } = s;
      if (kind !== undefined || !host || w.heap.kind(name) !== 'symbol') break;
      if (w.symbol(name).declaration || w.types.hasTypeName(name)) break;
      host.machine.call(w.cl('WARN'), [
        w.package('CTK').intern('UNKNOWN-DECLARATION'),
        w.keyword('FORMAT-CONTROL'), s.keep(w.heap.string('Unrecognized declaration identifier ~S')),
        w.keyword('FORMAT-ARGUMENTS'), s.list(name),
      ]);
    }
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

export function declarations(expansion: Expansion, forms: readonly Occurrence[], docs = false) {
  const s = expansion.syntax;
  const info: Declarations = { specials: new Set(), notinline: new Map() };
  const prefix = splitBody(s, forms.map(f => f.value), docs);
  for (const decl of prefix.declarations) {
    for (const spec of s.items(decl).slice(1)) declaration(expansion, spec, info);
  }
  return { ...info, doc: prefix.doc, forms: forms.slice(prefix.start) };
}

export function proclaim(expansion: Expansion, specs: Word[]) {
  const s = expansion.syntax;
  const info: Declarations = { specials: new Set(), notinline: new Map() };
  for (const spec of specs) {
    const [head, ...args] = s.items(spec);
    if (head === s.world.cl('DECLARATION')) {
      for (const name of args) s.world.types.declare(name);
    } else declaration(expansion, spec, info);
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
