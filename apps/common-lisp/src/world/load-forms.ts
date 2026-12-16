import type { Classes } from './classes.ts';
import { fault } from './faults.ts';
import type { MethodTable } from './generics.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import { structureStart } from './structures.ts';
import { Syntax } from './syntax.ts';
import type { World } from './world.ts';

function lookup(s: Syntax, cls: Word) {
  const { types, nil } = s.world;
  const name = types.className(cls);
  if (name === undefined || name === nil || types.findClass(name) !== cls)
    fault('cannot save a class without a proper name', 'ERROR');
  return s.call('FIND-CLASS', s.quote(name));
}

/** Produce ordinary forms. In particular the quoted receiver is a reference
 * to the original, so both SUBST + EVAL and the file linker can replace it. */
export function installLoadForms(w: World, m: Machine, methods: MethodTable, classes: Classes) {
  const { types, heap: h, nil } = w;
  const name = w.cl('MAKE-LOAD-FORM');
  const install = (kind: string, body: (args: Word[]) => Word[]) =>
    methods.builtin(name, [types.requireClass(w.cl(kind))], body, { optional: 1 });
  const missing = () => fault('object needs a MAKE-LOAD-FORM method', 'ERROR');
  install('STANDARD-OBJECT', missing);
  install('CONDITION', missing);
  const structure = install('STRUCTURE-OBJECT', missing);
  install('CLASS', ([cls]) => h.scope(keep => [lookup(new Syntax(w, keep), cls)]));

  // Initialization can fill a read-only slot, exactly like a constructor.
  // Resolve by name and recheck its type in the receiving world.
  m.define('CTK:%RESTORE-FIELD', 3, ([obj, key, value]) => {
    const field = w.structures.of(obj)?.fields.find(f => f.name === key);
    if (!field) fault('missing structure field', 'ERROR');
    w.structures.check(field, value);
    h.set(obj, structureStart + field.offset, value);
    return [value];
  });
  m.define('MAKE-LOAD-FORM-SAVING-SLOTS', [1], args => h.scope(keep => {
    const s = new Syntax(w, keep), obj = args[0], slots = w.keyword('SLOT-NAMES');
    const options = parseKeywords(w, args, 1, [slots, w.keyword('ENVIRONMENT')]);
    const names = options.has(slots) ? s.items(options.get(slots)!) : classes.slotNames(obj, true);
    const create = s.call('ALLOCATE-INSTANCE', lookup(s, types.classOf(obj)));
    const receiver = s.quote(obj), assignments: Word[] = [];
    const shape = w.structures.of(obj);
    for (const key of names) {
      const quoted = s.quote(key);
      if (m.call(w.cl('SLOT-BOUNDP'), [obj, key])[0] === nil) {
        assignments.push(s.call('SLOT-MAKUNBOUND', receiver, quoted));
        continue;
      }
      const value = s.quote(keep(m.call(w.cl('SLOT-VALUE'), [obj, key])[0] ?? nil));
      assignments.push(shape ? s.internal('%RESTORE-FIELD', receiver, quoted, value)
        : s.call('SETF', s.call('SLOT-VALUE', receiver, quoted), value));
    }
    return [create, s.call('PROGN', ...assignments)];
  }));

  // The existing compact structure encoding also verifies the layout on
  // load. An applicable user method takes priority over that representation.
  return (obj: Word) => {
    if (h.kind(obj) !== 'record' || !h.length(obj)) return false;
    if (w.structures.of(obj)) return methods.overridden(name, [obj], structure);
    const tag = h.get(obj, 0);
    return tag === types.instanceTag || types.isClass(obj) || types.derives(tag, w.cl('CONDITION'));
  };
}
