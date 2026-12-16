import type { Word } from './heap.ts';
import type { HostCode } from './machine.ts';
import type { World } from './world.ts';
import { index, octets, vector, type Read, type Ref } from './wire.ts';

// The entries here are not traced. A fresh kernel supplies these bindings.
// An image contains their names, never their numeric indices in Machine.host.
export interface Bindings {
  code: ReadonlyMap<string, HostCode>;
  methods: ReadonlyMap<string, Word>;
}

export function encoder(w: World, bindings: Bindings, live = (_: Word) => true) {
  const h = w.heap, ids = new Map<Word, number>();
  const names = new Map(Array.from(bindings.code, ([key, { code }]) => [code, key]));
  const methods = new Map(Array.from(bindings.methods, ([key, method]) => [method, key]));
  const ref: Ref = x => {
    const known = ids.get(x);
    if (known !== undefined) return known;
    const id = ids.size;
    ids.set(x, id);
    return id;
  };

  function save(x: Word) {
    const kind = h.kind(x);
    const fields = (start = 0) => Array.from({ length: h.length(x) - start }, (_, i) => ref(h.get(x, i + start)));
    switch (kind) {
      case 'symbol': {
        const s = w.symbol(x);
        return [kind, s.name, s.home?.name ?? null, s.accessor === undefined ? null : ref(s.accessor)];
      }
      case 'integer': return [kind, h.limbs(x)];
      case 'fixnum': return [kind, String(x)];
      case 'character': return [kind, h.characterValue(x)];
      case 'string': return [kind, h.text(x)];
      case 'octet-vector': return [kind, h.octets(x)];
      case 'bit-vector': return [kind, Array.from({length: h.length(x)}, (_, i) => h.get(x, i) ? '1' : '0').join('')];
      case 'float': {
        const bits = new BigInt64Array(new Float64Array([h.floatValue(x)]).buffer)[0];
        return [kind, String(bits), h.floatFormat(x)];
      }
      case 'closure': {
        const code = h.get(x, 0);
        if (code >= 0n) return [kind, Number(h.integerValue(code)), fields(1)];
        const name = names.get(code);
        if (!name) throw Error('cannot save an unregistered host procedure');
        return ['host', name, fields(1)];
      }
      case 'weak': {
        const target = h.get(x, 0);
        return [kind, [ref(live(target) ? target : w.nil)]];
      }
      case 'record': if (methods.has(x)) return ['method', methods.get(x)];
    }
    return [kind, fields()];
  }

  return { ref, finish() {
    const data: unknown[] = [];
    // Map iteration visits entries added while following a field. Reserve
    // each number before examining any children, including cyclic edges.
    for (const x of ids.keys()) data.push(save(x));
    return data;
  } };
}

// Each numeric limb, raw float payload and encoded fixnum is a signed i64.
// Decimal representation needs at most 19 digits plus the optional sign.
function signed(x: unknown) {
  if (typeof x !== 'string' || !/^-?(?:0|[1-9][0-9]{0,18})$/.test(x)) throw Error('invalid signed image word');
  const v = BigInt(x);
  if (BigInt.asIntN(64, v) !== v) throw Error('invalid signed image word');
  return v;
}

function str(value: unknown) {
  if (typeof value !== 'string') throw Error('expected a string in image');
  return value;
}

type Fill = { target: Word; start: number; fields: unknown[] };

/** Keep the allocation table rooted while the caller restores metadata.
 * No pointer into the source arena survives this operation. */
export function decodeArena<T>(w: World, bindings: Bindings, data: unknown,
    install: (read: Read, objects: readonly Word[]) => T): T {
  const h = w.heap, records = vector(data), objects: Word[] = [];
  const fill: Fill[] = [], setters: number[] = [], ratios: number[] = [], complexes: number[] = [];
  const read: Read = (id, symbol = false) => {
    const value = objects[index(id)];
    if (value === undefined || (symbol && h.kind(value) !== 'symbol')) throw Error('invalid image reference');
    return value;
  };

  function reserve(row: unknown[], id: number): Word | undefined {
    const [kind, payload, extra, accessor] = row;
    vector(row, kind === 'symbol' ? 4 : kind === 'closure' || kind === 'host' || kind === 'float' ? 3 : 2);
    switch (kind) {
      case 'symbol': {
        const name = str(payload);
        if (accessor !== null) { setters.push(id); return; }
        if (extra !== null) {
          // Preserve symbols already captured by host code in the fresh
          // kernel. Inherited symbols do not count as present identities.
          const pkg = w.findPackage(str(extra)), match = pkg?.find(name);
          if (match !== undefined && w.symbol(match).home === pkg) return match;
        }
        return w.uninterned(name);
      }
      case 'character': return h.character(str(payload));
      case 'string': return h.string(str(payload));
      case 'octet-vector': return h.fromOctets(octets(payload));
      case 'bit-vector': return h.bits(str(payload));
      case 'integer': return h.fromLimbs(vector(payload).map(signed));
      case 'fixnum': {
        const word = signed(payload);
        if ((word & 1n) !== 0n) throw Error('invalid fixnum in image');
        return word;
      }
      case 'float': {
        const value = new Float64Array(new BigInt64Array([signed(payload)]).buffer)[0];
        if (!(extra === 'double' || (extra === 'single' && Math.fround(value) === value)))
          throw Error('invalid float in image');
        return h.float(value, extra);
      }
      case 'ratio': ratios.push(id); return;
      case 'complex': complexes.push(id); return;
      case 'method': {
        const found = bindings.methods.get(str(payload));
        if (found === undefined) throw Error('missing kernel method ' + payload);
        return found;
      }
      case 'host': case 'closure': {
        let code: Word;
        const fields = vector(extra);
        if (kind === 'host') {
          const entry = bindings.code.get(str(payload));
          if (!entry || fields.length !== (entry.procedure === undefined ? 1 : 0))
            throw Error('missing or incompatible image binding ' + payload);
          if (entry.procedure !== undefined) return entry.procedure;
          code = entry.code;
        } else {
          code = h.integer(BigInt(index(payload)));
          if (!fields.length) throw Error('missing closure pool');
        }
        const target = h.allocate('closure', [code, ...Array<Word>(fields.length).fill(w.nil)]);
        fill.push({ target, fields, start: 1 });
        return target;
      }
      case 'pair': case 'array': case 'vector': case 'cell': case 'record': case 'weak': {
        const fields = vector(payload);
        const target = h.allocate(kind, Array<Word>(fields.length).fill(w.nil));
        fill.push({ target, fields, start: 0 });
        return target;
      }
      default: throw Error('unknown image object tag');
    }
  }

  const keep = new Set<Word>();
  const release = h.roots(() => keep);
  function publish(i: number, x: Word) {
    if (keep.has(x)) throw Error('duplicate identity in image');
    objects[i] = x;
    keep.add(x);
  }
  try {
    for (let i = 0; i < records.length; i++) {
      const value = reserve(vector(records[i]), i);
      if (value !== undefined) publish(i, value);
    }
    for (const i of setters) {
      const [,name,,id] = vector(records[i]);
      const word = w.setter(read(index(id), true));
      if (w.symbol(word).name !== name) throw Error('invalid setter name in image');
      publish(i, word);
    }
    // Immutable compound numbers can only refer to lower numeric levels.
    for (const i of ratios.concat(complexes)) {
      const [kind, payload] = vector(records[i]);
      const [a,b] = vector(payload, 2);
      publish(i, h.fromParts(kind === 'ratio' ? 'ratio' : 'complex', read(index(a),false), read(index(b),false)));
    }
    for (const { target, fields, start } of fill)
      for (let i = 0; i < fields.length; i++) h.set(target, start + i, read(index(fields[i]), false));
    return install(read, objects);
  } finally { release(); }
}
