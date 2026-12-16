import type { Word } from './heap.ts';
import type { Syntax } from './syntax.ts';

type Part = { form: Word, splice?: boolean };

/** Consume one level of backquote. At greater depths a comma is syntax
 * for the next expansion. Only its argument moves one level closer. */
export function quasiquote(s: Syntax, template: Word): Word {
  const { heap, nil } = s.world;
  const ctk = s.world.package('CTK');
  const back = ctk.intern('QUASIQUOTE'), comma = ctk.intern('UNQUOTE');
  const markers = new Set([back, comma, ctk.intern('UNQUOTE-SPLICING'), ctk.intern('UNQUOTE-NSPLICING')]);
  const active = new Set<Word>();

  function single(part: Part) {
    if (part.splice) throw Error('backquote splice requires a list or vector element');
    return part.form;
  }
  function marker(head: Word, rest: Word, depth: number): Part {
    const args = s.items(rest);
    if (args.length !== 1) throw Error('expected one backquote marker argument');
    if (head !== back && depth === 1) return { form: args[0], splice: head !== comma };
    const part = walk(args[0], depth + (head === back ? 1 : -1));
    const wrap = (x: Word) => s.call('LIST', s.quote(head), x);
    if (!part.splice) return { form: wrap(part.form) };
    // For ,,@xs each element becomes a separate comma form at the next
    // expansion. The same distribution applies to ,@,@xs and deeper nests.
    const x = s.fresh();
    const wrapEach = s.call('FUNCTION', s.call('LAMBDA', s.list(x), wrap(x)));
    return { form: s.call('MAPCAR', wrapEach, part.form), splice: true };
  }

  function sequence(word: Word, vector: boolean, depth: number): Word {
    const pieces: Word[] = [], group: Word[] = [];
    function flush() {
      if (group.length) pieces.push(s.call('LIST', ...group));
      group.length = 0;
    }
    function element(value: Word) {
      const part = walk(value, depth);
      if (part.splice) {
        flush();
        pieces.push(part.form);
      } else group.push(part.form);
    }
    let tail = nil;
    if (vector) {
      for (let i = 0; i < heap.length(word); i++) element(heap.get(word, i));
      if (!pieces.length) return s.call('VECTOR', ...group);
    } else {
      const seen = new Set<Word>();
      tail = word;
      // An escaped dotted tail is physically a pair whose car is a marker.
      while (heap.kind(tail) === 'pair' && !markers.has(heap.get(tail, 0))) {
        if (seen.has(tail)) throw Error('circular backquote template');
        seen.add(tail);
        element(heap.get(tail, 0));
        tail = heap.get(tail, 1);
      }
    }
    const end = tail === nil ? s.call('LIST', ...group)
      : s.call('LIST*', ...group, single(walk(tail, depth)));
    const list = pieces.length ? s.call('APPEND', ...pieces, end) : end;
    return vector ? s.call('APPLY', s.call('FUNCTION', s.world.cl('VECTOR')), list) : list;
  }

  function walk(word: Word, depth: number): Part {
    const kind = heap.kind(word);
    if (kind !== 'pair' && kind !== 'vector') return { form: s.quote(word) };
    if (active.has(word)) throw Error('circular backquote template');
    active.add(word);
    const part = kind === 'pair' && markers.has(heap.get(word, 0))
      ? marker(heap.get(word, 0), heap.get(word, 1), depth)
      : { form: sequence(word, kind === 'vector', depth) };
    active.delete(word);
    return part;
  }
  return single(walk(template, 1));
}
