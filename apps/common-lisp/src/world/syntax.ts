import type { Word } from './heap.ts';
import { typeFault } from './faults.ts';
import type { Occurrence } from './reader.ts';
import { list, unpack } from './list.ts';
import type { World } from './world.ts';

/** Generated syntax consists of ordinary Lisp objects. The caller supplies a
 * root scope covering construction, resolution and materializing literals. */
export class Syntax {
  readonly world: World;
  readonly keep: (word: Word) => Word;

  constructor(world: World, keep: (word: Word) => Word) {
    this.world = world;
    this.keep = keep;
  }

  list(...words: Word[]) { return this.keep(list(this.world.heap, words)); }
  call(name: string, ...args: Word[]) { return this.list(this.world.cl(name), ...args); }
  internal(name: string, ...args: Word[]) { return this.list(this.world.package('CTK').intern(name), ...args); }
  quote(value: Word) { return this.call('QUOTE', value); }
  /** Package and table iterators both expose a zero-argument local macro.
   * The hidden lexical binding keeps the cursor live across calls. */
  iterator(name: Word, initial: Word, next: string, body: Word[]) {
    const state = this.fresh('ITERATOR');
    const binding = this.list(name, this.world.nil, this.quote(this.internal(next, state)));
    return this.call('LET', this.list(this.list(state, initial)), this.call('MACROLET', this.list(binding), ...body));
  }
  fresh(prefix = 'TEMP') { return this.keep(this.world.uninterned(prefix)); }
  items(value: Word) { return unpack(this.world, value); }
  /** Private lowering forms use the CTK package. A user symbol with the
   * same spelling never acquires operator semantics. */
  operator(value: Word) {
    const name = this.name(value);
    if (name !== undefined || this.world.heap.kind(value) !== 'symbol') return name;
    const symbol = this.world.symbol(value);
    if (symbol.home === this.world.package('CTK') && symbol.name.startsWith('%')) return symbol.name;
  }
  name(value: Word) {
    if (this.world.heap.kind(value) !== 'symbol') return;
    const symbol = this.world.symbol(value);
    if (symbol.home === this.world.package('CL')) return symbol.name;
  }
}

/** Give generated forms the source site of their expansion. Preserve reused
 * subtrees where the original occurrence is unique. Never walk quoted data
 * eagerly: a literal can contain cycles or an arbitrarily long spine. */
export function occurrence(world: World, value: Word, site: Pick<Occurrence, 'file' | 'start' | 'end'>,
  originals: readonly Occurrence[] = []): Occurrence {
  const { heap, nil } = world;
  const { file, start, end } = site;
  const known = new Map<Word, Occurrence | undefined>();
  for (const child of originals)
    if (heap.kind(child.value) === 'pair') known.set(child.value, known.has(child.value) ? undefined : child);
  function wrap(word: Word): Occurrence {
    const original = known.get(word);
    if (original) return original;
    let children: Occurrence[] | undefined, tail: Occurrence | undefined;
    function split() {
      if (children) return;
      const result: Occurrence[] = [];
      if (heap.kind(word) === 'pair') {
        let cursor = word;
        const seen = new Set<Word>();
        while (heap.kind(cursor) === 'pair') {
          if (seen.has(cursor)) throw Error(file + ':' + start + ': cyclic form in expression position');
          seen.add(cursor);
          result.push(wrap(heap.get(cursor, 0)));
          cursor = heap.get(cursor, 1);
        }
        if (cursor !== nil) tail = wrap(cursor);
      }
      children = result;
    }
    return { value: word, file, start, end,
      get children() { split(); return children!; },
      get tail() { split(); return tail; },
    };
  }
  return wrap(value);
}

/** A #n# reference is a leaf in the source tree, even when it denotes a
 * list. Materialize list syntax at the reference site only when a caller
 * requests code, including bindings and lambda lists. */
export function asSyntax(world: World, form: Occurrence): Occurrence {
  return world.heap.kind(form.value) === 'pair' && !form.children.length
    ? occurrence(world, form.value, form) : form;
}

/** CL has one function namespace. Both the compiler and FDEFINITION use
 * the accessor symbol's identity to resolve a compound writer name. */
export function functionName(world: World, name: Word): Word {
  const h = world.heap;
  if (h.kind(name) === 'symbol') return name;
  if (h.kind(name) === 'pair' && h.get(name, 0) === world.cl('SETF')) {
    const tail = h.get(name, 1);
    if (h.kind(tail) === 'pair' && h.get(tail, 1) === world.nil && h.kind(h.get(tail, 0)) === 'symbol')
      return world.setter(h.get(tail, 0));
  }
  // Diagnose the complete name, including when a dotted tail is invalid.
  return h.scope(keep => {
    keep(name);
    const s = new Syntax(world, keep), symbol = world.cl('SYMBOL');
    const setter = s.call('CONS', s.call('EQL', world.cl('SETF')), s.call('CONS', symbol, world.cl('NULL')));
    return typeFault(world, name, s.call('OR', symbol, setter), 'expected a function name');
  });
}
