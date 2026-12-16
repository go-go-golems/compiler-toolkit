import { PAGE } from '../runtime.ts';

// The persistent host owns instance 0. Each request validates the whole
// remaining wasm32 range and returns its first page (or the shorter tail).
export function readSnapshot(ask: (line: string) => string, offset: number, length: number): DataView {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
      offset < 0 || length < 0 || offset + length > 2 ** 32)
    throw Error('expected a wasm32 snapshot range');

  let bytes: Buffer | undefined;
  let copied = 0;
  // An empty range still has to refer to exported memory at a valid offset.
  do {
    const remaining = length - copied;
    const reply = ask(`snapshot 0 ${offset + copied} ${remaining}`);
    if (reply.startsWith('error ')) throw Error(reply.slice(6));
    const count = Math.min(remaining, PAGE);
    if (reply.length !== 3 + 2 * count || !/^ok [0-9a-f]*$/.test(reply))
      throw Error('invalid native snapshot reply');
    // Buffer.from(hex) may retain unrelated bytes in a shared backing pool.
    bytes ??= Buffer.from(new ArrayBuffer(length));
    bytes.write(reply.slice(3), copied, count, 'hex');
    copied += count;
  } while (copied < length);
  return new DataView(bytes.buffer);
}
