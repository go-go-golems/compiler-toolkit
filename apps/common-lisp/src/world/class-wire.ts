import type { Access, Definition, Effective, Slot } from './class-forms.ts';
import type { Layout } from './class-layouts.ts';
import { entries, flag, id, index, integer, list, optional, row, unique, value, type Field } from './wire.ts';

// An effective class-allocated slot and its direct declaration must retain
// the same mutable cell, even across several obsolete layouts. Number these
// host cells once per class table. First use supplies the one-field record,
// later uses carry its ordinal. Lisp objects still use the common arena.
type Shared = NonNullable<Slot['shared']>;
export function classFields() {
  const ids = new Map<Shared, number>(), cells: Shared[] = [];
  const content = row<Shared>({ value: optional(value) });
  const shared: Field<Shared> = {
    write(cell, ref) {
      const old = ids.get(cell);
      if (old !== undefined) return old;
      ids.set(cell, ids.size);
      return content.write(cell, ref);
    },
    read(v, read) {
      if (Array.isArray(v)) {
        const cell = content.read(v, read);
        cells.push(cell);
        return cell;
      }
      const cell = cells[index(v)];
      if (!cell) throw Error('unknown shared slot in image');
      return cell;
    },
    map: content.map,
  };
  const direct = row<Slot>({
    name: value, keys: list(value), init: optional(value), type: optional(value),
    doc: optional(value), shared: optional(shared),
  });
  const definition = row<Definition>({
    slots: entries(value, direct), defaults: entries(value, value),
    access: entries(value, row<Access>({ write: flag, slot: value })),
    report: optional(value), doc: optional(value),
  });
  const effective = row<Effective>({
    name: value, keys: unique(value), types: list(value), init: optional(value),
    shared: optional(shared), index: integer,
  });
  const layout = row<Layout>({
    owner: value, order: list(value), size: id, slots: entries(value, effective),
    defaults: entries(value, value), initargs: list(value),
  });
  return { definition, layout };
}
