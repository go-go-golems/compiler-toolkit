/** CTK compiled files carry typed Core and a single indexed literal graph.
 * No VM instruction or compiler-heap handle is accepted from disk. */
import { verifyArrayLayouts } from './arrays.ts';
import { artifactItems, frame, unframe, type ArtifactLimits } from './artifact.ts';
import { decodeCore, encodeCore } from './core-wire.ts';
import type { Directory, Part, Path } from './pathnames.ts';
import { gcd } from './real.ts';
import type { Literal, Unit } from './unit.ts';
import { index, octets, vector } from './wire.ts';

export const fileFormat = 'CTK-FASL/1';
export const fileRuntime = 'ctk-cl-core/2';

function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw Error('invalid compiled file ' + why);
}
function flag(x: unknown) {
  check(typeof x === 'boolean', 'flag');
  return x;
}
function text(x: unknown) {
  check(typeof x === 'string' && !/[\ud800-\udfff]/u.test(x), 'text');
  return x;
}

// Preserve distinctions that a namestring alone would erase, e.g. a literal
// "WILD" string and the :WILD marker, or UNSPECIFIC and an absent component.
function part(x: Part) {
  return x === null || typeof x === 'string' ? x : 'key' in x ? ['key', x.key] : ['version', x.version];
}
function readPart(x: unknown, role: 'component' | 'directory' | 'version' = 'component'): Part {
  if (x === null && role !== 'directory') return x;
  if (typeof x === 'string' && role !== 'version') return text(x);
  const [tag, key] = vector(x, 2);
  if (tag === 'version' && role === 'version') {
    const version = text(key);
    check(/^[1-9]\d*$/.test(version), 'pathname version');
    return { version };
  }
  check(tag === 'key', 'pathname marker');
  if (key === 'WILD' || (key === 'UNSPECIFIC' && role !== 'directory') ||
      (key === 'NEWEST' && role === 'version') ||
      (role === 'directory' && (key === 'WILD-INFERIORS' || key === 'UP' || key === 'BACK'))) return { key };
  throw Error('invalid compiled file pathname marker');
}
function path(p: Path) {
  const dir = p.directory;
  return [p.logical, part(p.host), part(p.device),
    !dir || dir === 'UNSPECIFIC' ? dir : [dir.absolute, dir.parts.map(part)],
    part(p.name), part(p.type), part(p.version)];
}
function readPath(x: unknown): Path {
  const [logical, host, device, dir, name, type, version] = vector(x, 7);
  let directory: Directory;
  if (dir === null || dir === 'UNSPECIFIC') directory = dir;
  else {
    const [absolute, parts] = vector(dir, 2);
    directory = { absolute: flag(absolute), parts: vector(parts).map(x => readPart(x, 'directory')) };
  }
  check(!logical || typeof host === 'string', 'logical pathname host');
  return { logical: flag(logical), host: readPart(host), device: readPart(device), directory,
    name: readPart(name), type: readPart(type), version: readPart(version, 'version') };
}

// Single floats are already rounded, and held in binary64 by the heap.
// Preserve their exact stored bits and their declared precision separately.
function encodeLiteral(l: Literal) {
  const { kind } = l;
  switch (l.kind) {
    case 'integer': return [kind, l.value.toString(16)];
    case 'float': {
      const bits = new DataView(new ArrayBuffer(8));
      bits.setFloat64(0, l.value);
      return [kind, l.format, bits.getBigUint64(0).toString(16).padStart(16, '0')];
    }
    case 'ratio': return [kind, l.numerator.toString(16), l.denominator.toString(16)];
    case 'component': return [kind, l.ratio, l.index];
    case 'complex': return [kind, l.real, l.imag];
    case 'pathname': return [kind, path(l.value)];
    case 'character': case 'string': case 'bit-vector': case 'octet-vector': return [kind, l.value];
    case 'symbol': return [kind, l.name, l.home ?? null];
    case 'setter': return [kind, l.accessor];
    case 'pair': case 'array': case 'vector': return [kind, l.fields];
    case 'structure': return [kind, l.name, l.lineage, l.fields,
      l.layout.map(f => [f.name, f.owner, f.type, f.fixed])];
    case 'load-time-value': return [kind, l.readOnly];
  }
}

export function encodeUnit(file: string, units: Unit[], literals: Literal[]) {
  return frame(fileFormat, [fileRuntime, [], file, literals.length, units.length,
    literals.map(encodeLiteral),
    units.map(u => [u.destination ?? null, encodeCore(u.program.core, Number)])]);
}

function decodeLiterals(records: unknown[], slot: (v: unknown) => number, work: number): Literal[] {
  function integer(v: unknown) {
    const hex = text(v);
    check(/^(?:0|-?[1-9a-f][\da-f]*)$/.test(hex), 'integer');
    const negative = hex.startsWith('-');
    const digits = negative ? hex.slice(1) : hex;
    // Heap.integer peels one signed 64-bit limb per shift. Bound cumulative
    // limb copying (including the cost of normalizing ratios), before BigInt.
    work -= Math.ceil(digits.length / 16) ** 2;
    check(work >= 0, 'integer work limit');
    const magnitude = BigInt('0x' + digits);
    return negative ? -magnitude : magnitude;
  }
  return records.map(record => {
    const r = vector(record), [kind, a, b] = r;
    if (r.length === 2) switch (kind) {
      case 'integer': return { kind, value: integer(a) };
      case 'octet-vector': return { kind, value: octets(a) };
      case 'character': {
        const value = text(a), cp = value.codePointAt(0);
        check(cp !== undefined && value === String.fromCodePoint(cp), 'character');
        return { kind, value };
      }
      case 'string': case 'bit-vector': {
        const value = text(a);
        if (kind === 'bit-vector') check(!/[^01]/.test(value), 'bit vector');
        // These compact records expand to a Lisp word per character/bit.
        // UTF-16 length bounds the number of Unicode scalar values.
        work -= value.length;
        check(work >= 0, 'literal work limit');
        return { kind, value };
      }
      case 'pathname': return { kind, value: readPath(a) };
      case 'setter': return { kind, accessor: slot(a) };
      case 'pair': case 'array': case 'vector':
        return { kind, fields: vector(a, kind === 'pair' ? 2 : undefined).map(slot) };
      case 'load-time-value': return { kind, readOnly: flag(a) };
    }
    if (r.length === 3) switch (kind) {
      case 'float': {
        check((a === 'single' || a === 'double') && /^[\da-f]{16}$/.test(text(b)), 'float bits');
        const bits = new DataView(new ArrayBuffer(8));
        bits.setBigUint64(0, BigInt('0x' + b));
        const value = bits.getFloat64(0);
        check(Number.isFinite(value) && (a !== 'single' || value === Math.fround(value)), 'float precision');
        return { kind, format: a, value };
      }
      case 'ratio': {
        const numerator = integer(a), denominator = integer(b);
        check(denominator > 1n && gcd(numerator, denominator) === 1n, 'ratio');
        return { kind, numerator, denominator };
      }
      case 'component':
        check(b === 0 || b === 1, 'component');
        return { kind, ratio: slot(a), index: b };
      case 'complex': return { kind, real: slot(a), imag: slot(b) };
      case 'symbol': return { kind, name: text(a), home: b === null ? undefined : text(b) };
    }
    if (kind === 'structure' && r.length === 5) {
      const fields = vector(r[3]).map(slot);
      return { kind, name: slot(a), lineage: vector(b).map(slot), fields,
        layout: vector(r[4], fields.length).map(field => {
          const [name, owner, type, fixed] = vector(field, 4);
          return { name: slot(name), owner: slot(owner), type: slot(type), fixed: flag(fixed) };
        }) };
    }
    throw Error('invalid compiled file literal record');
  });
}

function validate(literals: Literal[]) {
  const symbol = (id: number) => check(literals[id].kind === 'symbol', 'symbol reference');
  const arrays: number[] = [];
  for (const [i, l] of literals.entries()) switch (l.kind) {
    case 'setter': symbol(l.accessor); break;
    case 'component': {
      const ratio = literals[l.ratio];
      check(ratio.kind === 'ratio', 'ratio reference');
      const v = l.index ? ratio.denominator : ratio.numerator;
      check(BigInt.asIntN(63, v) !== v, 'bignum component');
      break;
    }
    case 'complex': {
      const a = literals[l.real], b = literals[l.imag];
      const rational = (l: Literal) => l.kind === 'integer' || l.kind === 'ratio' || l.kind === 'component';
      check((rational(a) && rational(b) && !(b.kind === 'integer' && b.value === 0n)) ||
        (a.kind === 'float' && b.kind === 'float' && a.format === b.format), 'complex components');
      break;
    }
    case 'structure':
      symbol(l.name);
      l.lineage.forEach(symbol);
      for (const field of l.layout) { symbol(field.name); symbol(field.owner); }
      break;
    case 'array': arrays.push(i); break;
  }
  const lengths = new Map<number, number>();
  verifyArrayLayouts(arrays, i => {
    const l = literals[i];
    switch (l.kind) {
      case 'symbol': return l.name === 'NIL' && l.home === 'COMMON-LISP' ? 'nil' : undefined;
      case 'integer': return Number(l.value);
      case 'array': return { fields: l.fields };
      case 'vector': return { element: 'T', totalSize: l.fields.length };
      case 'bit-vector': return { element: 'BIT', totalSize: l.value.length };
      case 'octet-vector': return { element: 'OCTET', totalSize: l.value.length };
      case 'string': {
        let length = lengths.get(i);
        if (length === undefined) {
          length = 0;
          for (const _c of l.value) length++;
          lengths.set(i, length);
        }
        return { element: 'CHARACTER', totalSize: length };
      }
    }
  });
}

export function decodeUnit(bytes: Uint8Array, limits: ArtifactLimits = {}) {
  const [revision, features, source, count, n, records, templates] = vector(unframe(fileFormat, bytes, limits), 7);
  check(revision === fileRuntime, 'runtime revision');
  check(!vector(features).length, 'required feature');
  const file = text(source);
  const rows = vector(records, index(count));
  function slot(v: unknown) {
    const i = index(v);
    check(i < rows.length, 'slot reference');
    return i;
  }
  const literals = decodeLiterals(rows, slot, limits.maxItems ?? artifactItems);
  validate(literals);
  // Traverse each ordinary slot once, even across units or circular data.
  // Publish destinations only after all reads of that unit have been checked.
  const ready = new Set<number>();
  const units = vector(templates, index(n)).map(template => {
    const [dest, payload] = vector(template, 2);
    const destination = dest === null ? undefined : slot(dest);
    const pending = new Set<number>();
    const core = decodeCore(payload, (x, symbol) => {
      const id = slot(x), kind = literals[id].kind;
      check(!symbol || kind === 'symbol' || kind === 'setter', 'Core name');
      pending.add(id);
      return BigInt(id);
    });
    for (const id of pending) {
      if (ready.has(id)) continue;
      const l = literals[id];
      check(l.kind !== 'load-time-value', 'initializer read before creation');
      ready.add(id);
      if ('fields' in l) for (const field of l.fields) pending.add(field);
      if (l.kind === 'structure') for (const f of l.layout) pending.add(f.type);
    }
    if (destination !== undefined) {
      check(literals[destination].kind === 'load-time-value' && !ready.has(destination), 'initializer destination');
      ready.add(destination);
    }
    return { program: { core }, destination };
  });
  for (const [i, l] of literals.entries())
    check(l.kind !== 'load-time-value' || ready.has(i), 'missing initializer');
  return { file, units, literals };
}
