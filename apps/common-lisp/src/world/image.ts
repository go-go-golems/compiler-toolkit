import { Documented } from '@go-go-golems/compiler-toolkit';
import { verifyArrays } from './arrays.ts';
import { frame, unframe, type ArtifactLimits } from './artifact.ts';
import type { Deployment } from './backend.ts';
import { fromCore } from './bytecode.ts';
import type { Classes } from './classes.ts';
import type { Conditions } from './conditions.ts';
import { decodeCore, encodeCore } from './core-wire.ts';
import type { Paths } from './files.ts';
import type { Generics } from './generics.ts';
import { reindexTable } from './hash-tables.ts';
import type { Word } from './heap.ts';
import { decodeArena, encoder } from './image-arena.ts';
import { startupModules } from './library.ts';
import { sources } from './library-sources.ts';
import type { Machine } from './machine.ts';
import type { Directory, Part, Path } from './pathnames.ts';
import type { Platform } from './platform.ts';
import type { Reading } from './read.ts';
import type { Streams } from './streams.ts';
import { isTable } from './table-storage.ts';
import { entries, flag, id, list, oneOf, optional, replace, row, scalar, text, value, vector, type Read } from './wire.ts';

// This revision covers the saved kernel bindings and class graph too.
// Library digests cannot detect bootstrap changes in the TypeScript host.
const format = 'CTK-IMAGE/3';
type Entry = { package: string; name: string };
type Settings = { entry?: Entry };

export class Image extends Documented<Settings> {
  private selected?: Entry;
  private readonly write: (entry?: Entry) => Uint8Array;

  constructor(write: (entry?: Entry) => Uint8Array, entry?: Entry) {
    super();
    this.write = write;
    this.selected = entry;
    this.doc({ summary: 'Save a quiescent Lisp session. The optional entry runs only on an explicit start.' });
  }

  entry(pkg: string, name: string) { this.selected = { package: pkg, name }; return this; }
  protected settings() { return this.describe(); }
  describe(): Settings { return { entry: this.selected && { ...this.selected } }; }
  save() { return this.write(this.selected); }
}

type Runtime = {
  machine: Machine; classes: Classes; generics: Generics; conditions: Conditions;
  reading: Reading; streams: Streams; paths: Paths; platform: Platform; backend?: Deployment;
};
const part = scalar<Part>(v => {
  if (v === null || typeof v === 'string') return v;
  if (typeof v === 'object' && 'version' in v && typeof v.version === 'string' && /^\d+$/.test(v.version))
    return { version: v.version };
  if (typeof v === 'object' && 'key' in v) {
    const marker = oneOf('UNSPECIFIC', 'NEWEST', 'WILD', 'WILD-INFERIORS', 'UP', 'BACK');
    return { key: marker.read(v.key, noWords) };
  }
  throw Error('invalid pathname component in image');
});
function noWords(): never { throw Error('unexpected reference in pathname'); }
const directory = scalar<Directory>(v => {
  if (v === null || v === 'UNSPECIFIC') return v;
  if (typeof v !== 'object' || !('absolute' in v) || !('parts' in v)) throw Error('invalid pathname directory in image');
  return { absolute: flag.read(v.absolute, noWords), parts: list(part).read(v.parts, noWords) };
});
const pathname = row<Path>({ logical: flag, host: part, device: part, directory, name: part, type: part, version: part });
const translations = entries(text, list(row({ from: pathname, to: pathname })));
const nullableText = scalar(v => v === null ? null : text.read(v, noWords));
const section = scalar(x => x); // Each owner validates its own record.
const library = list(row({ units: id, literals: id, initializers: id }));
type Library = ReturnType<typeof library.read>;
const data = row({
  entry: optional(row<Entry>({ package: text, name: text })), digests: list(text), library,
  names: section, nominal: section, structures: section, layouts: section,
  conditions: section, generics: section, tables: section, reading: section, pretty: section,
  formatters: section, streams: section, translations, docs: entries(value, nullableText),
  exits: text, pools: list(row({ pool: value, core: section })),
});

function bindings({ machine, generics }: Runtime) { return { code: machine.hostCode(), methods: generics.builtins }; }

export function entryPoint(m: Machine, entry?: Entry) {
  if (!entry) throw Error('image has no entry point');
  const name = m.world.package(entry.package).find(entry.name);
  if (name === undefined || !m.world.symbol(name).function.bound)
    throw Error('missing image entry ' + entry.package + ':' + entry.name);
  return name;
}

export function saveImage(rt: Runtime, library: Library, entry?: Entry) {
  const { machine, conditions, generics, streams, classes, reading, paths, platform } = rt;
  const w = machine.world, h = w.heap;
  if (entry) entryPoint(machine, entry);
  generics.lookup.clear();
  h.collect();
  platform.assertIdle();
  const live = h.imageLiveness(), owners = new Set([...h.owners()].filter(live));
  const include = (key: Word) => {
    owners.delete(key);
    return live(key);
  };
  const out = encoder(w, bindings(rt), live), { ref } = out;
  const units = machine.definitions();
  const payload = data.write({
    entry, digests: sources.map(s => s.sha256), library, names: w.saveNames(ref, include), nominal: w.types.saveTypes(ref, live),
    structures: w.structures.save(ref), layouts: classes.layouts.save(ref, include, live),
    conditions: conditions.classes.save(ref, live), generics: generics.save(ref, include),
    tables: w.readtables.save(ref, include), reading: reading.save(ref, include),
    pretty: conditions.output.pretty.save(ref, include), formatters: conditions.output.formatter.save(ref, include),
    streams: streams.save(ref, include),
    translations: new Map(Array.from(paths.translations, ([k, rules]) => [k, rules.map(([from, to]) => ({ from, to }))])),
    docs: new Map([...units.docs].filter(([word]) => live(word))), exits: units.exits,
    pools: units.pools.filter(({ pool }) => include(pool)).map(({ pool, core }) =>
      ({ pool, core: encodeCore(core, ref) })),
  }, ref);
  if (owners.size) throw Error('cannot save live host metadata without an image owner');
  return frame(format, [out.finish(), payload]);
}

export function readImage(bytes: Uint8Array, limits?: ArtifactLimits) {
  return vector(unframe(format, bytes, limits), 2);
}

function programs(machine: Machine, saved: ReturnType<typeof data.read>, read: Read, objects: readonly Word[]) {
  const h = machine.world.heap;
  const programs = new Map<Word, ReturnType<typeof fromCore>>();
  for (const { pool, core } of saved.pools) {
    const graph = fromCore(decodeCore(core, read)), program = graph.get('bytecode');
    if (programs.has(pool) || h.kind(pool) !== 'vector' || h.length(pool) !== program.literals.length ||
        program.literals.some((x, i) => h.get(pool, i) !== x))
      throw Error('invalid literal pool in image');
    programs.set(pool, graph);
  }
  for (const fn of objects) {
    if (h.kind(fn) !== 'closure' || h.get(fn, 0) < 0n) continue;
    const index = Number(h.integerValue(h.get(fn, 0)));
    const program = programs.get(h.get(fn, 1))?.get('bytecode'), code = program?.functions[index];
    if (!program || !code || code.captures.length + 2 !== h.length(fn))
      throw Error('invalid program closure in image');
    for (const [i, slot] of code.captures.entries()) {
      if (program.bindings[slot].indirect && h.kind(h.get(fn, i + 2)) !== 'cell')
        throw Error('invalid captured cell in image');
    }
  }
  return programs;
}

export function restoreImage(rt: Runtime, [arena, body]: unknown[]) {
  const { machine, conditions, generics, streams, classes, reading, paths, platform, backend } = rt;
  const w = machine.world, h = w.heap;
  platform.assertIdle();
  const restored = decodeArena(w, bindings(rt), arena, (read, objects) => {
    const saved = data.read(body, read);
    if (saved.library.length !== startupModules.length || saved.digests.length !== sources.length ||
        sources.some((s, i) => s.sha256 !== saved.digests[i]))
      throw Error('image requires a different Lisp library');
    if (!/^\d+$/.test(saved.exits)) throw Error('invalid control identity in image');
    verifyArrays(h, objects.filter(word => h.kind(word) === 'array'));
    w.restoreNames(saved.names, read);
    w.types.restoreTypes(saved.nominal, read);
    w.structures.restore(saved.structures, read);
    classes.layouts.restore(saved.layouts, read);
    conditions.classes.restore(saved.conditions, read);
    generics.restore(saved.generics, read);
    w.readtables.restore(saved.tables, read);
    reading.restore(saved.reading, read);
    conditions.output.pretty.restore(saved.pretty, read);
    conditions.output.formatter.restore(saved.formatters, read);
    streams.restore(saved.streams, read);
    replace(paths.translations, new Map(Array.from(saved.translations, ([k, rules]) =>
      [k, rules.map(({ from, to }): [Path, Path] => [from, to])])));
    for (const table of objects) if (isTable(w, table)) reindexTable(w, table);
    if (saved.entry) entryPoint(machine, saved.entry);
    const units = programs(machine, saved, read, objects);
    machine.recover(saved.docs, saved.exits);
    h.verify();
    for (const [pool, graph] of units) machine.installPool(pool, graph, backend);
    return { entry: saved.entry, library: saved.library };
  });
  h.collect();
  h.verify();
  return restored;
}

export { format as imageFormat };
