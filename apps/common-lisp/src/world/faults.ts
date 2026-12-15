import type { Word } from './heap.ts';
import type { World } from './world.ts';

/** Data from a Lisp check. The live VM turns it into a Lisp condition
 * before restoring a control frame. Host implementation errors stay host errors. */
export class LispFault extends Error {
  readonly type: string;
  readonly fields: Record<string, Word>;
  constructor(message: string, type: string, fields: Record<string, Word>) {
    super(message);
    this.type = type;
    this.fields = fields;
  }
}

export function fault(message: string, type = 'PROGRAM-ERROR', fields: Record<string, Word> = {}): never {
  throw new LispFault(message, type, fields);
}

export function typeFault(world: World, value: Word, type: string | Word, message: string): never {
  fault(message, 'TYPE-ERROR', { DATUM: value, 'EXPECTED-TYPE': typeof type === 'string' ? world.cl(type) : type });
}
