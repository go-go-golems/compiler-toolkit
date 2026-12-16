import { arrayRankLimit } from './arrays.ts';
import { storageLengthLimit } from './heap.ts';

/** Input budgets for a complete record, including its header. The caller can
 * lower them before accepting a build, or raise them for a large trusted image. */
export type ArtifactLimits = { maxBytes?: number; maxDepth?: number; maxItems?: number };

// Keep the default below one storage object even if every byte denotes one
// character expanded to an eight-byte Lisp word. Charge a word for each
// additional container or separated item before constructing a JSON tree.
export const artifactBytes = Math.floor(storageLengthLimit / BigInt64Array.BYTES_PER_ELEMENT);
export const artifactItems = Math.floor(artifactBytes / BigInt64Array.BYTES_PER_ELEMENT);
// One reader level can expand to a LET record, a bindings list, and an
// initializer record. Leave room for the surrounding file and lambda vectors.
const maxDepth = arrayRankLimit * 4;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// CRC-32/IEEE covers accidental corruption. Authenticating the file and its
// dependencies belongs to the build manifest. The browser can use this codec.
const crc = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let k = 0; k < 8; k++) i = (i >>> 1) ^ (0xedb88320 & -(i & 1));
  return i;
});
function checksum(bytes: Uint8Array) {
  let v = -1;
  for (const byte of bytes) v = (v >>> 8) ^ crc[(v ^ byte) & 255];
  return ~v >>> 0;
}

function prefix(format: string) {
  if (!/^[!-~]+$/.test(format)) throw Error('expected an ASCII artifact format');
  return encoder.encode(format + '\0');
}

/** A versioned magic string, then two little-endian u32 fields (payload
 * length and CRC), then UTF-8 JSON. Each client owns its record grammar. */
export function frame(format: string, value: unknown): Uint8Array {
  const magic = prefix(format);
  const payload = encoder.encode(JSON.stringify(value));
  if (!payload.length || payload.length > 0xffffffff) throw Error('invalid artifact payload length');
  const out = new Uint8Array(magic.length + 8 + payload.length);
  out.set(magic);
  const header = new DataView(out.buffer, magic.length);
  header.setUint32(0, payload.length, true);
  header.setUint32(4, checksum(payload), true);
  out.set(payload, magic.length + 8);
  return out;
}

function limit(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error('invalid artifact limit');
  return value;
}

// Bound parser growth before JSON.parse allocates a tree. Strings and numbers
// are already bounded by the byte count. JSON.parse owns syntax validation.
function checkSize(payload: Uint8Array, limits: ArtifactLimits) {
  const depthLimit = limit(limits.maxDepth ?? maxDepth);
  let remaining = limit(limits.maxItems ?? artifactItems);
  let depth = 0, quoted = false;
  for (let i = 0; i < payload.length; i++) {
    const b = payload[i];
    if (quoted) {
      if (b === 92) i++; // escaped byte
      else if (b === 34) quoted = false;
    } else if (b === 34) quoted = true;
    else if (b === 93 || b === 125) depth--;
    else if (b === 91 || b === 123 || b === 44) {
      if (b !== 44 && ++depth > depthLimit) throw Error('artifact nesting limit exceeded');
      if (--remaining < 0) throw Error('artifact item limit exceeded');
    }
  }
}

export function unframe(format: string, bytes: Uint8Array, limits: ArtifactLimits = {}): unknown {
  if (bytes.byteLength > limit(limits.maxBytes ?? artifactBytes)) throw Error('artifact byte limit exceeded');
  const magic = prefix(format);
  if (bytes.length < magic.length + 8) throw Error('truncated artifact header');
  if (!magic.every((b, i) => bytes[i] === b)) throw Error('expected artifact format ' + format);
  const header = new DataView(bytes.buffer, bytes.byteOffset + magic.length, 8);
  const body = bytes.subarray(magic.length + 8);
  if (body.length !== header.getUint32(0, true)) throw Error('wrong artifact length');
  if (checksum(body) !== header.getUint32(4, true)) throw Error('wrong artifact checksum');
  checkSize(body, limits);
  return JSON.parse(decoder.decode(body));
}
