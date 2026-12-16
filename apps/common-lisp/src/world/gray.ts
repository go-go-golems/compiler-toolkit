/** Translate between Gray Lisp packets and the native stream operation
 * domain. A CLOS instance owns every persistent field, including open state.
 * Lookups use the current world after an image restore or class update. */
import { text } from './array-text.ts';
import { integerValue } from './bounds.ts';
import type { Word } from './heap.ts';
import type { Machine } from './machine.ts';
import { streamError } from './stream-file.ts';
import type { Input } from './streams.ts';
import type { World } from './world.ts';

export class GrayStreams {
  readonly machine: Machine;
  readonly world: World;
  constructor(world: World, machine: Machine) {
    this.world = world;
    this.machine = machine;
  }

  accepts(stream: Word) {
    const w = this.world;
    if (w.heap.kind(stream) !== 'record') return false;
    const name = w.findPackage('CTK.GRAY')?.find('FUNDAMENTAL-STREAM');
    return name !== undefined && w.types.derives(w.types.classOf(stream), name);
  }

  requireOpen(stream: Word) {
    if (this.property(stream, 'OPEN-STREAM-P') === this.world.nil) streamError(stream, 'stream is closed');
  }

  private method(name: string) {
    const method = this.world.package('CTK.GRAY').find('STREAM-' + name);
    if (method === undefined) throw Error('missing Gray stream operation ' + name);
    return method;
  }
  property(stream: Word, name: string) {
    return this.machine.call(this.world.cl(name), [stream])[0] ?? this.world.nil;
  }
  call(stream: Word, name: string, ...args: Word[]) {
    return this.machine.call(this.method(name), [stream, ...args])[0] ?? this.world.nil;
  }
  test(stream: Word, name: string, ...args: Word[]) {
    return this.call(stream, name, ...args) !== this.world.nil;
  }

  read(stream: Word, op: Exclude<Input, 'LISTEN'>) {
    const w = this.world, h = w.heap;
    if (op === 'PEEK-AVAILABLE') {
      if (!this.test(stream, 'LISTEN')) return null;
      op = 'PEEK-CHAR';
    }
    if (op === 'READ-ELEMENT')
      op = w.types.streamElement(this.property(stream, 'STREAM-ELEMENT-TYPE')) === 'character' ? 'READ-CHAR' : 'READ-BYTE';
    const eof = w.keyword('EOF');
    const value = this.call(stream, op);
    if (value === eof) return;
    if (op === 'READ-BYTE') return integerValue(w, value);
    if (op === 'READ-CHAR-NO-HANG' && value === w.nil) return null;
    if (h.kind(value) !== 'character') streamError(stream, 'expected a character or :EOF');
    return h.characterValue(value);
  }
  line(stream: Word) {
    const [value, missing = this.world.nil] = this.machine.call(this.method('READ-LINE'), [stream]);
    const line = text(this.world.heap, value);
    const partial = missing !== this.world.nil;
    return { line: partial && !line ? undefined : line, partial };
  }
  write(stream: Word, value: string | bigint) {
    const h = this.world.heap;
    if (typeof value === 'bigint') this.call(stream, 'WRITE-BYTE', h.integer(value));
    else if (value && value === String.fromCodePoint(value.codePointAt(0)!))
      this.call(stream, 'WRITE-CHAR', h.character(value));
    else this.call(stream, 'WRITE-STRING', h.string(value));
  }

  index(stream: Word, property: 'LINE-COLUMN' | 'FILE-POSITION') {
    const value = this.call(stream, property);
    if (value === this.world.nil) return;
    const i = Number(integerValue(this.world, value));
    if (!Number.isSafeInteger(i) || i < 0) streamError(stream, 'invalid ' + property);
    return i;
  }
  seek(stream: Word, position: number | 'end') {
    const w = this.world;
    const method = w.setter(this.method('FILE-POSITION'));
    return (this.machine.call(method, [position === 'end' ? w.keyword('END') :
      w.heap.integer(BigInt(position)), stream])[0] ?? w.nil) !== w.nil;
  }
}
