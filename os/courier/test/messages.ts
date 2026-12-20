// What a worker says, without a guest behind it: to the home, an image is a program's name and a number.
import { identity } from '../src/index.ts';

export const TEXT = 'a program';
export const image = (n: number, program = identity(TEXT)): Uint8Array => new TextEncoder().encode(JSON.stringify({ program, n }));
export const putc = (c: string) => ({ op: 'os.putc', args: [c.charCodeAt(0)], data: new Uint8Array(0) });
