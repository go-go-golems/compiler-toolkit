import { value, vector, type Read, type Ref } from './wire.ts';
import { typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import type { Machine } from './machine.ts';
import type { Registration } from './primitives.ts';
import { Readtable, type CaseMode } from './readtable.ts';
import type { World } from './world.ts';

const modes: CaseMode[] = ['upcase', 'downcase', 'preserve', 'invert'];

/** A bare World can read syntax without allocating a Lisp object. Once the
 * VM is installed the global cell and its dynamic bindings are authoritative. */
export class Readtables {
  private readonly world: World;
  private initial?: Readtable = new Readtable();
  private special?: Word;
  private readonly tables = new Map<Word, Readtable>();
  private readonly handles = new Map<Readtable, Word>();

  constructor(world: World) { this.world = world; }

  private word(table: Readtable): Word {
    const known = this.handles.get(table);
    if (known !== undefined) return known;
    const w = this.world, word = w.heap.allocate('record', [w.cl('READTABLE')]);
    return this.register(word, table);
  }

  save(ref: Ref, include: (word: Word) => boolean) {
    return [...this.tables].filter(([word]) => include(word)).map(([word, table]) => [ref(word), table.save(ref)]);
  }

  restore(data: unknown, read: Read) {
    this.tables.clear();
    this.handles.clear();
    for (const item of vector(data)) {
      const [id, saved] = vector(item, 2);
      const table = new Readtable();
      table.restore(saved, read);
      this.register(value.read(id, read), table);
    }
  }

  private register(word: Word, table: Readtable) {
    this.tables.set(word, table);
    this.handles.set(table, word);
    this.world.heap.attach(word, () => table.references(), () => {
      this.tables.delete(word);
      this.handles.delete(table);
    });
    return word;
  }

  table(word: Word) {
    return this.tables.get(word) ?? typeFault(this.world, word, 'READTABLE', 'expected a readtable');
  }

  current(lookup?: (name: Word) => Word): Readtable {
    if (this.special === undefined) return this.initial!;
    return this.table(lookup ? lookup(this.special) : this.world.symbol(this.special).value.get());
  }

  replace(table: Readtable) {
    if (this.special === undefined) this.initial = table;
    else this.world.symbol(this.special).value.set(this.word(table));
  }

  install(machine: Machine, { one, test }: Registration) {
    const w = this.world;
    if (this.special === undefined) {
      this.special = w.cl('*READTABLE*');
      const symbol = w.symbol(this.special);
      symbol.special = true;
      symbol.value.set(this.word(this.initial!));
      this.initial = undefined;
    }
    const name = this.special;
    test('READTABLEP', 1, ([x]) => this.tables.has(x));
    one('COPY-READTABLE', [0, 2], ([from = machine.value(name), to = w.nil]) => {
      const source = from === w.nil ? new Readtable() : this.table(from);
      if (to === w.nil) return this.word(from === w.nil ? source : source.copy());
      source.copy(this.table(to));
      return to;
    });
    one('READTABLE-CASE', 1, ([x]) => w.keyword(this.table(x).caseMode.toUpperCase()));
    one('SETF:READTABLE-CASE', 2, ([value, x]) => {
      const mode = modes.find(m => value === w.keyword(m.toUpperCase()));
      if (!mode) typeFault(w, value, 'KEYWORD', 'expected a readtable case mode');
      this.table(x).case(mode);
      return value;
    });
  }
}
