import { fault, typeFault } from './faults.ts';
import { storageLengthLimit, type Word } from './heap.ts';
import { list } from './list.ts';
import type { World } from './world.ts';

export interface ByteFile {
  readonly blockSize?: number;
  read(at: number, target: Uint8Array): number;
  write(at: number, bytes: Uint8Array): void;
  size(): number;
  finish(): void;
  close(abort: boolean): void;
}

export type FileLayout = { element: Word; external: Word; bytes: number; signed: boolean };
export type OpenFile = FileLayout & {
  path: Word; truename: Word; handle: ByteFile;
  input: boolean; output: boolean; append: boolean;
};

export function fileLayout(w: World, element?: Word, external?: Word): FileLayout {
  return w.heap.scope(keep => {
    if (element !== undefined) keep(element);
    if (external !== undefined) keep(external);
    return choose(w, element ?? w.cl('CHARACTER'), external ?? w.keyword('DEFAULT'));
  });
}

function choose(w: World, element: Word, external: Word): FileLayout {
  const h = w.heap;
  if (external === w.keyword('DEFAULT')) external = w.keyword('UTF-8');
  if (external !== w.keyword('UTF-8')) fault('expected the UTF-8 external format', 'ERROR');
  if (element === w.keyword('DEFAULT')) element = w.cl('CHARACTER');
  const signedByte = w.cl('SIGNED-BYTE'), unsignedByte = w.cl('UNSIGNED-BYTE');
  const domain = element === signedByte || element === unsignedByte
    ? { signed: element === signedByte, bits: 8n } : w.types.streamElement(element);
  if (domain === 'character') return { element: w.cl('CHARACTER'), external, bytes: 0, signed: false };
  if (!domain) fault('expected a character or finite integer file element type', 'ERROR');
  const { signed, bits } = domain;
  const bytes = bits ? (bits + 7n) / 8n : 1n;
  // Bound the bit representation by the same limit as a Lisp bit vector.
  if (bytes * 8n >= BigInt(storageLengthLimit)) fault('binary element exceeds bit vector capacity', 'STORAGE-CONDITION');
  return { element: list(h, [signed ? signedByte : unsignedByte, h.integer(bytes * 8n)]),
    external: w.nil, bytes: Number(bytes), signed };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export function octets(text: string) { return encoder.encode(text).length; }

export function streamError(word: Word, message: string): never {
  fault(message, 'STREAM-ERROR', { STREAM: word });
}

/** Restrict translation of provider errors to individual host operations.
 * A transfer from a Lisp callback must never cross this boundary. */
export function accessFile<T>(word: Word, call: () => T): T {
  try { return call(); }
  catch (e) { streamError(word, e instanceof Error ? e.message : String(e)); }
}

export class FileCursor {
  readonly file: OpenFile;
  private readonly word: Word;
  private offset = 0;
  private previous?: number;
  private cache = new Uint8Array(0);
  private first = 0;
  private valid = 0;
  constructor(word: Word, file: OpenFile) {
    this.word = word;
    this.file = file;
    if (file.append) this.offset = this.size();
  }

  private size() {
    const size = accessFile(this.word, () => this.file.handle.size());
    if (!Number.isSafeInteger(size) || size < 0) streamError(this.word, 'invalid file size');
    return size;
  }

  length() { return Math.floor(this.size() / (this.file.bytes || 1)); }
  position() { return this.offset / (this.file.bytes || 1); }
  seek(position: number) {
    const next = position * (this.file.bytes || 1);
    if (!Number.isSafeInteger(next) || next < 0) return false;
    this.offset = next;
    this.previous = undefined;
    this.valid = 0;
    return true;
  }
  unread() {
    if (this.previous === undefined) streamError(this.word, 'no file character to unread');
    this.offset = this.previous;
    this.previous = undefined;
  }

  // Providers may return a short block. One UTF-8 scalar or binary element
  // can span any number of these reads. Prefetch never advances offset.
  private byte(at: number): number | undefined {
    if (at < this.first || at >= this.first + this.valid) {
      const { handle, bytes } = this.file;
      if (!this.cache.length) {
        // Without a preferred block size, request one binary element or the
        // maximum UTF-8 width of one scalar.
        const size = handle.blockSize ?? (bytes || 4);
        if (!Number.isSafeInteger(size) || size <= 0 || size >= storageLengthLimit)
          streamError(this.word, 'invalid file buffer size');
        this.cache = new Uint8Array(size);
      }
      this.valid = 0;
      const n = accessFile(this.word, () => handle.read(at, this.cache));
      if (!Number.isInteger(n) || n < 0 || n > this.cache.length) streamError(this.word, 'invalid file read count');
      if (!n) return;
      this.first = at;
      this.valid = n;
    }
    return this.cache[at - this.first];
  }

  read(consume: boolean): string | bigint | undefined {
    const first = this.byte(this.offset);
    if (first === undefined) return;
    const { bytes, signed } = this.file;
    const width = bytes || (first < 0x80 ? 1 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : 4);
    let value: string | bigint;
    const next = (i: number) => this.byte(this.offset + i) ?? streamError(this.word, 'incomplete file element');
    if (bytes) {
      let n = BigInt(signed && first >= 128 ? first - 256 : first);
      for (let i = 1; i < bytes; i++) n = (n << 8n) | BigInt(next(i));
      value = n;
    } else if (first < 0x80) value = String.fromCharCode(first);
    else {
      const data = new Uint8Array(width);
      data[0] = first;
      for (let i = 1; i < width; i++) data[i] = next(i);
      try { value = decoder.decode(data); }
      catch { streamError(this.word, 'invalid UTF-8 character'); }
    }
    if (consume) {
      this.previous = this.offset;
      this.offset += width;
    }
    return value;
  }

  write(w: World, value: string | bigint) {
    const { handle, bytes, signed } = this.file;
    let data: Uint8Array;
    if (typeof value === 'string') data = encoder.encode(value);
    else {
      const size = bytes * 8;
      const normalized = signed ? BigInt.asIntN(size, value) : BigInt.asUintN(size, value);
      if (normalized !== value)
        typeFault(w, w.heap.integer(value), this.file.element, 'integer is outside the stream element type');
      data = new Uint8Array(bytes);
      for (let i = bytes - 1; i >= 0; i--) {
        data[i] = Number(value & 255n);
        value >>= 8n;
      }
    }
    if (!Number.isSafeInteger(this.offset + data.length)) streamError(this.word, 'file position exceeds exact range');
    this.valid = 0;
    this.previous = undefined;
    accessFile(this.word, () => handle.write(this.offset, data));
    this.offset += data.length;
  }
  finish() { accessFile(this.word, () => this.file.handle.finish()); }
  close(abort: boolean) {
    this.cache = new Uint8Array(0);
    accessFile(this.word, () => this.file.handle.close(abort));
  }
}
